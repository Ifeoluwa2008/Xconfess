import { DataCleanupService } from './data-export-cleanup';

function createQueryBuilder<T>(
  getRows: (cursor: string | null) => T[],
  rowId: (row: T) => string,
) {
  let cursor: string | null = null;
  const builder = {
    select: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    leftJoin: jest.fn().mockReturnThis(),
    andWhere: jest.fn((_condition: string, params: { cursor?: string }) => {
      cursor = params.cursor ?? null;
      return builder;
    }),
    orderBy: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getMany: jest.fn(async () => getRows(cursor)),
  };
  return { builder, rowId };
}

describe('checkpointed export cleanup', () => {
  function createHarness(options?: {
    candidates?: Array<{ id: string; status: string }>;
    orphanChunks?: Array<{ id: string }>;
    dryRun?: boolean;
    deleteError?: Error;
  }) {
    const candidates = options?.candidates ?? [];
    const orphans = options?.orphanChunks ?? [];
    const exportQueryBuilders: ReturnType<
      typeof createQueryBuilder<{ id: string; status: string }>
    >[] = [];
    const orphanQueryBuilders: ReturnType<
      typeof createQueryBuilder<{ id: string }>
    >[] = [];
    const repo = {
      createQueryBuilder: jest.fn(() => {
        const query = createQueryBuilder(
          (cursor) =>
            candidates
              .filter((record) => !cursor || record.id > cursor)
              .slice(0, 1),
          (record) => record.id,
        );
        exportQueryBuilders.push(query);
        return query.builder;
      }),
      update: jest.fn().mockImplementation(async (criteria, update) => {
        const candidate = candidates.find((record) => record.id === criteria.id);
        if (candidate && update.status) candidate.status = update.status;
        return { affected: candidate ? 1 : 0 };
      }),
    };
    const deleteMock = jest.fn().mockResolvedValue({ affected: 2 });
    if (options?.deleteError) {
      deleteMock.mockRejectedValueOnce(options.deleteError);
    }
    const chunkRepo = {
      count: jest.fn().mockResolvedValue(2),
      delete: deleteMock,
      createQueryBuilder: jest.fn(() => {
        const query = createQueryBuilder(
          (cursor) =>
            orphans
              .filter((chunk) => !cursor || chunk.id > cursor)
              .slice(0, 1),
          (chunk) => chunk.id,
        );
        orphanQueryBuilders.push(query);
        return query.builder;
      }),
    };
    const checkpoints = new Map<string, { checkpointName: string; lastProcessedId: string | null }>();
    const checkpointRepo = {
      findOne: jest.fn(async ({ where }: { where: { checkpointName: string } }) =>
        checkpoints.get(where.checkpointName) ?? null,
      ),
      create: jest.fn((input) => ({ ...input })),
      save: jest.fn(async (checkpoint) => {
        checkpoints.set(checkpoint.checkpointName, { ...checkpoint });
        return checkpoint;
      }),
    };
    const auditLogService = {
      logExportRetentionCleanup: jest.fn().mockResolvedValue(undefined),
    };
    const configService = {
      get: jest.fn((key: string, fallback?: unknown) => {
        if (key === 'export.cleanupBatchSize') return 1;
        if (key === 'export.dryRun') return options?.dryRun ?? false;
        return fallback;
      }),
    };
    const service = new DataCleanupService(
      repo as never,
      chunkRepo as never,
      checkpointRepo as never,
      configService as never,
      auditLogService as never,
    );

    return {
      service,
      repo,
      chunkRepo,
      checkpointRepo,
      checkpoints,
      auditLogService,
      exportQueryBuilders,
      orphanQueryBuilders,
    };
  }

  it('cleans expired artifacts and orphaned chunks in bounded, resumable batches', async () => {
    const { service, repo, chunkRepo, checkpoints, auditLogService } =
      createHarness({
        candidates: [
          { id: '00000000-0000-0000-0000-000000000001', status: 'READY' },
          { id: '00000000-0000-0000-0000-000000000002', status: 'CANCELLED' },
        ],
        orphanChunks: [
          { id: '10000000-0000-0000-0000-000000000001' },
          { id: '10000000-0000-0000-0000-000000000002' },
        ],
      });

    const result = await service.runCleanup(false);

    expect(result).toMatchObject({
      eligibleCount: 2,
      expiredCount: 2,
      chunkCount: 4,
      orphanChunkCount: 2,
      batchCount: 4,
      statusCounts: { READY: 1, CANCELLED: 1 },
    });
    expect(repo.createQueryBuilder).toHaveBeenCalledTimes(3);
    expect(chunkRepo.createQueryBuilder).toHaveBeenCalledTimes(3);
    expect(repo.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'READY' }),
      expect.objectContaining({
        status: 'EXPIRED',
        expiredAt: expect.any(Date),
      }),
    );
    expect(repo.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: expect.any(Object) }),
      expect.objectContaining({ fileData: null }),
    );
    expect(chunkRepo.delete).toHaveBeenCalledTimes(4);
    expect(checkpoints.get('expired-exports')?.lastProcessedId).toBeNull();
    expect(checkpoints.get('orphan-chunks')?.lastProcessedId).toBeNull();
    expect(auditLogService.logExportRetentionCleanup).toHaveBeenCalledWith(
      expect.objectContaining({
        summary: expect.objectContaining({
          eligibleCount: 2,
          orphanChunkCount: 2,
          batchCount: 4,
        }),
      }),
    );
  });

  it('excludes pending and processing exports and does not delete active artifacts', async () => {
    const { service, repo, chunkRepo, exportQueryBuilders } = createHarness();

    await service.runCleanup(false);

    expect(exportQueryBuilders[0].builder.where).toHaveBeenCalledWith(
      expect.stringContaining("export.status = 'READY'"),
      expect.objectContaining({
        artifactStatuses: ['EXPIRED', 'CANCELLED'],
      }),
    );
    expect(exportQueryBuilders[0].builder.where.mock.calls[0][0]).not.toContain(
      'PROCESSING',
    );
    expect(repo.update).not.toHaveBeenCalled();
    expect(chunkRepo.delete).not.toHaveBeenCalled();
  });

  it('reports dry-run candidates without mutating artifacts or checkpoints', async () => {
    const { service, repo, chunkRepo, checkpointRepo } = createHarness({
      candidates: [
        { id: '00000000-0000-0000-0000-000000000001', status: 'READY' },
      ],
      orphanChunks: [{ id: '10000000-0000-0000-0000-000000000001' }],
      dryRun: true,
    });

    const result = await service.runCleanup(true);

    expect(result.dryRun).toBe(true);
    expect(result.eligibleCount).toBe(1);
    expect(result.orphanChunkCount).toBe(1);
    expect(repo.update).not.toHaveBeenCalled();
    expect(chunkRepo.delete).not.toHaveBeenCalled();
    expect(checkpointRepo.save).not.toHaveBeenCalled();
  });

  it('leaves the checkpoint unchanged on failure so a retry can converge', async () => {
    const { service, chunkRepo, checkpoints } = createHarness({
      candidates: [
        { id: '00000000-0000-0000-0000-000000000001', status: 'READY' },
      ],
      deleteError: new Error('synthetic storage failure'),
    });

    await expect(service.runCleanup(false)).rejects.toThrow(
      'synthetic storage failure',
    );
    expect(checkpoints.get('expired-exports')).toBeUndefined();
    expect(chunkRepo.delete).toHaveBeenCalledTimes(1);

    await expect(service.runCleanup(false)).resolves.toMatchObject({
      expiredCount: 1,
      eligibleCount: 1,
    });
    expect(chunkRepo.delete).toHaveBeenCalledTimes(2);
  });
});
