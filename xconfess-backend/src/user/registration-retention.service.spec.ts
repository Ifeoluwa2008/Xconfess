import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { Repository } from 'typeorm';
import { AuditActionType } from '../audit-log/audit-log.entity';
import { AuditLogService } from '../audit-log/audit-log.service';
import { User } from './entities/user.entity';
import { RegistrationRetentionService } from './registration-retention.service';

describe('RegistrationRetentionService', () => {
  let service: RegistrationRetentionService;
  let userRepository: jest.Mocked<Partial<Repository<User>>>;
  let auditLogService: { logRequired: jest.Mock };
  let deleteBuilder: {
    delete: jest.Mock;
    from: jest.Mock;
    where: jest.Mock;
    andWhere: jest.Mock;
    execute: jest.Mock;
  };

  beforeEach(async () => {
    deleteBuilder = {
      delete: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 2 }),
    };
    userRepository = {
      find: jest.fn().mockResolvedValue([{ id: 1 }, { id: 2 }]),
      createQueryBuilder: jest.fn().mockReturnValue(deleteBuilder),
    };
    auditLogService = { logRequired: jest.fn().mockResolvedValue(undefined) };

    const moduleRef = await Test.createTestingModule({
      providers: [
        RegistrationRetentionService,
        { provide: getRepositoryToken(User), useValue: userRepository },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string, fallback: number) =>
              key === 'REGISTRATION_CLEANUP_BATCH_SIZE' ? 2 : fallback,
            ),
          },
        },
        { provide: AuditLogService, useValue: auditLogService },
      ],
    }).compile();

    service = moduleRef.get(RegistrationRetentionService);
  });

  it('deletes only bounded expired unverified candidates and records counts without identifiers', async () => {
    const now = new Date('2026-12-21T12:00:00.000Z');
    const result = await service.cleanupExpiredRegistrations(now);

    expect(userRepository.find).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 2,
        select: ['id'],
        where: expect.arrayContaining([
          expect.objectContaining({ emailVerified: false }),
        ]),
      }),
    );
    const where = (
      userRepository.find!.mock.calls[0][0] as {
        where: Array<Record<string, unknown>>;
      }
    ).where;
    expect(where).toHaveLength(2);
    expect(
      Object.getOwnPropertyDescriptor(
        where[0].registrationVerificationTokenExpiresAt!,
        '_type',
      )?.value,
    ).toBe('isNull');
    expect(
      Object.getOwnPropertyDescriptor(
        where[1].registrationVerificationTokenExpiresAt!,
        '_type',
      )?.value,
    ).toBe('lessThanOrEqual');
    expect(deleteBuilder.where).toHaveBeenCalledWith('"id" IN (:...ids)', {
      ids: [1, 2],
    });
    expect(deleteBuilder.andWhere).toHaveBeenCalledWith(
      '"email_verified" = false',
    );
    expect(deleteBuilder.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('"registration_verification_token_expires_at"'),
      { now },
    );
    expect(result).toEqual({
      cutoff: '2026-11-21T12:00:00.000Z',
      batchSize: 2,
      scannedCount: 2,
      deletedCount: 2,
    });

    const auditRecord = auditLogService.logRequired.mock.calls[0][0];
    expect(auditRecord.actionType).toBe(
      AuditActionType.USER_REGISTRATION_RETENTION_CLEANUP,
    );
    expect(auditRecord.metadata).toMatchObject({
      entityType: 'unverified_registration',
      scannedCount: 2,
      deletedCount: 2,
    });
    expect(JSON.stringify(auditRecord)).not.toMatch(/email|username|token/i);
  });

  it('does not issue a delete when a retry finds no remaining candidates', async () => {
    userRepository.find!.mockResolvedValue([]);

    await expect(
      service.cleanupExpiredRegistrations(new Date('2026-12-21T12:00:00.000Z')),
    ).resolves.toMatchObject({ scannedCount: 0, deletedCount: 0 });

    expect(userRepository.createQueryBuilder).not.toHaveBeenCalled();
    expect(auditLogService.logRequired).toHaveBeenCalledTimes(1);
  });

  it('surfaces database failures and does not report a successful audit', async () => {
    const failure = new Error('database unavailable');
    userRepository.find!.mockRejectedValue(failure);

    await expect(service.cleanupExpiredRegistrations()).rejects.toBe(failure);
    expect(auditLogService.logRequired).not.toHaveBeenCalled();
  });

  it('surfaces delete failures so the scheduled run is retried', async () => {
    const failure = new Error('delete failed');
    deleteBuilder.execute.mockRejectedValue(failure);

    await expect(
      service.cleanupExpiredRegistrations(new Date('2026-12-21T12:00:00.000Z')),
    ).rejects.toBe(failure);
    expect(auditLogService.logRequired).not.toHaveBeenCalled();
  });
});
