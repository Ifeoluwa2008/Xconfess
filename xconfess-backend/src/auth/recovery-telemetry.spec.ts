import { AppLogger } from '../logger/logger.service';
import { RecoveryTelemetry } from './recovery-telemetry';

describe('RecoveryTelemetry', () => {
  it('records bounded recovery outcomes and decisions', () => {
    const logger = new AppLogger();
    const telemetry = new RecoveryTelemetry(logger);

    telemetry.recordOutcome('password_request', 'accepted');
    telemetry.recordOutcome('password_reset', 'success');
    telemetry.recordRateLimitDecision('password_request', 'allowed');
    telemetry.recordRateLimitDecision('password_reset', 'denied');

    const snapshot = logger.getMetricsSnapshot();
    expect(snapshot.counters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'account_recovery_outcomes',
          labels: expect.objectContaining({
            recovery_operation: expect.any(String),
            recovery_outcome: expect.any(String),
          }),
        }),
        expect.objectContaining({
          name: 'account_recovery_rate_limit_decisions',
          labels: expect.objectContaining({
            recovery_operation: expect.any(String),
            recovery_decision: expect.any(String),
          }),
        }),
      ]),
    );
  });

  it('does not emit arbitrary identifiers as metric dimensions', () => {
    const logger = new AppLogger();
    const telemetry = new RecoveryTelemetry(logger);
    const sensitive = 'person@example.com 203.0.113.10 reset-token account-42';

    telemetry.recordOutcome(
      'password_request',
      sensitive as 'accepted',
    );
    telemetry.recordRateLimitDecision(
      'password_reset',
      sensitive as 'denied',
    );

    const serialized = JSON.stringify(logger.getMetricsSnapshot());
    expect(serialized).not.toContain('person@example.com');
    expect(serialized).not.toContain('203.0.113.10');
    expect(serialized).not.toContain('reset-token');
    expect(serialized).not.toContain('account-42');
  });
});
