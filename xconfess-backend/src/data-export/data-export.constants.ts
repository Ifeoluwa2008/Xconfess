import * as crypto from 'crypto';

export const EXPORT_QUEUE_NAME = 'export-queue';

export const EXPORT_SCHEMA_VERSION = '1.1';
export const EXPORT_GENERATION_VERSION = '1.0.0';
export const SUPPORTED_EXPORT_SCHEMA_VERSIONS = ['1.0', '1.1'] as const;

export interface ExportChunkDescriptor {
  index: number;
  size: number;
  checksum: string;
}

export interface ChunkManifestChecksumInput {
  requestId: string;
  schemaVersion: string;
  generationVersion: string;
  chunkCount: number;
  totalSize: string;
  checksum: string;
  chunks: ExportChunkDescriptor[];
}

export function getChunkManifestChecksum(
  manifest: ChunkManifestChecksumInput,
): string {
  const canonicalManifest = {
    requestId: manifest.requestId,
    schemaVersion: manifest.schemaVersion,
    generationVersion: manifest.generationVersion,
    chunkCount: manifest.chunkCount,
    totalSize: manifest.totalSize,
    checksum: manifest.checksum,
    chunks: [...manifest.chunks].sort((a, b) => a.index - b.index),
  };
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(canonicalManifest))
    .digest('hex');
}

export function assertSupportedExportSchemaVersion(
  schemaVersion: string,
): void {
  if (
    !SUPPORTED_EXPORT_SCHEMA_VERSIONS.includes(
      schemaVersion as (typeof SUPPORTED_EXPORT_SCHEMA_VERSIONS)[number],
    )
  ) {
    throw new Error(
      `Unsupported export schema version "${schemaVersion}". Supported versions: ${SUPPORTED_EXPORT_SCHEMA_VERSIONS.join(', ')}.`,
    );
  }
}
