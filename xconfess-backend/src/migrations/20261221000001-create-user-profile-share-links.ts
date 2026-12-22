import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUserProfileShareLinks20261221000001 implements MigrationInterface {
  name = 'CreateUserProfileShareLinks20261221000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "user_profile_share_links" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" integer NOT NULL,
        "token_hash" varchar(64) NOT NULL,
        "expires_at" timestamptz NOT NULL,
        "revoked_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_user_profile_share_links" PRIMARY KEY ("id")
      );
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_user_profile_share_links_token_hash"
        ON "user_profile_share_links" ("token_hash");
      CREATE INDEX IF NOT EXISTS "IDX_user_profile_share_links_user_id"
        ON "user_profile_share_links" ("user_id");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "user_profile_share_links"');
  }
}
