import { getLogger } from './logger.js';
import config from '../config/config.js';

const logger = getLogger('CircuitBreaker');

export enum CircuitState {
  CLOSED = 'CLOSED',
  OPEN = 'OPEN',
  HALF_OPEN = 'HALF_OPEN',
}

export interface CircuitBreakerOptions {
  failureThreshold?: number;
  resetTimeoutMs?: number;
  halfOpenMaxRetries?: number;
  name?: string;
}

export class CircuitBreaker {
  private state: CircuitState = CircuitState.CLOSED;
  private failureCount: number = 0;
  private successCount: number = 0;
  private lastFailureTime: number = 0;
  private failureThreshold: number;
  private resetTimeoutMs: number;
  private halfOpenMaxRetries: number;
  private name: string;

  constructor(options: CircuitBreakerOptions = {}) {
    this.failureThreshold = options.failureThreshold || config.circuitBreaker.failureThreshold;
    this.resetTimeoutMs = options.resetTimeoutMs || config.circuitBreaker.resetTimeoutMs;
    this.halfOpenMaxRetries = options.halfOpenMaxRetries || config.circuitBreaker.halfOpenMaxRetries;
    this.name = options.name || 'CircuitBreaker';
  }

  /**
   * Get current state
   */
  getState(): CircuitState {
    return this.state;
  }

  /**
   * Check if circuit should transition from OPEN to HALF_OPEN
   */
  private shouldAttemptReset(): boolean {
    return Date.now() - this.lastFailureTime >= this.resetTimeoutMs;
  }

  /**
   * Execute a function with circuit breaker protection
   */
  async execute<T>(fn: () => Promise<T>): Promise<T> {
    // Check if we should transition from OPEN to HALF_OPEN
    if (this.state === CircuitState.OPEN && this.shouldAttemptReset()) {
      this.state = CircuitState.HALF_OPEN;
      this.successCount = 0;
      logger.info({ name: this.name }, 'Circuit breaker transitioned to HALF_OPEN');
    }

    if (this.state === CircuitState.OPEN) {
      const error = new Error('Circuit breaker is OPEN');
      logger.warn({ name: this.name }, 'Circuit breaker is OPEN, failing fast');
      throw error;
    }

    try {
      const result = await fn();

      // Success - update state
      if (this.state === CircuitState.HALF_OPEN) {
        this.successCount++;

        if (this.successCount >= this.halfOpenMaxRetries) {
          this.state = CircuitState.CLOSED;
          this.failureCount = 0;
          this.successCount = 0;
          logger.info({ name: this.name }, 'Circuit breaker closed after successful probes');
        } else {
          logger.debug(
            { name: this.name, successCount: this.successCount },
            'Probe in HALF_OPEN state succeeded'
          );
        }
      } else if (this.state === CircuitState.CLOSED && this.failureCount > 0) {
        // Reset failure count on success in CLOSED state
        this.failureCount = 0;
      }

      return result;
    } catch (error) {
      this.failureCount++;
      this.lastFailureTime = Date.now();

      logger.error(
        { name: this.name, failureCount: this.failureCount, error },
        'Request failed'
      );

      if (this.state === CircuitState.HALF_OPEN) {
        // One failure in HALF_OPEN moves back to OPEN
        this.state = CircuitState.OPEN;
        logger.warn({ name: this.name }, 'Circuit breaker reopened due to failed probe');
      } else if (this.state === CircuitState.CLOSED && this.failureCount >= this.failureThreshold) {
        this.state = CircuitState.OPEN;
        logger.error(
          { name: this.name, threshold: this.failureThreshold },
          'Circuit breaker opened due to failure threshold reached'
        );
      }

      throw error;
    }
  }

  /**
   * Synchronous execute for non-async operations
   */
  executeSync<T>(fn: () => T): T {
    if (this.state === CircuitState.OPEN && this.shouldAttemptReset()) {
      this.state = CircuitState.HALF_OPEN;
      this.successCount = 0;
      logger.info({ name: this.name }, 'Circuit breaker transitioned to HALF_OPEN');
    }

    if (this.state === CircuitState.OPEN) {
      const error = new Error('Circuit breaker is OPEN');
      logger.warn({ name: this.name }, 'Circuit breaker is OPEN, failing fast');
      throw error;
    }

    try {
      const result = fn();

      if (this.state === CircuitState.HALF_OPEN) {
        this.successCount++;

        if (this.successCount >= this.halfOpenMaxRetries) {
          this.state = CircuitState.CLOSED;
          this.failureCount = 0;
          this.successCount = 0;
          logger.info({ name: this.name }, 'Circuit breaker closed after successful probes');
        }
      } else if (this.state === CircuitState.CLOSED && this.failureCount > 0) {
        this.failureCount = 0;
      }

      return result;
    } catch (error) {
      this.failureCount++;
      this.lastFailureTime = Date.now();

      logger.error(
        { name: this.name, failureCount: this.failureCount, error },
        'Request failed'
      );

      if (this.state === CircuitState.HALF_OPEN) {
        this.state = CircuitState.OPEN;
        logger.warn({ name: this.name }, 'Circuit breaker reopened due to failed probe');
      } else if (this.state === CircuitState.CLOSED && this.failureCount >= this.failureThreshold) {
        this.state = CircuitState.OPEN;
        logger.error(
          { name: this.name, threshold: this.failureThreshold },
          'Circuit breaker opened due to failure threshold reached'
        );
      }

      throw error;
    }
  }

  /**
   * Reset circuit breaker to CLOSED state
   */
  reset(): void {
    this.state = CircuitState.CLOSED;
    this.failureCount = 0;
    this.successCount = 0;
    this.lastFailureTime = 0;
    logger.info({ name: this.name }, 'Circuit breaker manually reset');
  }

  /**
   * Get detailed state information
   */
  getMetrics() {
    return {
      state: this.state,
      failureCount: this.failureCount,
      successCount: this.successCount,
      lastFailureTime: this.lastFailureTime,
      failureThreshold: this.failureThreshold,
      resetTimeoutMs: this.resetTimeoutMs,
    };
  }
}

export default CircuitBreaker;
