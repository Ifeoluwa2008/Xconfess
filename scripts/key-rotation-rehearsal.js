#!/usr/bin/env node
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const fixturePath = path.resolve(__dirname, '../test-fixtures/key-rotation-rehearsal.json');
const ALGORITHM = 'aes-256-gcm';

function seal(key, value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(value), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64');
}

function open(key, payload) {
  const bytes = Buffer.from(payload, 'base64');
  const decipher = crypto.createDecipheriv(ALGORITHM, key, bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([
    decipher.update(bytes.subarray(28)),
    decipher.final(),
  ]);
}

function wrapDek(key, dek) {
  return seal(key, dek);
}

function unwrapDek(key, wrappedDek) {
  return open(key, wrappedDek);
}

function makeRows(fixture, sourceKey) {
  return fixture.rows.map(({ id, content }) => {
    const dek = crypto.randomBytes(32);
    return {
      id,
      encryptedContent: seal(dek, Buffer.from(content, 'utf8')),
      wrappedDek: wrapDek(sourceKey, dek),
      keyVersion: fixture.sourceVersion,
    };
  });
}

function cloneRows(rows) {
  return rows.map((row) => ({ ...row }));
}

function rotateBatch(rows, options) {
  const {
    keys,
    targetVersion,
    batchSize,
    resumeAfterId = null,
    interruptAfterBatches = Infinity,
    dryRun = false,
  } = options;
  const nextRows = cloneRows(rows);
  let cursorId = resumeAfterId;
  let batchCount = 0;
  let rotated = 0;

  while (true) {
    const batch = nextRows
      .filter(
        (row) =>
          (!cursorId || row.id > cursorId) && row.keyVersion !== targetVersion,
      )
      .sort((a, b) => a.id.localeCompare(b.id))
      .slice(0, batchSize);
    if (batch.length === 0) break;

    batchCount++;
    for (const row of batch) {
      const sourceKey = keys[row.keyVersion];
      if (!sourceKey) {
        throw new Error('A fixture key required by an encrypted row is missing.');
      }
      const dek = unwrapDek(sourceKey, row.wrappedDek);
      if (!dryRun) {
        row.wrappedDek = wrapDek(keys[targetVersion], dek);
        row.keyVersion = targetVersion;
      }
      rotated++;
    }

    cursorId = batch[batch.length - 1].id;
    if (batchCount >= interruptAfterBatches) {
      return {
        rows: nextRows,
        lastProcessedId: cursorId,
        batchCount,
        rotated,
        interrupted: nextRows.some(
          (row) => row.id > cursorId && row.keyVersion !== targetVersion,
        ),
      };
    }
  }

  return {
    rows: nextRows,
    lastProcessedId: cursorId,
    batchCount,
    rotated,
    interrupted: false,
  };
}

function assertDecryptableWithOnly(rows, key, version) {
  for (const row of rows) {
    if (row.keyVersion !== version) {
      throw new Error('Encrypted rows are not all on the expected key version.');
    }
    const dek = unwrapDek(key, row.wrappedDek);
    open(dek, row.encryptedContent);
  }
}

function assertUndecryptableWithOnly(rows, key) {
  for (const row of rows) {
    let decrypted = false;
    try {
      open(unwrapDek(key, row.wrappedDek), row.encryptedContent);
      decrypted = true;
    } catch {
      // An authentication failure is the expected result for the wrong key.
    }
    if (decrypted) {
      throw new Error('A rotated row remained decryptable by a retired key.');
    }
  }
}

function rollbackToSnapshot(rows, snapshot) {
  const snapshotById = new Map(snapshot.map((row) => [row.id, row]));
  return rows.map((row) => {
    const prior = snapshotById.get(row.id);
    if (!prior) throw new Error('Rollback snapshot does not cover every fixture row.');
    return {
      ...row,
      wrappedDek: prior.wrappedDek,
      keyVersion: prior.keyVersion,
    };
  });
}

function readOptions(args) {
  const options = { dryRun: args.includes('--dry-run'), resume: false };
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === '--resume') options.resume = true;
    else if (arg === '--dry-run') continue;
    else if (arg === '--state-file' || arg === '--interrupt-after-batches') {
      if (!args[index + 1]) throw new Error(`${arg} requires a value.`);
      const value = args[++index];
      if (arg === '--interrupt-after-batches' && !/^[1-9]\d*$/.test(value)) {
        throw new Error('--interrupt-after-batches must be a positive integer.');
      }
      options[arg === '--state-file' ? 'stateFile' : 'interruptAfterBatches'] = value;
    } else {
      throw new Error(`Unsupported option: ${arg}`);
    }
  }
  if (options.resume && !options.stateFile) {
    throw new Error('--resume requires --state-file.');
  }
  return options;
}

