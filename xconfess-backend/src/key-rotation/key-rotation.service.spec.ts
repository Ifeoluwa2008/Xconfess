import { KeyRotationService } from './key-rotation.service';

describe('KeyRotationService batch progress', () => {
  function createHarness(ids: string[]) {
    const rows = ids.map((id) => ({
      id,
      encryptedContent: `cipher:${id}`,
      wrappedDek: `wrapped:${id}:v1`,
      keyVersion: 'v1',
      migrationStatus: 'completed',
    }));
    let batchLimit = 0;
    let cursor: string | undefined;
    let currentVersion = '';
    const queryBuilder = {
      where: jest.fn().mockImplementation(() => {
        cursor = undefined;
        return queryBuilder;
      }),
      andWhere: jest.fn().mockImplementation((condition: string, params = {}) => {
        if (condition.includes('keyVersion IS DISTINCT FROM')) {
          currentVersion = (params as { currentVersion: string }).currentVersion;
        }
        if (condition.includes('id > :cursorId')) {
          cursor = (params as { cursorId: string }).cursorId;
        }
        return queryBuilder;
      }),
      select: jest.fn().mockReturnThis(),
      take: jest.fn().mockImplementation((limit: number) => {
        batchLimit = limit;
        return queryBuilder;
      }),
      orderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockImplementation(async () =>
        rows
          .filter(
            (row) =>
              row.migrationStatus === 'completed' &&
              row.wrappedDek &&
              row.keyVersion !== currentVersion &&
              (!cursor || row.id > cursor),
          )
          .sort((left, right) => left.id.localeCompare(right.id))
          .slice(0, batchLimit)
          .map((row) => ({ ...row })),
      ),
    };
    const repo = {
      createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
      update: jest.fn().mockImplementation(async (id, patch) => {
        Object.assign(rows.find((row) => row.id === id), patch);
        return { affected: 1 };
      }),
    };
    const encryptionService = {
      getCurrentKeyVersion: jest.fn().mockReturnValue('v2'),
      isCurrentVersion: jest.fn((version: string) => version === 'v2'),
      rewrapDek: jest.fn((payload) => ({
        ...payload,
        wrappedDek: `${payload.wrappedDek}:v2`,
        keyVersion: 'v2',
      })),
    };
    const auditLogService = { log: jest.fn().mockResolvedValue(undefined) };

    return {
      rows,
      repo,
      queryBuilder,
      service: new KeyRotationService(
        repo as never,
        encryptionService as never,
        auditLogService as never,
      ),
    };
  }

  it('uses a stable ID cursor so changing rows between batches does not skip work', async () => {
    const { rows, repo, queryBuilder, service } = createHarness([
      'row-1',
      'row-2',
      'row-3',
      'row-4',
      'row-5',
    ]);

    const result = await service.rotateMasterKey({ batchSize: 2 });

    expect(result.rotated).toBe(5);
    expect(result.failed).toBe(0);
    expect(result.lastProcessedId).toBe('row-5');
    expect(rows.every((row) => row.keyVersion === 'v2')).toBe(true);
    expect(repo.update).toHaveBeenCalledTimes(5);
    expect(queryBuilder.getMany).toHaveBeenCalledTimes(4);
    expect(queryBuilder.take).toHaveBeenCalledWith(2);
  });

  it('can retry a failed row on the next run without rewrapping completed rows', async () => {
    const { rows, repo, service } = createHarness(['row-1', 'row-2', 'row-3']);
    repo.update.mockImplementationOnce(async () => {
      throw new Error('synthetic row failure');
    }).mockImplementation(async (id: string, patch: Record<string, string>) => {
      Object.assign(rows.find((row) => row.id === id), patch);
      return { affected: 1 };
    });

    const first = await service.rotateMasterKey({ batchSize: 3 });
    expect(first.failed).toBe(1);
    expect(rows.find((row) => row.id === 'row-1')?.keyVersion).toBe('v1');

    const retry = await service.rotateMasterKey({
      batchSize: 3,
      resumeAfterId: first.lastProcessedId ?? undefined,
    });
    expect(retry.rotated).toBe(1);
    expect(retry.failed).toBe(0);
    expect(rows.every((row) => row.keyVersion === 'v2')).toBe(true);
  });
});
