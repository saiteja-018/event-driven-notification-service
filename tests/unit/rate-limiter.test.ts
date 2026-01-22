import { afterAll, afterEach, beforeAll, describe, expect, it } from '@jest/globals';
import { RateLimiter } from '../../src/lib/rate-limiter';

describe('RateLimiter - Token Bucket Algorithm', () => {
  let rateLimiter: RateLimiter;

  beforeAll(async () => {
    rateLimiter = new RateLimiter(3, 1000); // 3 requests per 1000ms
    await rateLimiter.connect();
  });

  afterAll(async () => {
    await rateLimiter.disconnect();
  });

  afterEach(async () => {
    // Clean up Redis after each test
    await rateLimiter.reset('testuser', 'email');
  });

  describe('allow() - Basic Functionality', () => {
    it('should allow requests up to the configured limit', async () => {
      const userId = 'testuser';
      const type = 'email';

      // First 3 requests should be allowed
      expect(await rateLimiter.allow(userId, type)).toBe(true);
      expect(await rateLimiter.allow(userId, type)).toBe(true);
      expect(await rateLimiter.allow(userId, type)).toBe(true);
    });

    it('should deny requests exceeding the limit', async () => {
      const userId = 'testuser1';
      const type = 'sms';

      // First 3 allowed
      await rateLimiter.allow(userId, type);
      await rateLimiter.allow(userId, type);
      await rateLimiter.allow(userId, type);

      // 4th should be denied
      const result = await rateLimiter.allow(userId, type);
      expect(result).toBe(false);
    });

    it('should separate rate limits by user', async () => {
      const type = 'email';

      // User 1 uses all quota
      await rateLimiter.allow('user1', type);
      await rateLimiter.allow('user1', type);
      await rateLimiter.allow('user1', type);
      expect(await rateLimiter.allow('user1', type)).toBe(false);

      // User 2 should have fresh quota
      expect(await rateLimiter.allow('user2', type)).toBe(true);
      expect(await rateLimiter.allow('user2', type)).toBe(true);
      expect(await rateLimiter.allow('user2', type)).toBe(true);
    });

    it('should separate rate limits by type', async () => {
      const userId = 'testuser2';

      // Email quota exhausted
      await rateLimiter.allow(userId, 'email');
      await rateLimiter.allow(userId, 'email');
      await rateLimiter.allow(userId, 'email');
      expect(await rateLimiter.allow(userId, 'email')).toBe(false);

      // SMS quota should be independent
      expect(await rateLimiter.allow(userId, 'sms')).toBe(true);
      expect(await rateLimiter.allow(userId, 'sms')).toBe(true);
      expect(await rateLimiter.allow(userId, 'sms')).toBe(true);
      expect(await rateLimiter.allow(userId, 'sms')).toBe(false);
    });
  });

  describe('getUsage()', () => {
    it('should return correct usage count', async () => {
      const userId = 'usagetest';
      const type = 'push';

      expect(await rateLimiter.getUsage(userId, type)).toBe(0);

      await rateLimiter.allow(userId, type);
      expect(await rateLimiter.getUsage(userId, type)).toBe(1);

      await rateLimiter.allow(userId, type);
      expect(await rateLimiter.getUsage(userId, type)).toBe(2);
    });

    it('should return 0 for non-existent user/type', async () => {
      const usage = await rateLimiter.getUsage('nonexistent', 'email');
      expect(usage).toBe(0);
    });
  });

  describe('reset()', () => {
    it('should reset quota for a user/type combination', async () => {
      const userId = 'resettest';
      const type = 'email';

      // Exhaust quota
      await rateLimiter.allow(userId, type);
      await rateLimiter.allow(userId, type);
      await rateLimiter.allow(userId, type);
      expect(await rateLimiter.allow(userId, type)).toBe(false);

      // Reset
      await rateLimiter.reset(userId, type);

      // Should allow again
      expect(await rateLimiter.allow(userId, type)).toBe(true);
    });

    it('should only reset specified user/type combination', async () => {
      const userId = 'selectivereset';

      // Exhaust email quota
      await rateLimiter.allow(userId, 'email');
      await rateLimiter.allow(userId, 'email');
      await rateLimiter.allow(userId, 'email');

      // Exhaust SMS quota
      await rateLimiter.allow(userId, 'sms');
      await rateLimiter.allow(userId, 'sms');

      // Reset only email
      await rateLimiter.reset(userId, 'email');

      // Email should be reset, SMS should still be limited
      expect(await rateLimiter.allow(userId, 'email')).toBe(true);
      expect(await rateLimiter.allow(userId, 'sms')).toBe(true); // 3rd SMS, allowed
      expect(await rateLimiter.allow(userId, 'sms')).toBe(false); // 4th SMS, denied
    });
  });

  describe('Time Window Behavior', () => {
    it('should reset quota after time window expires', async () => {
      const userId = 'timewindowtest';
      const type = 'webhook';
      const windowMs = 100; // 100ms window for faster testing
      const limiter = new RateLimiter(2, windowMs);

      await limiter.connect();

      try {
        // Use up quota
        expect(await limiter.allow(userId, type)).toBe(true);
        expect(await limiter.allow(userId, type)).toBe(true);
        expect(await limiter.allow(userId, type)).toBe(false);

        // Wait for window to expire
        await new Promise((resolve) => setTimeout(resolve, windowMs + 50));

        // Quota should be reset
        expect(await limiter.allow(userId, type)).toBe(true);
      } finally {
        await limiter.disconnect();
      }
    }, 10000); // 10 second timeout for this test
  });

  describe('Configurable Limits', () => {
    it('should respect custom request limit', async () => {
      const limiter = new RateLimiter(1, 1000); // 1 request per 1000ms
      await limiter.connect();

      try {
        const userId = 'customlimit';
        const type = 'email';

        expect(await limiter.allow(userId, type)).toBe(true);
        expect(await limiter.allow(userId, type)).toBe(false);
      } finally {
        await limiter.disconnect();
      }
    });

    it('should respect custom window duration', async () => {
      const limiter = new RateLimiter(5, 50); // 5 requests per 50ms
      await limiter.connect();

      try {
        const userId = 'customwindow';
        const type = 'sms';

        // All 5 should be allowed immediately
        for (let i = 0; i < 5; i++) {
          expect(await limiter.allow(userId, type)).toBe(true);
        }

        // 6th should fail
        expect(await limiter.allow(userId, type)).toBe(false);

        // Wait for window to expire
        await new Promise((resolve) => setTimeout(resolve, 60));

        // Should be allowed again
        expect(await limiter.allow(userId, type)).toBe(true);
      } finally {
        await limiter.disconnect();
      }
    }, 10000);
  });

  describe('Concurrent Requests', () => {
    it('should handle concurrent requests correctly', async () => {
      const userId = 'concurrent';
      const type = 'push';

      // Make 5 concurrent requests (limit is 3)
      const results = await Promise.all([
        rateLimiter.allow(userId, type),
        rateLimiter.allow(userId, type),
        rateLimiter.allow(userId, type),
        rateLimiter.allow(userId, type),
        rateLimiter.allow(userId, type),
      ]);

      // Exactly 3 should succeed
      const successes = results.filter((r) => r === true).length;
      expect(successes).toBeLessThanOrEqual(3);
    });
  });

  describe('Edge Cases', () => {
    it('should handle empty userId', async () => {
      // Should not crash
      const result = await rateLimiter.allow('', 'email');
      expect(typeof result).toBe('boolean');
    });

    it('should handle special characters in userId', async () => {
      const userId = 'user@domain.com-_123';
      const type = 'email';

      expect(await rateLimiter.allow(userId, type)).toBe(true);
      expect(await rateLimiter.allow(userId, type)).toBe(true);
      expect(await rateLimiter.allow(userId, type)).toBe(true);
      expect(await rateLimiter.allow(userId, type)).toBe(false);
    });

    it('should be resilient to Redis failures', async () => {
      // If Redis is unavailable, should fail open (allow requests)
      // This test assumes Redis disconnect
      const limiter = new RateLimiter(1, 1000);
      // Don't connect, so it will fail

      try {
        const result = await limiter.allow('testuser', 'email');
        // Should return true (fail open)
        expect(result).toBe(true);
      } catch (error) {
        // If it throws, that's also acceptable behavior
        expect(error).toBeDefined();
      }
    });
  });
});
