import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

describe('migration gate encrypted-field preflight', () => {
  it('emits field-only inventory and skips live database access by default', () => {
    const gate = resolve(__dirname, '../../../scripts/migration-gate.js');
    const output = execFileSync(
      process.execPath,
      [gate, '--dry-run', '--json'],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          MIGRATION_GATE_DATABASE_CHECK: 'false',
        },
      },
    );
    const summary = JSON.parse(output) as {
      encryptedFieldInventory: Array<{
        entity: string;
        fields: string[];
        keyVersionField: string | null;
        keyVersionMode: string;
      }>;
      findings: Array<{ check: string; message: string }>;
    };
    const confession = summary.encryptedFieldInventory.find((entry) =>
      entry.entity.endsWith('confession.entity.ts'),
    );

    expect(confession).toMatchObject({
      fields: expect.arrayContaining(['encryptedContent', 'wrappedDek']),
      keyVersionField: 'keyVersion',
      keyVersionMode: 'column',
    });
    expect(
      summary.findings.some(
        (finding) =>
          finding.check === 'schema-drift' &&
          finding.message.includes('check skipped'),
      ),
    ).toBe(true);
    expect(output).not.toContain('ENCRYPTION_MASTER_KEY_v1=');
  });
});
