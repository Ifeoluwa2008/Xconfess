import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddExportManifestAndCleanupCheckpoints20261222000001
  implements MigrationInterface
{
  name = 'AddExportManifestAndCleanupCheckpoints20261222000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('export_requests')) {
      await queryRunner.query(`
        ALTER TABLE "export_requests"
          ADD COLUMN IF NOT EXISTS "manifestChecksum" varchar(64),
          ADD COLUMN IF NOT EXISTS "schemaVersion" varchar(16),
          ADD COLUMN IF NOT EXISTS "generationVersion" varchar(32);
      `);
    }

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "export_cleanup_checkpoints" (
        "checkpoint_name" varchar(64) PRIMARY KEY,
        "last_processed_id" uuid,
        "updated_at" timestamptz NOT NULL DEFAULT now()
      );
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP TABLE IF EXISTS "export_cleanup_checkpoints";',
    );
    if (await queryRunner.hasTable('export_requests')) {
      await queryRunner.query(`
        ALTER TABLE "export_requests"
          DROP COLUMN IF EXISTS "manifestChecksum",
          DROP COLUMN IF EXISTS "schemaVersion",
          DROP COLUMN IF EXISTS "generationVersion";
      `);
    }
  }
}
