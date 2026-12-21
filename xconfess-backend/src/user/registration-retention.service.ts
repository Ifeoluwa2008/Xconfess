import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import { LessThan, LessThanOrEqual, IsNull, Repository } from 'typeorm';
import { AuditLogService } from '../audit-log/audit-log.service';
import { AuditActionType } from '../audit-log/audit-log.entity';
import { User } from './entities/user.entity';

export interface RegistrationCleanupResult {
  cutoff: string;
  batchSize: number;
  scannedCount: number;
  deletedCount: number;
}

@Injectable()
export class RegistrationRetentionService {
  private readonly logger = new Logger(RegistrationRetentionService.name);
  private readonly retentionDays: number;
  private readonly batchSize: number;

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly configService: ConfigService,
    private readonly auditLogService: AuditLogService,
  ) {
    this.retentionDays = this.configService.get<number>(
      'REGISTRATION_RETENTION_DAYS',
      30,
    );
    this.batchSize = this.configService.get<number>(
      'REGISTRATION_CLEANUP_BATCH_SIZE',
      100,
    );
  }

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async scheduledCleanup(): Promise<RegistrationCleanupResult> {
    return this.cleanupExpiredRegistrations();
  }

  async cleanupExpiredRegistrations(
    now = new Date(),
  ): Promise<RegistrationCleanupResult> {
    const cutoff = new Date(
      now.getTime() - this.retentionDays * 24 * 60 * 60 * 1000,
    );
    const candidates = await this.userRepository.find({
      where: [
        {
          emailVerified: false,
          createdAt: LessThan(cutoff),
          registrationVerificationTokenExpiresAt: IsNull(),
        },
        {
          emailVerified: false,
          createdAt: LessThan(cutoff),
          registrationVerificationTokenExpiresAt: LessThanOrEqual(now),
        },
      ],
      select: ['id'],
      order: { createdAt: 'ASC' },
      take: this.batchSize,
    });
    const ids = candidates.map(({ id }) => id);
    let deletedCount = 0;

    if (ids.length > 0) {
      const deleteResult = await this.userRepository
        .createQueryBuilder()
        .delete()
        .from(User)
        .where('"id" IN (:...ids)', { ids })
        .andWhere('"email_verified" = false')
        .andWhere('"createdAt" < :cutoff', { cutoff })
        .andWhere(
          '("registration_verification_token_expires_at" IS NULL OR "registration_verification_token_expires_at" <= :now)',
          { now },
        )
        .execute();
      deletedCount = deleteResult.affected ?? 0;
    }

    const result: RegistrationCleanupResult = {
      cutoff: cutoff.toISOString(),
      batchSize: this.batchSize,
      scannedCount: candidates.length,
      deletedCount,
    };

    await this.auditLogService.logRequired({
      actionType: AuditActionType.USER_REGISTRATION_RETENTION_CLEANUP,
      metadata: {
        entityType: 'unverified_registration',
        retentionDays: this.retentionDays,
        batchSize: this.batchSize,
        ...result,
      },
      context: {
        actor: {
          type: 'system',
          id: 'registration-retention',
          source: 'scheduled_cleanup',
        },
      },
    });

    this.logger.log(
      `Registration retention cleanup complete: scanned=${result.scannedCount}, deleted=${result.deletedCount}, batchSize=${this.batchSize}, cutoff=${result.cutoff}`,
    );
    return result;
  }
}
