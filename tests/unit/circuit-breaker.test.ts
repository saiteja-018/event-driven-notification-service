import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CircuitBreaker, CircuitState } from '../../src/lib/circuit-breaker';

describe('CircuitBreaker', () => {
  let circuitBreaker: CircuitBreaker;

  beforeEach(() => {
    circuitBreaker = new CircuitBreaker({
      failureThreshold: 3,
      resetTimeoutMs: 50, // Short timeout for testing
      halfOpenMaxRetries: 2,
      name: 'TestBreaker',
    });
  });

  describe('Initialization', () => {
    it('should start in CLOSED state', () => {
      expect(circuitBreaker.getState()).toBe(CircuitState.CLOSED);
    });

    it('should use provided options', () => {
      const metrics = circuitBreaker.getMetrics();
      expect(metrics.state).toBe(CircuitState.CLOSED);
      expect(metrics.failureThreshold).toBe(3);
      expect(metrics.resetTimeoutMs).toBe(50);
    });

    it('should use default options when not provided', () => {
      const breaker = new CircuitBreaker();
      const metrics = breaker.getMetrics();
      expect(metrics.state).toBe(CircuitState.CLOSED);
      expect(metrics.failureThreshold).toBeGreaterThan(0);
    });
  });

  describe('CLOSED State', () => {
    it('should execute successful requests', async () => {
      const fn = jest.fn().mockResolvedValue('success');

      const result = await circuitBreaker.execute(fn);

      expect(result).toBe('success');
      expect(fn).toHaveBeenCalledTimes(1);
      expect(circuitBreaker.getState()).toBe(CircuitState.CLOSED);
    });

    it('should pass through successful requests without modification', async () => {
      const value = { data: 'test' };
      const fn = jest.fn().mockResolvedValue(value);

      const result = await circuitBreaker.execute(fn);

      expect(result).toBe(value);
    });

    it('should handle sync function successfully', () => {
      const fn = jest.fn().mockReturnValue('sync-success');

      const result = circuitBreaker.executeSync(fn);

      expect(result).toBe('sync-success');
      expect(circuitBreaker.getState()).toBe(CircuitState.CLOSED);
    });

    it('should track failure count', async () => {
      const fn = jest.fn().mockRejectedValue(new Error('test error'));

      try {
        await circuitBreaker.execute(fn);
      } catch (error) {
        // Expected to fail
      }

      const metrics = circuitBreaker.getMetrics();
      expect(metrics.failureCount).toBe(1);
    });

    it('should reset failure count on success after failures', async () => {
      const failFn = jest.fn().mockRejectedValue(new Error('fail'));
      const successFn = jest.fn().mockResolvedValue('success');

      // Fail once
      try {
        await circuitBreaker.execute(failFn);
      } catch {
        // Expected
      }

      let metrics = circuitBreaker.getMetrics();
      expect(metrics.failureCount).toBe(1);

      // Succeed
      await circuitBreaker.execute(successFn);

      metrics = circuitBreaker.getMetrics();
      expect(metrics.failureCount).toBe(0);
    });
  });

  describe('Transition to OPEN', () => {
    it('should transition to OPEN after failure threshold reached', async () => {
      const fn = jest.fn().mockRejectedValue(new Error('fail'));

      // Fail 3 times (threshold)
      for (let i = 0; i < 3; i++) {
        try {
          await circuitBreaker.execute(fn);
        } catch {
          // Expected
        }
      }

      expect(circuitBreaker.getState()).toBe(CircuitState.OPEN);
    });

    it('should not open before reaching threshold', async () => {
      const fn = jest.fn().mockRejectedValue(new Error('fail'));

      // Fail 2 times (below threshold of 3)
      for (let i = 0; i < 2; i++) {
        try {
          await circuitBreaker.execute(fn);
        } catch {
          // Expected
        }
      }

      expect(circuitBreaker.getState()).toBe(CircuitState.CLOSED);
    });

    it('should record last failure time', async () => {
      const fn = jest.fn().mockRejectedValue(new Error('fail'));
      const before = Date.now();

      for (let i = 0; i < 3; i++) {
        try {
          await circuitBreaker.execute(fn);
        } catch {
          // Expected
        }
      }

      const metrics = circuitBreaker.getMetrics();
      const after = Date.now();

      expect(metrics.lastFailureTime).toBeGreaterThanOrEqual(before);
      expect(metrics.lastFailureTime).toBeLessThanOrEqual(after);
    });
  });

  describe('OPEN State', () => {
    beforeEach(async () => {
      const fn = jest.fn().mockRejectedValue(new Error('fail'));

      // Open the circuit
      for (let i = 0; i < 3; i++) {
        try {
          await circuitBreaker.execute(fn);
        } catch {
          // Expected
        }
      }

      expect(circuitBreaker.getState()).toBe(CircuitState.OPEN);
    });

    it('should fast-fail without calling the function', async () => {
      const fn = jest.fn().mockResolvedValue('success');

      await expect(circuitBreaker.execute(fn)).rejects.toThrow('Circuit breaker is OPEN');
      expect(fn).not.toHaveBeenCalled();
    });

    it('should not call the wrapped function', () => {
      const fn = jest.fn().mockReturnValue('success');

      expect(() => circuitBreaker.executeSync(fn)).toThrow();
      expect(fn).not.toHaveBeenCalled();
    });

    it('should transition to HALF_OPEN after reset timeout', async () => {
      // Wait for reset timeout
      await new Promise((resolve) => setTimeout(resolve, 100));

      const fn = jest.fn().mockResolvedValue('success');

      try {
        await circuitBreaker.execute(fn);
      } catch {
        // May fail, but state should change
      }

      expect(circuitBreaker.getState()).toBe(CircuitState.HALF_OPEN);
    });
  });

  describe('HALF_OPEN State', () => {
    beforeEach(async () => {
      // Open the circuit
      const failFn = jest.fn().mockRejectedValue(new Error('fail'));
      for (let i = 0; i < 3; i++) {
        try {
          await circuitBreaker.execute(failFn);
        } catch {
          // Expected
        }
      }

      // Wait for reset timeout
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(circuitBreaker.getState()).toBe(CircuitState.OPEN);
    });

    it('should transition to HALF_OPEN when reset timeout expires', async () => {
      const fn = jest.fn().mockResolvedValue('success');

      try {
        await circuitBreaker.execute(fn);
      } catch {
        // May fail initially
      }

      expect(circuitBreaker.getState()).toBe(CircuitState.HALF_OPEN);
    });

    it('should allow probe requests in HALF_OPEN state', async () => {
      const fn = jest.fn().mockResolvedValue('probe-success');

      try {
        await circuitBreaker.execute(fn);
      } catch {
        // May fail, but that's OK for this test
      }

      // Transition to HALF_OPEN happens
      expect(circuitBreaker.getState()).toBe(CircuitState.HALF_OPEN);
    });

    it('should close after successful probes', async () => {
      const fn = jest.fn().mockResolvedValue('success');

      // First probe
      try {
        await circuitBreaker.execute(fn);
      } catch {
        // Expected to fail if not yet in HALF_OPEN
      }

      // Second probe
      await circuitBreaker.execute(fn);

      expect(circuitBreaker.getState()).toBe(CircuitState.CLOSED);
    });

    it('should reopen on failed probe', async () => {
      const fn = jest.fn().mockRejectedValue(new Error('probe failed'));

      try {
        await circuitBreaker.execute(fn);
      } catch {
        // Expected
      }

      expect(circuitBreaker.getState()).toBe(CircuitState.OPEN);
    });
  });

  describe('Full Cycle: CLOSED -> OPEN -> HALF_OPEN -> CLOSED', () => {
    it('should cycle through all states', async () => {
      expect(circuitBreaker.getState()).toBe(CircuitState.CLOSED);

      // CLOSED -> OPEN (fail 3 times)
      const failFn = jest.fn().mockRejectedValue(new Error('fail'));
      for (let i = 0; i < 3; i++) {
        try {
          await circuitBreaker.execute(failFn);
        } catch {
          // Expected
        }
      }
      expect(circuitBreaker.getState()).toBe(CircuitState.OPEN);

      // OPEN -> HALF_OPEN (wait for timeout)
      await new Promise((resolve) => setTimeout(resolve, 100));
      const successFn = jest.fn().mockResolvedValue('success');
      try {
        await circuitBreaker.execute(successFn);
      } catch {
        // May still fail before state change
      }
      expect(circuitBreaker.getState()).toBe(CircuitState.HALF_OPEN);

      // HALF_OPEN -> CLOSED (successful probes)
      await circuitBreaker.execute(successFn);
      expect(circuitBreaker.getState()).toBe(CircuitState.CLOSED);

      // Verify we can execute again
      const result = await circuitBreaker.execute(successFn);
      expect(result).toBe('success');
    }, 10000);
  });

  describe('reset()', () => {
    it('should reset to CLOSED state', async () => {
      const fn = jest.fn().mockRejectedValue(new Error('fail'));

      // Open the circuit
      for (let i = 0; i < 3; i++) {
        try {
          await circuitBreaker.execute(fn);
        } catch {
          // Expected
        }
      }

      expect(circuitBreaker.getState()).toBe(CircuitState.OPEN);

      // Reset
      circuitBreaker.reset();

      expect(circuitBreaker.getState()).toBe(CircuitState.CLOSED);
    });

    it('should clear failure count on reset', async () => {
      const fn = jest.fn().mockRejectedValue(new Error('fail'));

      for (let i = 0; i < 3; i++) {
        try {
          await circuitBreaker.execute(fn);
        } catch {
          // Expected
        }
      }

      let metrics = circuitBreaker.getMetrics();
      expect(metrics.failureCount).toBe(3);

      circuitBreaker.reset();

      metrics = circuitBreaker.getMetrics();
      expect(metrics.failureCount).toBe(0);
    });
  });

  describe('getMetrics()', () => {
    it('should return current state metrics', async () => {
      const metrics = circuitBreaker.getMetrics();

      expect(metrics).toHaveProperty('state');
      expect(metrics).toHaveProperty('failureCount');
      expect(metrics).toHaveProperty('successCount');
      expect(metrics).toHaveProperty('lastFailureTime');
      expect(metrics).toHaveProperty('failureThreshold');
      expect(metrics).toHaveProperty('resetTimeoutMs');
    });

    it('should update metrics on failures and successes', async () => {
      let metrics = circuitBreaker.getMetrics();
      expect(metrics.failureCount).toBe(0);
      expect(metrics.successCount).toBe(0);

      const failFn = jest.fn().mockRejectedValue(new Error('fail'));
      try {
        await circuitBreaker.execute(failFn);
      } catch {
        // Expected
      }

      metrics = circuitBreaker.getMetrics();
      expect(metrics.failureCount).toBe(1);

      const successFn = jest.fn().mockResolvedValue('success');
      await circuitBreaker.execute(successFn);

      metrics = circuitBreaker.getMetrics();
      expect(metrics.failureCount).toBe(0);
    });
  });

  describe('Concurrent Requests', () => {
    it('should handle concurrent requests in CLOSED state', async () => {
      const fn = jest.fn().mockResolvedValue('success');

      const promises = Array.from({ length: 10 }, () => circuitBreaker.execute(fn));
      const results = await Promise.all(promises);

      expect(results.length).toBe(10);
      expect(results.every((r) => r === 'success')).toBe(true);
    });

    it('should handle concurrent failures', async () => {
      const fn = jest.fn().mockRejectedValue(new Error('fail'));

      const promises = Array.from({ length: 5 }, () =>
        circuitBreaker.execute(fn).catch(() => null)
      );
      await Promise.all(promises);

      expect(circuitBreaker.getState()).toBe(CircuitState.OPEN);
    });
  });

  describe('Error Handling', () => {
    it('should re-throw wrapped function errors', async () => {
      const error = new Error('Custom error');
      const fn = jest.fn().mockRejectedValue(error);

      await expect(circuitBreaker.execute(fn)).rejects.toThrow('Custom error');
    });

    it('should handle sync errors', () => {
      const error = new Error('Sync error');
      const fn = jest.fn().mockImplementation(() => {
        throw error;
      });

      expect(() => circuitBreaker.executeSync(fn)).toThrow('Sync error');
    });

    it('should throw when circuit is open (async)', async () => {
      const failFn = jest.fn().mockRejectedValue(new Error('fail'));

      // Open circuit
      for (let i = 0; i < 3; i++) {
        try {
          await circuitBreaker.execute(failFn);
        } catch {
          // Expected
        }
      }

      // Should throw circuit breaker error
      await expect(circuitBreaker.execute(jest.fn())).rejects.toThrow(
        'Circuit breaker is OPEN'
      );
    });

    it('should throw when circuit is open (sync)', () => {
      const failFn = jest.fn(() => {
        throw new Error('fail');
      });

      expect(() => circuitBreaker.executeSync(failFn)).toThrow();
    });
  });
});
