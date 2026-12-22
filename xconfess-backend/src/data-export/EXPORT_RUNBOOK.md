# Export Queue Failure Recovery Runbook

## Overview

The export queue (`export-queue`) processes user data export requests. Unlike the
notification queue, it has **no dead-letter queue (DLQ)**. Failed jobs transition
the export record to `FAILED` status with `retryCount` and `lastFailureReason`
persisted for operator investigation.

## Queue Configuration

| Setting | Value |
|---|---|
| Queue name | `export-queue` |
| DLQ | None (no automatic retry at BullMQ level) |
| Job name | `process-export` |
| Failure handling | Inline `markExportFailed()` with retryCount increment; BullMQ retries apply |

## Lifecycle States

```
PENDING → PROCESSING → READY
                     → FAILED (with retryCount, lastFailureReason)
READY → EXPIRED (after the download TTL)
```

## Common Failure Scenarios

### 1. Database Connection Lost
- **Symptom**: `markExportProcessing` or `compileUserData` throws connection error
- **LastFailureReason**: `DB connection lost` or similar
- **Recovery**: User can retry via the UI (creates a new export request after 7-day cooldown elapses)

### 2. Data Compilation Timeout
- **Symptom**: `compileUserData` exceeds timeout for large datasets
- **LastFailureReason**: `timeout`
- **Recovery**: Check user data size; consider increasing timeout or chunking strategy

### 3. ZIP Generation Memory Error
- **Symptom**: `archiver` throws out-of-memory during chunked ZIP creation
- **LastFailureReason**: `out of memory` or similar
- **Recovery**: Monitor memory usage; may need to reduce CHUNK_SIZE_LIMIT

## Investigating Failed Exports

```sql
-- Find all failed exports with their failure reasons
SELECT id, userId, "retryCount", "lastFailureReason", "failedAt"
FROM export_requests
WHERE status = 'FAILED'
ORDER BY "failedAt" DESC;

-- Find exports stuck in PROCESSING (possible zombie jobs)
SELECT id, userId, "processingAt"
FROM export_requests
WHERE status = 'PROCESSING'
AND "processingAt" < NOW() - INTERVAL '30 minutes';
```

## Manual Retry

There is no automatic retry mechanism. To retry a failed export:

1. The user creates a new export request (subject to 7-day cooldown)
2. Operators can manually reset a FAILED record to PENDING and re-enqueue:
   ```sql
   UPDATE export_requests
   SET status = 'PENDING', "failedAt" = NULL, "retryCount" = 0
   WHERE id = '<request-id>';
   ```
3. Then enqueue the job via the application or BullMQ dashboard

## Monitoring

- **retryCount**: Incremented on each failure; persists across attempts
- **lastFailureReason**: Human-readable error message from the processor
- **failedAt**: Timestamp of the most recent failure
- Use `GET /data-export/:id/status` to check the full lifecycle timeline

## Chunk integrity and resume

The signed download bootstrap returns the ordered chunk manifest and a
`manifestChecksum`. A chunk URL signature includes that checksum and the URL
expiry. Clients may retry missing chunks until `expiresAt`, and should verify
each `X-Chunk-Checksum` header against SHA-256 of the response bytes before
assembling the archive. The assembled bytes must match the manifest's `checksum`.
Any server-side chunk mismatch returns HTTP 410, marks the export `FAILED`, and
removes all its chunks. Never treat a partial download as a complete ZIP.

## Bounded cleanup

`DataCleanupService` persists separate UUID cursors for expired export records
and orphan chunk rows in `export_cleanup_checkpoints`. It processes up to
`EXPORT_CLEANUP_BATCH_SIZE` rows per batch (default 100), deleting chunk blobs
before clearing artifact metadata. A retry resumes after the last successfully
committed batch; if a batch fails, its cursor is not advanced. Pending,
processing, retryable failed jobs, and READY exports within their download TTL
are not candidates. Dry-run mode reports aggregate counts without advancing
checkpoints or deleting data. Audit events contain aggregate counts and a
bounded list of request IDs only, never archive contents.

Preview with `GET /data-export/preview` is read-only and count-only. It does
not enqueue jobs; preview counts and the approximate size may change before
generation.
