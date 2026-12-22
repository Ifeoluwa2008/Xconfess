# Data Export Retention & Expiry

Reference for export job lifecycle, download token behaviour, and retention defaults.

## Defaults

| Parameter | Value | Source |
|---|---|---|
| Download TTL | 24 hours after `createdAt` | `app.exportDownloadTtlMs` (fallback: `24 * 60 * 60 * 1000`) |
| Rate limit | 1 per 7 days per user | Hardcoded in `requestExport()` |
| Token cleanup | Runs via `expireStaleDownloadTokens()` | `DATA_EXPORT_TTL_MS` env var |

## Export Manifest

Exports include `export_manifest.json` with both `schemaVersion: "1.1"` and
`generationVersion: "1.0.0"`. Schema `1.0` is also supported for existing
archives; it has no `generationVersion` and is treated as a legacy generation.
Unknown schema versions are rejected with an explicit unsupported-version
error. The manifest lists each exported file, its source, and each field's type
and nullability. It does not include credentials, tokens, staff-only
moderation annotations, internal secret names, or deleted content.

The authenticated `GET /data-export/preview` endpoint returns section counts
and a rough size estimate only. It never includes record contents or enqueues a
job, and its response warns that eligibility can change before generation.

For a chunked export, the initial signed download returns a manifest containing
the schema/generation versions, total size, archive checksum, and ordered
`{index, size, checksum, downloadUrl}` chunk descriptors. `manifestChecksum`
binds those descriptors to the request and is included in every signed chunk
URL. Each chunk URL is valid only through the response's `expiresAt`, which is
the earlier of the configured TTL and the export's retention deadline. Clients
can resume by downloading only missing indexes, but should verify every chunk
with SHA-256 and compare the final concatenated archive checksum. A mismatched
chunk or manifest is rejected; detected corruption marks the export failed and
purges all chunks so a partial archive cannot remain READY.

See the [Data Export Data Dictionary](./data-export-data-dictionary.md) for
synthetic field examples, collection details, and privacy rationale.

## Export Statuses

| Status | Meaning |
|---|---|
| `PENDING` | Queued, waiting for background job |
| `PROCESSING` | Job picked up, file being generated |
| `READY` | File available for download |
| `FAILED` | Job failed (retryable) |
| `CANCELLED` | Owner canceled or account/privacy state changed; artifact and chunks are purged |
| `EXPIRED` | Download window elapsed |

## Snapshot Consistency

The worker records a hash of the owner's privacy state when processing starts, checks it after compilation and chunk creation, and conditionally publishes only while the request is still `PROCESSING`. Account deletion, activation changes, and privacy-settings updates synchronously cancel that user's pending, processing, failed, and ready exports. Download-link issuance and every file/chunk delivery also verify current ownership, user existence, consent, and the stored snapshot hash. Missing users are rejected as not found, consent withdrawal as forbidden, and stale snapshots as gone; the associated export artifacts are purged.

Apply migration `AddExportPrivacySnapshotVersion20261021000001` before deploying this behavior. Exports created before the migration have no fingerprint and will be invalidated on their next link or download attempt.

Apply migration `AddExportManifestAndCleanupCheckpoints20261222000001` before
deploying versioned manifests and resumable chunks.

## Download Token Rules

1. A one-time random nonce is generated per `generateSignedDownloadUrl()` call.
2. Only the HMAC-SHA256 hash is stored in `downloadTokenHash`.
3. On first successful download, `downloadTokenHash` is cleared and `downloadedAt` is stamped.
4. Replay attempts (same token, or after `downloadedAt` is set) are rejected.
5. Tokens expire when `createdAt + TTL` elapses, even if never used.

## Redownload Behaviour

| File Available | Token Active | `canRedownload` | `canRequestNewLink` |
|---|---|---|---|
| Yes | Yes | `true` | `false` |
| Yes | No | `false` | `true` |
| No | - | `false` | `false` |

## Retention garbage collection

The daily cleanup scans in bounded batches (default 100, configurable with
`EXPORT_CLEANUP_BATCH_SIZE`) and persists a cursor for expired exports and
orphan chunk rows. It clears old artifact bytes/checksums while retaining
lifecycle rows for audit. Pending, processing, failed/retryable jobs, and READY
exports still inside the download TTL are excluded. A failed batch does not
advance its checkpoint; rerunning is idempotent. `EXPORT_CLEANUP_DRY_RUN=true`
reports aggregate counts without changing artifacts or checkpoints.

## Code References

- Service: `src/data-export/data-export.service.ts`
- Constants: `src/data-export/data-export.constants.ts`
- Cleanup scheduler: `src/data-export/data-export-cleanup.ts`
- Tests: `src/data-export/data-export.service.spec.ts`
