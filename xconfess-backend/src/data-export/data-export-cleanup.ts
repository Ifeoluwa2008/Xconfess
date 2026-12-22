import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThan, Repository } from 'typeorm';
import { AuditLogService } from '../audit-log/audit-log.service';
import { ExportChunk } from './entities/export-chunk.entity';
import { ExportCleanupCheckpoint } from './entities/export-cleanup-checkpoint.entity';
import { ExportRequest } from './entities/export-request.entity';

export interface RetentionPolicyConfig {
  retentionDays: number;
  auditCleanupActions: boolean;
  dryRun: boolean;
}

interface CleanupCandidate {
  id: string;
  status: string;
}

export interface CleanupRunResult {
  dryRun: boolean;
  retentionDays: number;
  cutoff: string;
  eligibleCount: number;
  expiredCount: number;
  chunkCount: number;
  orphanChunkCount: number;
  batchCount: number;
  statusCounts: Record<string, number>;
  requestIds: string[];
  omittedRequestIds: number;
}

const EXPORTS_CHECKPOINT = 'expired-exports';
const ORPHANS_CHECKPOINT = 'orphan-chunks';
const ARTIFACT_STATUSES = ['EXPIRED', 'CANCELLED'];

@Injectable()
export class DataCleanupService {
  private readonly logger = new Logger(DataCleanupService.name);
  private readonly retentionDays: number;
  private readonly auditCleanupActions: boolean;
  private readonly configuredDryRun: boolean;
  private readonly batchSize: number;
  private readonly downloadTtlMs: number;

  constructor(
    @InjectRepository(ExportRequest)
    private readonly repo: Repository<ExportRequest>,
    @InjectRepository(ExportChunk)
    private readonly chunkRepo: Repository<ExportChunk>,
    @InjectRepository(ExportCleanupCheckpoint)
    private readonly checkpointRepo: Repository<ExportCleanupCheckpoint>,
    private readonly configService: ConfigService,
    private readonly auditLogService: AuditLogService,
  ) {
    this.retentionDays = this.configService.get<number>(
      'export.retentionDays',
      7,
    );
    this.auditCleanupActions = this.configService.get<boolean>(
      'export.auditCleanupActions',
      true,
    );
    this.configuredDryRun = this.configService.get<boolean>(
      'export.dryRun',
      false,
    );
    this.batchSize = this.configService.get<number>(
      'export.cleanupBatchSize',
      100,
    );
    this.downloadTtlMs = this.configService.get<number>(
      'app.exportDownloadTtlMs',
      24 * 60 * 60 * 1000,
    );
  }

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async purgeOldExports(): Promise<CleanupRunResult> {
    return this.runCleanup(this.configuredDryRun);
  }

  async runCleanup(dryRun = this.configuredDryRun): Promise<CleanupRunResult> {
    const now = new Date();
    const retentionCutoff = new Date(now.getTime() - this.retentionDays * 86400000);
    const downloadCutoff = new Date(now.getTime() - this.downloadTtlMs);
    const summary: CleanupRunResult = {
      dryRun,
      retentionDays: this.retentionDays,
      cutoff: retentionCutoff.toISOString(),
      eligibleCount: 0,
      expiredCount: 0,
      chunkCount: 0,
      orphanChunkCount: 0,
      batchCount: 0,
      statusCounts: {},
      requestIds: [],
      omittedRequestIds: 0,
    };

    this.logger.log(
      `Starting ${dryRun ? 'DRY-RUN ' : ''}export cleanup with bounded batches of ${this.batchSize}.`,
    );

    try {
      await this.processExpiredExports(
        summary,
        retentionCutoff,
        downloadCutoff,
      );
      await this.processOrphanChunks(summary);
      summary.omittedRequestIds = Math.max(
        summary.eligibleCount - summary.requestIds.length,
        0,
      );

      if (this.auditCleanupActions) {
        await this.logCleanupAuditSummary(summary);
      }

      this.logger.log(
        `Export cleanup complete: eligible=${summary.eligibleCount} expired=${summary.expiredCount} chunks=${summary.chunkCount} orphanChunks=${summary.orphanChunkCount} batches=${summary.batchCount} dryRun=${dryRun}`,
      );
      return summary;
    } catch (error) {
      this.logger.error(
        `Export cleanup failed: ${error instanceof Error ? error.message : 'Unknown error'}. eligible=${summary.eligibleCount} expired=${summary.expiredCount} chunks=${summary.chunkCount} orphanChunks=${summary.orphanChunkCount} batches=${summary.batchCount}`,
      );
      throw error;
    }
  }

