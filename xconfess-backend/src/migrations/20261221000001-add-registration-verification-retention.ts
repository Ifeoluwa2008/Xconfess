import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRegistrationVerificationRetention20261221000001
  implements MigrationInterface
{
  name = 'AddRegistrationVerificationRetention20261221000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "user"
        ADD COLUMN IF NOT EXISTS "email_verified" boolean NOT NULL DEFAULT true,
        ADD COLUMN IF NOT EXISTS "registration_verification_token_hash" varchar(64),
        ADD COLUMN IF NOT EXISTS "registration_verification_token_expires_at" timestamp;
      CREATE INDEX IF NOT EXISTS "IDX_user_unverified_registration_retention"
        ON "user" ("createdAt")
        WHERE "email_verified" = false;
    `);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM pg_type WHERE typname = 'audit_logs_action_enum'
        ) THEN
          ALTER TYPE "audit_logs_action_enum"
            ADD VALUE IF NOT EXISTS 'user_registration_retention_cleanup';
        END IF;
      END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_user_unverified_registration_retention";
      ALTER TABLE "user"
        DROP COLUMN IF EXISTS "registration_verification_token_expires_at",
        DROP COLUMN IF EXISTS "registration_verification_token_hash",
        DROP COLUMN IF EXISTS "email_verified";
    `);
  }
}