function runCli(args = process.argv.slice(2)) {
  try {
    const options = readOptions(args);
    const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
    const keys = Object.fromEntries(
      Object.entries(fixture.testKeys).map(([version, hex]) => [
        version,
        Buffer.from(hex, 'hex'),
      ]),
    );
    const targetVersion = fixture.targetVersion;
    let rows;
    let originalRows;
    let resumeAfterId = null;

    if (options.resume) {
      const state = JSON.parse(fs.readFileSync(path.resolve(options.stateFile), 'utf8'));
      rows = state.rows;
      originalRows = state.originalRows;
      resumeAfterId = state.lastProcessedId;
    } else {
      rows = makeRows(fixture, keys[fixture.sourceVersion]);
      originalRows = cloneRows(rows);
      assertDecryptableWithOnly(rows, keys[fixture.sourceVersion], fixture.sourceVersion);
    }

    const result = rotateBatch(rows, {
      keys,
      targetVersion,
      batchSize: fixture.batchSize,
      resumeAfterId,
      interruptAfterBatches: options.interruptAfterBatches
        ? Number(options.interruptAfterBatches)
        : Infinity,
      dryRun: options.dryRun,
    });

    if (result.interrupted && options.stateFile && !options.dryRun) {
      fs.writeFileSync(
        path.resolve(options.stateFile),
        JSON.stringify({
          rows: result.rows,
          originalRows,
          lastProcessedId: result.lastProcessedId,
        }),
        { mode: 0o600 },
      );
    }

    if (!result.interrupted && !options.dryRun) {
      assertDecryptableWithOnly(result.rows, keys[targetVersion], targetVersion);
      assertUndecryptableWithOnly(
        result.rows,
        keys[fixture.sourceVersion],
      );
      const restored = rollbackToSnapshot(result.rows, originalRows);
      assertDecryptableWithOnly(
        restored,
        keys[fixture.sourceVersion],
        fixture.sourceVersion,
      );
      if (keys[fixture.sourceVersion].equals(keys[targetVersion])) {
        throw new Error('Fixture source and target keys must be distinct.');
      }
    }

    process.stdout.write(
      `${JSON.stringify({
        ok: !result.interrupted || (!!options.stateFile && !options.dryRun),
        dryRun: options.dryRun,
        fixtureRows: result.rows.length,
        rotated: result.rotated,
        batchCount: result.batchCount,
        lastProcessedId: result.lastProcessedId,
        interrupted: result.interrupted,
        verification: options.dryRun
          ? 'dry-run; no fixture state changed'
          : result.interrupted
            ? 'checkpoint saved; resume is idempotent'
            : 'target-only decrypt and snapshot rollback verified',
      })}\n`,
    );
    if (
      result.interrupted &&
      (!options.stateFile || options.dryRun)
    ) {
      process.exitCode = 75;
    }
  } catch (error) {
    process.stderr.write(`key-rotation-rehearsal: ${error.message}\n`);
    process.exitCode = 1;
  }
}

if (require.main === module) runCli();

module.exports = {
  assertDecryptableWithOnly,
  assertUndecryptableWithOnly,
  makeRows,
  readOptions,
  rollbackToSnapshot,
  rotateBatch,
};
