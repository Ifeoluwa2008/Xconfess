import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import fixture from '../../../test-fixtures/key-rotation-rehearsal.json';

const script = resolve(__dirname, '../../../scripts/key-rotation-rehearsal.js');

describe('key rotation rehearsal CLI', () => {
  it('verifies target-only decryption and leaves dry-run fixture state unchanged', () => {
    const completed = JSON.parse(
      execFileSync(process.execPath, [script], { encoding: 'utf8' }),
    ) as { ok: boolean; fixtureRows: number; verification: string };
    const dryRun = JSON.parse(
      execFileSync(process.execPath, [script, '--dry-run'], {
        encoding: 'utf8',
      }),
    ) as { dryRun: boolean; fixtureRows: number; verification: string };

    expect(completed.ok).toBe(true);
    expect(completed.fixtureRows).toBe(fixture.rows.length);
    expect(completed.verification).toContain('target-only decrypt');
    expect(dryRun.dryRun).toBe(true);
    expect(dryRun.fixtureRows).toBe(fixture.rows.length);
    expect(dryRun.verification).toContain('no fixture state changed');

  });

  it('resumes idempotently from a checkpoint across separate CLI invocations', () => {
    const temporaryDirectory = mkdtempSync(join(tmpdir(), 'xc-rotation-'));
    const checkpoint = join(
      temporaryDirectory,
      'key-rotation-rehearsal-state.json',
    );

    try {
      const interrupted = JSON.parse(
        execFileSync(
          process.execPath,
          [
            script,
            '--state-file',
            checkpoint,
            '--interrupt-after-batches',
            '1',
          ],
          { encoding: 'utf8' },
        ),
      ) as { interrupted: boolean; lastProcessedId: string };
      expect(interrupted.interrupted).toBe(true);
      expect(interrupted.lastProcessedId).toBe('row-002');

      const resumed = JSON.parse(
        execFileSync(
          process.execPath,
          [script, '--state-file', checkpoint, '--resume'],
          { encoding: 'utf8' },
        ),
      ) as { interrupted: boolean; verification: string };
      expect(resumed.interrupted).toBe(false);
      expect(resumed.verification).toContain('target-only decrypt');

      const dryRunCheckpoint = join(temporaryDirectory, 'dry-run-state.json');
      const interruptedDryRun = spawnSync(
        process.execPath,
        [
          script,
          '--dry-run',
          '--state-file',
          dryRunCheckpoint,
          '--interrupt-after-batches',
          '1',
        ],
        { encoding: 'utf8' },
      );
      expect(interruptedDryRun.status).toBe(75);
      expect(existsSync(dryRunCheckpoint)).toBe(false);
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  });

  it('rejects database connection options rather than connecting to a database', () => {
    const result = spawnSync(
      process.execPath,
      [script, '--database-url', 'postgres://synthetic.invalid'],
      { encoding: 'utf8' },
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Unsupported option: --database-url');
    expect(result.stderr).not.toContain('synthetic.invalid');
  });
});
