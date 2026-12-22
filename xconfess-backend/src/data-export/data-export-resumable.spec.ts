import * as crypto from 'crypto';
import { GoneException, UnauthorizedException } from '@nestjs/common';
import { DataExportController } from './data-export.controller';
import { DataExportService } from './data-export.service';
import {
  EXPORT_GENERATION_VERSION,
  EXPORT_SCHEMA_VERSION,
  getChunkManifestChecksum,
} from './data-export.constants';

const hash = (data: Buffer) =>
  crypto.createHash('sha256').update(data).digest('hex');

describe('resumable data export contract', () => {
  describe('chunk validation', () => {
    const requestId = 'export-1';
    const userId = 'user-1';
    const bytes = Buffer.from('synthetic archive chunk');
    const descriptor = { index: 0, size: bytes.length, checksum: hash(bytes) };
    const manifestChecksum = getChunkManifestChecksum({
      requestId,
      schemaVersion: EXPORT_SCHEMA_VERSION,
      generationVersion: EXPORT_GENERATION_VERSION,
      chunkCount: 1,
      totalSize: String(bytes.length),
      checksum: hash(bytes),
      chunks: [descriptor],
    });

    function serviceWithChunk(chunkChecksum = descriptor.checksum) {
      const requestRepository = {
        findOne: jest.fn().mockResolvedValue({
          id: requestId,
          userId,
          status: 'READY',
          isChunked: true,
          chunkCount: 1,
          totalSize: String(bytes.length),
          combinedChecksum: hash(bytes),
          schemaVersion: EXPORT_SCHEMA_VERSION,
          generationVersion: EXPORT_GENERATION_VERSION,
          manifestChecksum,
        }),
        update: jest.fn().mockResolvedValue({ affected: 1 }),
        manager: {},
      };
      const chunkRepository = {
        find: jest.fn().mockResolvedValue([
          {
            chunkIndex: 0,
            chunkSize: bytes.length,
            checksum: chunkChecksum,
          },
        ]),
        findOne: jest.fn().mockResolvedValue({
          exportRequestId: requestId,
          chunkIndex: 0,
          fileData: bytes,
          chunkSize: bytes.length,
          checksum: chunkChecksum,
        }),
        delete: jest.fn().mockResolvedValue({ affected: 1 }),
      };
      const service = new DataExportService(
        requestRepository as never,
        chunkRepository as never,
        {} as never,
        {} as never,
        { get: jest.fn() } as never,
      );
      jest
        .spyOn(service, 'assertCanDeliverExport')
        .mockResolvedValue(undefined);
      return { service, requestRepository, chunkRepository };
    }

    it('serves a valid chunk for its matching manifest', async () => {
      const { service } = serviceWithChunk();
      const result = await service.getExportChunk(
        requestId,
        userId,
        0,
        manifestChecksum,
      );

      expect(result?.fileData).toEqual(bytes);
    });

    it('returns an ordered manifest with signed URLs and a shared expiry', async () => {
      const requestRepository = {
        findOne: jest.fn().mockResolvedValue({
          id: requestId,
          userId,
          status: 'READY',
          isChunked: true,
          chunkCount: 1,
          totalSize: String(bytes.length),
          combinedChecksum: hash(bytes),
          manifestChecksum,
          schemaVersion: EXPORT_SCHEMA_VERSION,
          generationVersion: EXPORT_GENERATION_VERSION,
          createdAt: new Date(Date.now() - 60_000),
        }),
        update: jest.fn(),
      };
      const chunkRepository = {
        find: jest.fn().mockResolvedValue([
          {
            chunkIndex: 0,
            chunkSize: bytes.length,
            checksum: hash(bytes),
          },
        ]),
        findOne: jest.fn().mockResolvedValue({
          fileData: bytes,
          chunkSize: bytes.length,
        }),
      };
      const service = new DataExportService(
        requestRepository as never,
        chunkRepository as never,
        {} as never,
        {} as never,
        {
          get: jest.fn((key: string, fallback?: number | string) => {
            if (key === 'app.exportDownloadTtlMs') return 24 * 60 * 60 * 1000;
            if (key === 'app.appSecret') return 'test-secret';
            if (key === 'app.backendUrl') return 'https://api.example.test';
            return fallback;
          }),
        } as never,
      );
      jest
        .spyOn(service, 'assertCanDeliverExport')
        .mockResolvedValue(undefined);

      const manifest = await service.getChunkDownloadManifest(requestId, userId);

      expect(manifest).toMatchObject({
        schemaVersion: EXPORT_SCHEMA_VERSION,
        generationVersion: EXPORT_GENERATION_VERSION,
        chunkCount: 1,
        totalSize: String(bytes.length),
        checksum: hash(bytes),
        manifestChecksum,
        chunks: [
          expect.objectContaining({
            index: 0,
            size: bytes.length,
            checksum: hash(bytes),
            downloadUrl: expect.stringContaining(
              `manifestChecksum=${manifestChecksum}`,
            ),
          }),
        ],
      });
      expect(manifest.expiresAt).toBeGreaterThan(Date.now());
    });

    it('rejects a corrupt chunk and invalidates the entire ready archive', async () => {
      const { service, requestRepository, chunkRepository } = serviceWithChunk(
        'f'.repeat(64),
      );

      await expect(
        service.getExportChunk(requestId, userId, 0, manifestChecksum),
      ).rejects.toThrow(GoneException);

      expect(requestRepository.update).toHaveBeenCalledWith(
        { id: requestId, status: 'READY' },
        expect.objectContaining({
          status: 'FAILED',
          chunkCount: 0,
          manifestChecksum: null,
        }),
      );
      expect(chunkRepository.delete).toHaveBeenCalledWith({
        exportRequestId: requestId,
      });
    });

    it('rejects a chunk request bound to a different manifest', async () => {
      const { service, chunkRepository } = serviceWithChunk();

      await expect(
        service.getExportChunk(requestId, userId, 0, 'd'.repeat(64)),
      ).rejects.toThrow('Export chunk manifest is invalid.');
      expect(chunkRepository.findOne).not.toHaveBeenCalled();
    });
  });

  describe('signed chunk delivery', () => {
    const requestId = 'export-2';
    const userId = 'owner-2';
    const manifestChecksum = 'a'.repeat(64);
    const expires = Date.now() + 60_000;

    function buildController() {
      const service = {
        assertCanDeliverExport: jest.fn().mockResolvedValue(undefined),
        getExportChunk: jest.fn().mockResolvedValue({
          fileData: Buffer.from('verified bytes'),
          chunkSize: 14,
          checksum: 'b'.repeat(64),
        }),
      };
      const controller = new DataExportController(
        service as unknown as DataExportService,
        {
          get: jest.fn((key: string) =>
            key === 'app.appSecret' ? 'test-secret' : '',
          ),
        } as never,
      );
      const signature = crypto
        .createHmac('sha256', 'test-secret')
        .update(`${requestId}:${userId}:0:${expires}:${manifestChecksum}`)
        .digest('hex');
      return { controller, service, signature };
    }

    it('serves the requested chunk when the URL signature binds its manifest', async () => {
      const { controller, service, signature } = buildController();
      const response = { set: jest.fn(), send: jest.fn() };

      await controller.download(
        requestId,
        userId,
        String(expires),
        signature,
        '0',
        undefined,
        response as never,
        manifestChecksum,
      );

      expect(service.getExportChunk).toHaveBeenCalledWith(
        requestId,
        userId,
        0,
        manifestChecksum,
      );
      expect(response.send).toHaveBeenCalled();
    });

    it('rejects a manifest alteration before accessing chunk data', async () => {
      const { controller, service, signature } = buildController();

      await expect(
        controller.download(
          requestId,
          userId,
          String(expires),
          signature,
          '0',
          undefined,
          { set: jest.fn(), send: jest.fn() } as never,
          'c'.repeat(64),
        ),
      ).rejects.toThrow(UnauthorizedException);
      expect(service.getExportChunk).not.toHaveBeenCalled();
    });
  });
});
