import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

interface AttachmentMetadataIssue {
  id: string;
  status: string;
  hasOutputKey: boolean;
  hasValidOutputSize: boolean;
}

const MAX_RECONCILIATION_LIMIT = 200;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class MediaAttachmentReconciliationService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async report(limit = 50) {
    const boundedLimit = this.boundLimit(limit);
    const rows = (await this.dataSource.query(
      `
        SELECT
          "id",
          "status",
          ("output_file_key" IS NOT NULL AND "output_file_key" <> '') AS "hasOutputKey",
          ("output_size_bytes" IS NOT NULL AND "output_size_bytes" > 0) AS "hasValidOutputSize"
        FROM "media_thumbnail_jobs"
        WHERE
          ("status" = 'COMPLETED' AND (
            "output_file_key" IS NULL OR "output_file_key" = ''
            OR "output_size_bytes" IS NULL OR "output_size_bytes" <= 0
          ))
          OR ("status" <> 'COMPLETED' AND "output_file_key" IS NOT NULL AND "output_file_key" <> '')
        ORDER BY "created_at" ASC, "id" ASC
        LIMIT $1
      `,
      [boundedLimit + 1],
    )) as AttachmentMetadataIssue[];
    const truncated = rows.length > boundedLimit;
    const boundedRows = truncated ? rows.slice(0, boundedLimit) : rows;

    const issues = boundedRows.map((row) => {
      const reason =
        row.status === 'COMPLETED' && !row.hasOutputKey
          ? 'completed_without_output_key'
          : row.status === 'COMPLETED'
            ? 'completed_without_valid_output_size'
            : 'output_key_on_non_completed_job';
      return {
        jobId: row.id,
        status: row.status,
        reason,
        repairable: reason === 'completed_without_output_key',
      };
    });

    return {
      generatedAt: new Date().toISOString(),
      bounded: { limit: boundedLimit, truncated },
      scope: 'media_thumbnail_jobs metadata only',
      storageObjectsInspected: false,
      summary: {
        issues: issues.length,
        repairable: issues.filter((issue) => issue.repairable).length,
      },
      issues,
    };
  }

  async repair(jobIds: string[], dryRun = true) {
    if (
      !Array.isArray(jobIds) ||
      jobIds.length === 0 ||
      jobIds.length > MAX_RECONCILIATION_LIMIT ||
      jobIds.some((id) => !UUID_PATTERN.test(id))
    ) {
      throw new BadRequestException(
        `Provide between 1 and ${MAX_RECONCILIATION_LIMIT} valid media job IDs.`,
      );
    }

    const candidates = (await this.dataSource.query(
      `
        SELECT "id"
        FROM "media_thumbnail_jobs"
        WHERE "id" = ANY($1::uuid[])
          AND "status" = 'COMPLETED'
          AND ("output_file_key" IS NULL OR "output_file_key" = '')
        ORDER BY "id" ASC
      `,
      [jobIds],
    )) as Array<{ id: string }>;
    const candidateIds = candidates.map(({ id }) => id);

    if (dryRun || candidateIds.length === 0) {
      return {
        dryRun,
        requested: jobIds.length,
        eligible: candidateIds.length,
        repaired: 0,
        jobIds: candidateIds,
        storageObjectsDeleted: 0,
      };
    }

    const updated = (await this.dataSource.query(
      `
        UPDATE "media_thumbnail_jobs"
        SET
          "status" = 'FAILED',
          "output_size_bytes" = NULL,
          "last_error" = 'Reconciliation: completed job has no output key',
          "completed_at" = now()
        WHERE "id" = ANY($1::uuid[])
          AND "status" = 'COMPLETED'
          AND ("output_file_key" IS NULL OR "output_file_key" = '')
        RETURNING "id"
      `,
      [candidateIds],
    )) as Array<{ id: string }>;

    return {
      dryRun: false,
      requested: jobIds.length,
      eligible: candidateIds.length,
      repaired: updated.length,
      jobIds: updated.map(({ id }) => id),
      storageObjectsDeleted: 0,
    };
  }

  private boundLimit(value: number): number {
    if (!Number.isFinite(value)) return 50;
    return Math.max(1, Math.min(Math.floor(value), MAX_RECONCILIATION_LIMIT));
  }
}
