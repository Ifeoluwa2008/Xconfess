import { QueryRunner } from 'typeorm';
import { AddNotificationPreferenceConstraints20261221000001 } from '../migrations/20261221000001-add-notification-preference-constraints';

describe('AddNotificationPreferenceConstraints migration', () => {
  it('reports invalid existing fields before making schema changes', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([
        { invalidTimezoneCount: '2', invalidEventPolicyCount: '1' },
      ])
      .mockResolvedValueOnce([{ invalidChannelCount: '0' }]);
    const migration = new AddNotificationPreferenceConstraints20261221000001();

    await expect(
      migration.up({ query } as unknown as QueryRunner),
    ).rejects.toThrow(
      'notification_preferences.timezone=2, notification_preferences.topic_preferences=1',
    );

    expect(query).toHaveBeenCalledTimes(2);
    expect(
      query.mock.calls.some(([sql]: [string]) => sql.includes('ADD CONSTRAINT')),
    ).toBe(false);
  });

  it('adds constraints only after all existing records validate', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([
        { invalidTimezoneCount: '0', invalidEventPolicyCount: '0' },
      ])
      .mockResolvedValueOnce([{ invalidChannelCount: '0' }])
      .mockResolvedValueOnce([]);
    const migration = new AddNotificationPreferenceConstraints20261221000001();

    await migration.up({ query } as unknown as QueryRunner);

    expect(query).toHaveBeenCalledTimes(3);
    expect(query.mock.calls[2][0]).toContain('ADD CONSTRAINT');
  });

  it('removes constraints and helper functions on rollback', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const migration = new AddNotificationPreferenceConstraints20261221000001();

    await migration.down({ query } as unknown as QueryRunner);

    expect(query.mock.calls[0][0]).toContain('DROP CONSTRAINT');
    expect(query.mock.calls[0][0]).toContain('DROP FUNCTION');
  });
});
