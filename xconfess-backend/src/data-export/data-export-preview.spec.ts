import { ForbiddenException } from '@nestjs/common';
import { DataExportService } from './data-export.service';

describe('metadata-only export preview', () => {
  function createService(consent = true) {
    const repositoryNames = [
      'AnonymousConfession',
      'Comment',
      'Message',
      'Tip',
      'Report',
      'ModerationLog',
    ];
    const countMocks = repositoryNames.map((_, index) =>
      jest.fn().mockResolvedValue(index + 1),
    );
    const previewManager = {
      getRepository: jest.fn((name: string) => {
        const index = repositoryNames.indexOf(name);
        const query = {
          leftJoin: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          getCount: countMocks[index],
        };
        return { createQueryBuilder: jest.fn(() => query) };
      }),
    };
    const previewRunner = {
      connect: jest.fn(),
      release: jest.fn(),
      manager: previewManager,
    };
    const exportRepository = {
      manager: {
        connection: {
          createQueryRunner: jest.fn(() => previewRunner),
        },
      },
    };
    const userRepository = {
      manager: {
        connection: {
          createQueryRunner: jest.fn(() => ({
            connect: jest.fn(),
            release: jest.fn(),
            manager: {
              getRepository: jest.fn(() => ({
                findOne: jest.fn().mockResolvedValue({
                  id: 5,
                  privacySettings: { dataProcessingConsent: consent },
                }),
              })),
            },
          })),
        },
      },
    };
    const queue = { add: jest.fn() };
    const service = new DataExportService(
      exportRepository as never,
      {} as never,
      userRepository as never,
      queue as never,
      { get: jest.fn() } as never,
    );

    return {
      service,
      queue,
      previewManager,
      countMocks,
      previewRunner,
    };
  }

  it('returns only section counts and an estimate without queuing an export', async () => {
    const { service, queue, previewManager, countMocks, previewRunner } =
      createService();
    const preview = await service.previewExport('5');

    expect(preview.sections).toEqual({
      confessions: 1,
      comments: 2,
      messages: 3,
      tips: 4,
      reports: 5,
      moderationLogs: 6,
      reactions: 0,
    });
    expect(preview.estimatedRecordCount).toBe(21);
    expect(preview.estimatedSizeBytes).toBe(21 * 1024);
    expect(preview.notice).toContain('can change before generation');
    expect(countMocks.every((count) => count.mock.calls.length === 1)).toBe(true);
    expect(previewManager.getRepository).toHaveBeenCalledTimes(6);
    expect(previewRunner.release).toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('does not count records when export consent has been withdrawn', async () => {
    const { service, queue, previewManager } = createService(false);

    await expect(service.previewExport('5')).rejects.toThrow(ForbiddenException);

    expect(previewManager.getRepository).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
  });
});
