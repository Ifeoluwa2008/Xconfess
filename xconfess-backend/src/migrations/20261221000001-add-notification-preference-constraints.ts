import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddNotificationPreferenceConstraints20261221000001
  implements MigrationInterface
{
  name = 'AddNotificationPreferenceConstraints20261221000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const [preferenceIssues, digestIssues] = await Promise.all([
      queryRunner.query(`
        SELECT
          COUNT(*) FILTER (
            WHERE "timezone" IS NOT NULL
              AND NOT EXISTS (
                SELECT 1 FROM pg_timezone_names WHERE name = "timezone"
              )
          ) AS "invalidTimezoneCount",
          COUNT(*) FILTER (
            WHERE CASE
              WHEN jsonb_typeof("topic_preferences") = 'object' THEN EXISTS (
                SELECT 1
                FROM jsonb_each("topic_preferences") AS topic(key, policy)
                WHERE jsonb_typeof(topic.policy) <> 'object'
                  OR topic.policy - 'muted' - 'priority' <> '{}'::jsonb
                  OR (
                    topic.policy ? 'muted'
                    AND jsonb_typeof(topic.policy->'muted') <> 'boolean'
                  )
                  OR (
                    topic.policy ? 'priority'
                    AND jsonb_typeof(topic.policy->'priority') <> 'boolean'
                  )
                  OR (
                    topic.policy->'muted' = 'true'::jsonb
                    AND topic.policy->'priority' = 'true'::jsonb
                  )
              )
              ELSE TRUE
            END
          ) AS "invalidEventPolicyCount"
        FROM "notification_preferences"
      `),
      queryRunner.query(`
        SELECT COUNT(*) AS "invalidChannelCount"
        FROM "notification_digest_records"
        WHERE "channel" NOT IN ('email', 'in_app', 'push')
      `),
    ]);

    const invalidTimezoneCount = Number(preferenceIssues[0].invalidTimezoneCount);
    const invalidEventPolicyCount = Number(
      preferenceIssues[0].invalidEventPolicyCount,
    );
    const invalidChannelCount = Number(digestIssues[0].invalidChannelCount);

    if (invalidTimezoneCount || invalidEventPolicyCount || invalidChannelCount) {
      throw new Error(
        'Notification constraint migration stopped before mutation: ' +
          `notification_preferences.timezone=${invalidTimezoneCount}, ` +
          `notification_preferences.topic_preferences=${invalidEventPolicyCount}, ` +
          `notification_digest_records.channel=${invalidChannelCount}. ` +
          'Correct the reported records and retry; record values are not included.',
      );
    }

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "is_valid_notification_timezone"(candidate text)
      RETURNS boolean
      LANGUAGE sql
      STABLE
      STRICT
      AS $function$
        SELECT EXISTS (
          SELECT 1 FROM pg_timezone_names WHERE name = candidate
        );
      $function$;

      CREATE OR REPLACE FUNCTION "is_valid_notification_topic_preferences"(preferences jsonb)
      RETURNS boolean
      LANGUAGE sql
      IMMUTABLE
      STRICT
      AS $function$
        SELECT CASE
          WHEN jsonb_typeof(preferences) <> 'object' THEN false
          ELSE NOT EXISTS (
            SELECT 1
            FROM jsonb_each(preferences) AS topic(key, policy)
            WHERE jsonb_typeof(topic.policy) <> 'object'
              OR topic.policy - 'muted' - 'priority' <> '{}'::jsonb
              OR (
                topic.policy ? 'muted'
                AND jsonb_typeof(topic.policy->'muted') <> 'boolean'
              )
              OR (
                topic.policy ? 'priority'
                AND jsonb_typeof(topic.policy->'priority') <> 'boolean'
              )
              OR (
                topic.policy->'muted' = 'true'::jsonb
                AND topic.policy->'priority' = 'true'::jsonb
              )
          )
        END;
      $function$;

      ALTER TABLE "notification_preferences"
        ADD CONSTRAINT "CHK_notification_preferences_timezone_valid"
          CHECK (
            "timezone" IS NULL
            OR "is_valid_notification_timezone"("timezone")
          ),
        ADD CONSTRAINT "CHK_notification_preferences_topic_preferences_valid"
          CHECK (
            "is_valid_notification_topic_preferences"("topic_preferences")
          );

      ALTER TABLE "notification_digest_records"
        ADD CONSTRAINT "CHK_notification_digest_records_channel_valid"
          CHECK ("channel" IN ('email', 'in_app', 'push'));
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "notification_digest_records"
        DROP CONSTRAINT IF EXISTS "CHK_notification_digest_records_channel_valid";
      ALTER TABLE "notification_preferences"
        DROP CONSTRAINT IF EXISTS "CHK_notification_preferences_topic_preferences_valid",
        DROP CONSTRAINT IF EXISTS "CHK_notification_preferences_timezone_valid";
      DROP FUNCTION IF EXISTS "is_valid_notification_topic_preferences"(jsonb);
      DROP FUNCTION IF EXISTS "is_valid_notification_timezone"(text);
    `);
  }
}
