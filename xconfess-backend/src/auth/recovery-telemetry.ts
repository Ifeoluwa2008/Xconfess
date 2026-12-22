import { Injectable, Optional } from '@nestjs/common';
import { AppLogger } from '../logger/logger.service';

export type RecoveryOperation = 'password_request' | 'password_reset';
export type RecoveryOutcome =
  | 'accepted'
  | 'failure'
  | 'success'
  | 'invalid'
  | 'expired'
  | 'reused';
export type RecoveryDecision = 'allowed' | 'denied';

@Injectable()
export class RecoveryTelemetry {
  private readonly logger: AppLogger;

  constructor(@Optional() logger?: AppLogger) {
    this.logger = logger ?? new AppLogger();
  }

  recordOutcome(
    operation: RecoveryOperation,
    outcome: RecoveryOutcome,
  ): void {
    this.logger.incrementCounter(
      'account_recovery_outcomes',
      1,
      { recovery_operation: operation, recovery_outcome: outcome },
    );
  }

  recordRateLimitDecision(
    operation: RecoveryOperation,
    decision: RecoveryDecision,
  ): void {
    this.logger.incrementCounter(
      'account_recovery_rate_limit_decisions',
      1,
      { recovery_operation: operation, recovery_decision: decision },
    );
  }
}
