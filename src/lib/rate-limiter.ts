import { createClient, RedisClientType } from 'redis';
import config from '../config/config.js';
import { getLogger } from './logger.js';

const logger = getLogger('RateLimiter');

export class RateLimiter {
  private redisClient: RedisClientType;
  private requestsLimit: number;
  private windowMs: number;

  constructor(
    requestsLimit: number = config.rateLimiter.requests,
    windowMs: number = config.rateLimiter.windowMs
  ) {
    this.requestsLimit = requestsLimit;
    this.windowMs = windowMs;
    this.redisClient = createClient({
      socket: {
        host: config.redis.host,
        port: config.redis.port,
      },
      password: config.redis.password,
    });
  }

  async connect(): Promise<void> {
    try {
      await this.redisClient.connect();
      logger.info('Connected to Redis for rate limiting');
    } catch (error) {
      logger.error({ error }, 'Failed to connect to Redis');
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    try {
      await this.redisClient.quit();
      logger.info('Disconnected from Redis');
    } catch (error) {
      logger.error({ error }, 'Error disconnecting from Redis');
    }
  }

  /**
   * Check if a request is allowed based on token bucket algorithm
   * @param userId - Unique user identifier
   * @param type - Notification type (e.g., 'email', 'sms')
   * @returns true if request is allowed, false if rate limited
   */
  async allow(userId: string, type: string): Promise<boolean> {
    const key = `rate_limit:${userId}:${type}`;

    try {
      // Atomic token bucket using Lua to avoid race conditions under concurrency
      const script = `
        local current = tonumber(redis.call('INCR', KEYS[1]))
        if current == 1 then
          redis.call('PEXPIRE', KEYS[1], ARGV[1])
        end
        if current <= tonumber(ARGV[2]) then
          return 1
        end
        return 0
      `;

      const result = (await this.redisClient.eval(script, {
        keys: [key],
        arguments: [this.windowMs.toString(), this.requestsLimit.toString()],
      })) as number;

      const allowed = result === 1;

      if (!allowed) {
        logger.warn(
          { userId, type, limit: this.requestsLimit, window: this.windowMs },
          'Rate limit exceeded'
        );
      }

      return allowed;
    } catch (error) {
      logger.error({ error, userId, type }, 'Error checking rate limit');
      // Fail open - allow request if Redis fails
      return true;
    }
  }

  /**
   * Get current usage for a user/type combination
   */
  async getUsage(userId: string, type: string): Promise<number> {
    const key = `rate_limit:${userId}:${type}`;

    try {
      const current = await this.redisClient.get(key);
      return current ? parseInt(current, 10) || 0 : 0;
    } catch (error) {
      logger.error({ error, userId, type }, 'Error getting rate limit usage');
      return 0;
    }
  }

  /**
   * Reset rate limit for a user/type combination
   */
  async reset(userId: string, type: string): Promise<void> {
    const key = `rate_limit:${userId}:${type}`;

    try {
      await this.redisClient.del(key);
      logger.info({ userId, type }, 'Rate limit reset');
    } catch (error) {
      logger.error({ error, userId, type }, 'Error resetting rate limit');
    }
  }
}

export default RateLimiter;
