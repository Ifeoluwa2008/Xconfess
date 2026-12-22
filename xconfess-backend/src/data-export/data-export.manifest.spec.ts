import { readFileSync } from 'fs';
import { join } from 'path';
import {
  assertSupportedExportSchemaVersion,
  EXPORT_GENERATION_VERSION,
  EXPORT_SCHEMA_VERSION,
  getChunkManifestChecksum,
} from './data-export.constants';
import { DataExportService } from './data-export.service';

describe('data export manifest compatibility', () => {
  it('declares both schema and generator versions on newly built manifests', () => {
    const service = Object.create(
      DataExportService.prototype,
    ) as DataExportService;
    const manifest = service.buildExportManifest();

    expect(manifest.schemaVersion).toBe(EXPORT_SCHEMA_VERSION);
    expect(manifest.generationVersion).toBe(EXPORT_GENERATION_VERSION);
  });

  it('continues to recognize a fixture from the previous schema version', () => {
    const previousManifest = JSON.parse(
      readFileSync(
        join(__dirname, 'fixtures', 'export-manifest-v1.0.json'),
        'utf8',
      ),
    ) as { schemaVersion: string; generationVersion?: string };

    expect(previousManifest.generationVersion).toBeUndefined();
    expect(() =>
      assertSupportedExportSchemaVersion(previousManifest.schemaVersion),
    ).not.toThrow();
  });

  it('fails clearly for a schema version this reader does not support', () => {
    expect(() => assertSupportedExportSchemaVersion('9.0')).toThrow(
      'Unsupported export schema version "9.0". Supported versions: 1.0, 1.1.',
    );
  });

  it('computes a stable manifest binding independent of descriptor order', () => {
    const chunks = [
      { index: 0, size: 10, checksum: 'a'.repeat(64) },
      { index: 1, size: 20, checksum: 'b'.repeat(64) },
    ];
    const input = {
      requestId: 'request-fixture',
      schemaVersion: EXPORT_SCHEMA_VERSION,
      generationVersion: EXPORT_GENERATION_VERSION,
      chunkCount: 2,
      totalSize: '30',
      checksum: 'c'.repeat(64),
    };

    expect(getChunkManifestChecksum({ ...input, chunks })).toEqual(
      getChunkManifestChecksum({ ...input, chunks: [...chunks].reverse() }),
    );
  });
});
