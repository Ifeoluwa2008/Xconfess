import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { MediaAttachmentReconciliationService } from './media-attachment-reconciliation.service';

describe('MediaAttachmentReconciliationService', () => {
  const missingKeyId = 'c0a80101-0000-4000-8000-000000000001';
  let dataSource: { query: jest.Mock };
  let service: MediaAttachmentReconciliationService;

  beforeEach(() => {
    dataSource = { query: jest.fn() };
    service = new MediaAttachmentReconciliationService(
      dataSource as unknown as DataSource,
    );
  });

  it('reports bounded metadata issues without exposing object keys or content', async () => {
    dataSource.query.mockResolvedValue([
      {
        id: missingKeyId,
        status: 'COMPLETED',
        hasOutputKey: false,
        hasValidOutputSize: false,
      },
    ]);

    const report = await service.report(500);

    expect(report.bounded.limit).toBe(200);
    expect(report.storageObjectsInspected).toBe(false);
    expect(report.issues).toEqual([
      {
        jobId: missingKeyId,
        status: 'COMPLETED',
        reason: 'completed_without_output_key',
        repairable: true,
      },
    ]);
    expect(JSON.stringify(report)).not.toContain('output_file_key');
    expect(JSON.stringify(report)).not.toContain('signed');
  });

  it('previews targeted repairs without mutation and makes retries idempotent', async () => {
    dataSource.query
      .mockResolvedValueOnce([{ id: missingKeyId }])
      .mockResolvedValueOnce([{ id: missingKeyId }])
      .mockResolvedValueOnce([{ id: missingKeyId }])
      .mockResolvedValueOnce([]);

    const preview = await service.repair([missingKeyId]);
    expect(preview).toMatchObject({
      dryRun: true,
      eligible: 1,
      repaired: 0,
      storageObjectsDeleted: 0,
    });
    expect(dataSource.query).toHaveBeenCalledTimes(1);

    const repaired = await service.repair([missingKeyId], false);
    expect(repaired).toMatchObject({ dryRun: false, repaired: 1 });
    expect(dataSource.query.mock.calls[2][0]).toContain('UPDATE');
    expect(dataSource.query.mock.calls[2][0]).toContain('"status" = \'COMPLETED\'');
    expect(dataSource.query.mock.calls[2][0]).not.toContain('DELETE');

    const retry = await service.repair([missingKeyId], false);
    expect(retry).toMatchObject({ dryRun: false, eligible: 0, repaired: 0 });
  });

  it('rejects invalid IDs and propagates database failures', async () => {
    await expect(service.repair(['not-a-uuid'])).rejects.toBeInstanceOf(
      BadRequestException,
    );

    dataSource.query.mockRejectedValueOnce(new Error('database unavailable'));
    await expect(service.report()).rejects.toThrow('database unavailable');
  });
});
