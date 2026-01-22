import { Router, Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getPublisher } from '../services/notification-publisher.js';
import { RateLimiter } from '../../lib/rate-limiter.js';
import { getLogger } from '../../lib/logger.js';
import {
  AppError,
} from '../middleware/error-handler.js';
import {
  getNotificationRepository,
  NotificationStatus,
} from '../../lib/notification-repository.js';

const logger = getLogger('NotificationsRoute');
const router = Router();

// Initialize rate limiter and notification repository on route initialization
let rateLimiter: RateLimiter | null = null;

async function initializeRateLimiter(): Promise<void> {
  if (!rateLimiter) {
    rateLimiter = new RateLimiter();
    await rateLimiter.connect();
  }
}

/**
 * POST /api/notifications/send
 * Send a notification
 */
router.post(
  '/send',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const correlationId = (res.locals as any).correlationId || uuidv4();
    (res.locals as any).correlationId = correlationId;

    try {
      // Ensure rate limiter is initialized
      if (!rateLimiter) {
        await initializeRateLimiter();
      }

      const { userId, type, message, recipient } = req.body;

      logger.info(
        { correlationId, userId, type },
        'Notification send request received'
      );

      // Create initial notification record
      const notificationRepo = getNotificationRepository();
      await notificationRepo.create(
        correlationId,
        userId,
        type,
        message,
        recipient,
        NotificationStatus.QUEUED
      );

      // Check rate limit
      const allowed = await rateLimiter!.allow(userId, type);

      if (!allowed) {
        // Update status to RATE_LIMITED
        await notificationRepo.updateStatus(
          correlationId,
          NotificationStatus.RATE_LIMITED,
          'Request rate limit exceeded'
        );

        logger.warn(
          { correlationId, userId, type },
          'Request rate limited'
        );

        res.status(429).json({
          success: false,
          error: {
            code: 'RATE_LIMITED',
            message: 'Too many requests. Rate limit exceeded.',
            correlationId,
            timestamp: new Date().toISOString(),
          },
        });
        return;
      }

      // Publish to queue
      const publisher = getPublisher();
      const result = await publisher.publish(
        { userId, type, message, recipient },
        correlationId
      );

      logger.info(
        { correlationId, userId, type },
        'Notification successfully queued'
      );

      res.status(202).json({
        success: true,
        data: {
          correlationId: result.correlationId,
          status: 'ACCEPTED',
          message: result.message,
        },
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
      } else {
        logger.error(
          { error, correlationId },
          'Unexpected error in notifications send'
        );
        next(new AppError(500, 'Internal server error', 'INTERNAL_ERROR'));
      }
    }
  }
);

/**
 * GET /api/notifications/status/:correlationId
 * Get notification status
 */
router.get(
  '/status/:correlationId',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const { correlationId } = req.params;
    const requestCorrelationId = (res.locals as any).correlationId || uuidv4();

    try {
      logger.debug(
        { requestCorrelationId, correlationId },
        'Status check requested'
      );

      const notificationRepo = getNotificationRepository();
      const notification = await notificationRepo.getByCorrelationId(correlationId);

      if (!notification) {
        res.status(404).json({
          success: false,
          error: {
            code: 'NOT_FOUND',
            message: 'Notification not found',
            correlationId: requestCorrelationId,
            timestamp: new Date().toISOString(),
          },
        });
        return;
      }

      res.status(200).json({
        success: true,
        data: notification,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error(
        { error, correlationId },
        'Error fetching notification status'
      );
      next(new AppError(500, 'Failed to fetch notification status', 'DB_ERROR'));
    }
  }
);

export default router;
