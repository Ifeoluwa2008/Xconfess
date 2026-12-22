import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddReportClaimLeases20261221000001 implements MigrationInterface {
  name = 'AddReportClaimLeases20261221000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const tableName = (await queryRunner.hasTable('reports'))
      ? 'reports'
      : (await queryRunner.hasTable('report'))
        ? 'report'
        : null;

    if (!tableName) {
      return;
    }

    await queryRunner.query(`
      ALTER TABLE "${tableName}"
        ADD COLUMN IF NOT EXISTS "claimed_by" integer NULL,
        ADD COLUMN IF NOT EXISTS "claim_started_at" timestamptz NULL,
        ADD COLUMN IF NOT EXISTS "claim_expires_at" timestamptz NULL,
        ADD COLUMN IF NOT EXISTS "claim_token" uuid NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_reports_claim_expiry"
        ON "${tableName}" ("claim_expires_at")
        WHERE "claim_expires_at" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const tableName = (await queryRunner.hasTable('reports'))
      ? 'reports'
      : (await queryRunner.hasTable('report'))
        ? 'report'
        : null;

    await queryRunner.query('DROP INDEX IF EXISTS "IDX_reports_claim_expiry"');
    if (!tableName) {
      return;
    }

    await queryRunner.query(`
      ALTER TABLE "${tableName}"
        DROP COLUMN IF EXISTS "claim_token",
        DROP COLUMN IF EXISTS "claim_expires_at",
        DROP COLUMN IF EXISTS "claim_started_at",
        DROP COLUMN IF EXISTS "claimed_by"
    `);
  }
}
