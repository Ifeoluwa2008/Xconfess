# Key rotation rehearsal

Run `npm run key-rotation:rehearsal` before changing production master keys.
This rehearsal reads only the committed synthetic fixture and never creates a
database connection or reads database URL/environment settings. Its explicit
test keys are disposable and must never be copied into application
configuration.

The rehearsal rotates synthetic AES-256-GCM envelope rows in bounded batches,
checks the encrypted content remains unchanged, and verifies all rows decrypt
with the target key alone but not with the source key. It then restores a
captured synthetic snapshot to verify the rollback boundary: reverting wrapped
DEKs requires the original key to remain available.

To exercise interruption recovery using an encrypted local checkpoint:

```bash
node scripts/key-rotation-rehearsal.js \
  --state-file /tmp/xconfess-key-rotation-rehearsal.json \
  --interrupt-after-batches 1
node scripts/key-rotation-rehearsal.js \
  --state-file /tmp/xconfess-key-rotation-rehearsal.json \
  --resume
```

The first command intentionally exits with status `75` after writing the
synthetic checkpoint; the second resumes after its last processed row.
Checkpoint state contains only fixture ciphertext and key-version metadata.
Remove that specific state file after the exercise. `--dry-run` validates
decryption and batch selection without changing fixture state.

The separate `npm run migration:gate` database preflight is read-only and
checks persisted encrypted-field key-version compatibility when explicitly
authorized with `MIGRATION_GATE_DATABASE_CHECK=true`. Run it before applying
schema migrations that affect encrypted columns.

The admin key-rotation worker also advances by confession ID rather than
offset, so rows leave a batch without shifting later rows out of the scan. Use
the returned `lastProcessedId` as `resumeAfterId`. If a row fails, the safe
checkpoint stays before the failed row so a later run can retry it; completed
rows are detected as already current and are not rewrapped again.