  private async processExpiredExports(
    summary: CleanupRunResult,
    retentionCutoff: Date,
    downloadCutoff: Date,
  ): Promise<void> {
    const checkpoint = await this.getCheckpoint(EXPORTS_CHECKPOINT);
    let cursor = summary.dryRun ? null : checkpoint?.lastProcessedId ?? null;

    while (true) {
      const candidates = await this.repo
        .createQueryBuilder('export')
        .select([
          'export.id',
          'export.status',
          'export.isChunked',
          'export.chunkCount',
        ])
        .where(
          `((export.status = 'READY' AND export."createdAt" < :downloadCutoff)
            OR (export.status = 'FAILED' AND export."createdAt" < :retentionCutoff)
            OR (export.status IN (:...artifactStatuses)
              AND (export."createdAt" < :retentionCutoff
                OR export.isChunked = true
                OR export.chunkCount > 0
                OR export.fileData IS NOT NULL)))`,
          { downloadCutoff, retentionCutoff, artifactStatuses: ARTIFACT_STATUSES },
        )
        .andWhere(cursor ? 'export.id > :cursor' : '1 = 1', { cursor })
        .orderBy('export.id', 'ASC')
        .take(this.batchSize)
        .getMany();

      if (candidates.length === 0) {
        if (!summary.dryRun && checkpoint) {
          await this.saveCheckpoint(checkpoint, null);
        }
        break;
      }

      const ids = candidates.map(({ id }) => id);
      const storedChunkCount = await this.chunkRepo.count({
        where: { exportRequestId: In(ids) },
      });
      summary.eligibleCount += candidates.length;
      summary.chunkCount += storedChunkCount;
      this.addCandidatesToSummary(summary, candidates);

      if (!summary.dryRun) {
        for (const candidate of candidates) {
          let canDelete = ARTIFACT_STATUSES.includes(candidate.status);
          if (candidate.status === 'READY' || candidate.status === 'FAILED') {
            const cutoff =
              candidate.status === 'READY' ? downloadCutoff : retentionCutoff;
            const claim = await this.repo.update(
              {
                id: candidate.id,
                status: candidate.status,
                createdAt: LessThan(cutoff),
              },
              {
                status: 'EXPIRED',
                expiredAt: new Date(),
                downloadTokenHash: null,
              },
            );
            canDelete = (claim.affected ?? 0) === 1;
          }

          if (!canDelete) continue;

          await this.chunkRepo.delete({ exportRequestId: candidate.id });
          const cleared = await this.repo.update(
            { id: candidate.id, status: In(ARTIFACT_STATUSES) },
            this.clearedArtifactFields(),
          );
          summary.expiredCount += cleared.affected ?? 0;
        }

        await this.saveCheckpoint(
          checkpoint ?? (await this.getCheckpoint(EXPORTS_CHECKPOINT, true)),
          candidates[candidates.length - 1].id,
        );
        cursor = candidates[candidates.length - 1].id;
      } else {
        cursor = candidates[candidates.length - 1].id;
      }
      summary.batchCount += 1;
    }
  }

  private async processOrphanChunks(
    summary: CleanupRunResult,
  ): Promise<void> {
    const checkpoint = await this.getCheckpoint(ORPHANS_CHECKPOINT);
    let cursor = summary.dryRun ? null : checkpoint?.lastProcessedId ?? null;

    while (true) {
      const chunks = await this.chunkRepo
        .createQueryBuilder('chunk')
        .leftJoin('chunk.exportRequest', 'export')
        .select(['chunk.id'])
        .where('export.id IS NULL')
        .andWhere(cursor ? 'chunk.id > :cursor' : '1 = 1', { cursor })
        .orderBy('chunk.id', 'ASC')
        .take(this.batchSize)
        .getMany();

      if (chunks.length === 0) {
        if (!summary.dryRun && checkpoint) {
          await this.saveCheckpoint(checkpoint, null);
        }
        break;
      }

      summary.orphanChunkCount += chunks.length;
      if (!summary.dryRun) {
        const chunkIds = chunks.map((chunk) => chunk.id);
        await this.chunkRepo.delete({ id: In(chunkIds) });
        await this.saveCheckpoint(
          checkpoint ?? (await this.getCheckpoint(ORPHANS_CHECKPOINT, true)),
          chunks[chunks.length - 1].id,
        );
        cursor = chunks[chunks.length - 1].id;
      } else {
        cursor = chunks[chunks.length - 1].id;
      }
      summary.batchCount += 1;
    }
  }

  private clearedArtifactFields(): Partial<ExportRequest> {
    return {
      fileData: null,
      isChunked: false,
      chunkCount: 0,
      totalSize: '0',
      combinedChecksum: null,
      manifestChecksum: null,
      downloadTokenHash: null,
    };
  }

  private addCandidatesToSummary(
    summary: CleanupRunResult,
    candidates: CleanupCandidate[],
  ): void {
    for (const candidate of candidates) {
      summary.statusCounts[candidate.status] =
        (summary.statusCounts[candidate.status] ?? 0) + 1;
      if (summary.requestIds.length < 10) {
        summary.requestIds.push(candidate.id);
      }
    }
  }

  private async getCheckpoint(
    checkpointName: string,
    create = false,
  ): Promise<ExportCleanupCheckpoint> {
    const checkpoint = await this.checkpointRepo.findOne({
      where: { checkpointName },
    });
    if (checkpoint) return checkpoint;
    if (!create) {
      return this.checkpointRepo.create({
        checkpointName,
        lastProcessedId: null,
      });
    }
    return this.checkpointRepo.save(
      this.checkpointRepo.create({
        checkpointName,
        lastProcessedId: null,
      }),
    );
  }

  private async saveCheckpoint(
    checkpoint: ExportCleanupCheckpoint,
    lastProcessedId: string | null,
  ): Promise<void> {
    checkpoint.lastProcessedId = lastProcessedId;
    await this.checkpointRepo.save(checkpoint);
  }

  private async logCleanupAuditSummary(
    summary: CleanupRunResult,
  ): Promise<void> {
    try {
      await this.auditLogService.logExportRetentionCleanup({
        dryRun: summary.dryRun,
        retentionDays: summary.retentionDays,
        cutoff: summary.cutoff,
        summary: {
          eligibleCount: summary.eligibleCount,
          expiredCount: summary.expiredCount,
          chunkCount: summary.chunkCount,
          orphanChunkCount: summary.orphanChunkCount,
          batchCount: summary.batchCount,
          statusCounts: summary.statusCounts,
          requestIds: summary.requestIds,
          omittedRequestIds: summary.omittedRequestIds,
        },
      });
    } catch (error) {
      this.logger.warn(
        `Failed to log export cleanup audit summary: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  async getRetentionPolicy(): Promise<RetentionPolicyConfig> {
    return {
      retentionDays: this.retentionDays,
      auditCleanupActions: this.auditCleanupActions,
      dryRun: this.configuredDryRun,
    };
  }
}
