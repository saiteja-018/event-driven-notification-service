import { getQueue, NotificationMessage } from '../../lib/queue.js';
import { getLogger } from '../../lib/logger.js';
import { AppError } from '../middleware/error-handler.js';

const logger = getLogger('NotificationPublisher');

export interface PublishNotificationRequest {
  userId: string;
  type: string;
  message: string;
  recipient: string;
}

export interface PublishNotificationResponse {
  correlationId: string;
  success: boolean;
  message: string;
}

export class NotificationPublisher {
  /**
   * Validate notification request payload
   */
  validateRequest(req: PublishNotificationRequest): void {
    if (!req.userId || typeof req.userId !== 'string') {
      throw new AppError(400, 'userId is required and must be a string', 'INVALID_REQUEST');
    }

    if (!req.type || typeof req.type !== 'string') {
      throw new AppError(400, 'type is required and must be a string', 'INVALID_REQUEST');
    }

    if (!req.message || typeof req.message !== 'string') {
      throw new AppError(400, 'message is required and must be a string', 'INVALID_REQUEST');
    }

    if (!req.recipient || typeof req.recipient !== 'string') {
      throw new AppError(400, 'recipient is required and must be a string', 'INVALID_REQUEST');
    }

    // Validate type is one of the supported types
    const validTypes = ['email', 'sms', 'push', 'webhook'];
    if (!validTypes.includes(req.type.toLowerCase())) {
      throw new AppError(
        400,
        `type must be one of: ${validTypes.join(', ')}`,
        'INVALID_REQUEST'
      );
    }
  }

  /**
   * Publish a notification message to the queue
   */
  async publish(
    req: PublishNotificationRequest,
    correlationId: string
  ): Promise<PublishNotificationResponse> {
    // Validate request
    this.validateRequest(req);

    const queue = getQueue();

    // Create message
    const message: NotificationMessage = {
      correlationId,
      userId: req.userId,
      type: req.type.toLowerCase(),
      message: req.message,
      recipient: req.recipient,
      timestamp: new Date().toISOString(),
    };

    try {
      // Publish to queue
      const published = await queue.publishNotification(message);

      if (!published) {
        logger.warn(
          { correlationId, userId: req.userId },
          'Failed to publish message (queue buffer full)'
        );
        throw new AppError(503, 'Queue temporarily unavailable', 'QUEUE_ERROR');
      }

      logger.info(
        { correlationId, userId: req.userId, type: req.type },
        'Notification published to queue'
      );

      return {
        correlationId,
        success: true,
        message: 'Notification queued successfully',
      };
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }

      logger.error(
        { error, correlationId, userId: req.userId },
        'Error publishing notification'
      );

      throw new AppError(500, 'Failed to queue notification', 'QUEUE_ERROR');
    }
  }
}

let publisher: NotificationPublisher | null = null;

export function initializePublisher(): NotificationPublisher {
  if (!publisher) {
    publisher = new NotificationPublisher();
  }
  return publisher;
}

export function getPublisher(): NotificationPublisher {
  if (!publisher) {
    throw new Error('NotificationPublisher not initialized');
  }
  return publisher;
}

export default NotificationPublisher;
