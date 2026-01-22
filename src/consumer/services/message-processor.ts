import { CircuitBreaker } from '../../lib/circuit-breaker.js';
import { getMockProvider } from '../../lib/mock-provider.js';
import { getNotificationRepository, NotificationStatus } from '../../lib/notification-repository.js';
import { NotificationMessage } from '../../lib/queue.js';
import { getLogger } from '../../lib/logger.js';

const logger = getLogger('MessageProcessor');

export class MessageProcessor {
  private circuitBreaker: CircuitBreaker;

  constructor() {
    this.circuitBreaker = new CircuitBreaker({
      name: 'external-provider',
    });
  }

  /**
   * Process a notification message
   * Handles circuit breaker, external provider calls, and persistence
   */
  async process(message: NotificationMessage): Promise<void> {
    const { correlationId, userId, type, recipient, message: messageContent } = message;

    logger.debug(
      { correlationId, userId, type },
      'Processing notification message'
    );

    const notificationRepo = getNotificationRepository();
    const provider = getMockProvider();

    try {
      // Check for duplicates (idempotency)
      const existing = await notificationRepo.getByCorrelationId(correlationId);

      if (existing && existing.status === NotificationStatus.SENT) {
        logger.info(
          { correlationId, userId },
          'Duplicate message ignored - notification already sent'
        );
        return;
      }

      // Call external provider through circuit breaker
      try {
        const result = await this.circuitBreaker.execute(async () => {
          return await provider.send(type, recipient, messageContent, correlationId);
        });

        // Success - update status to SENT
        await notificationRepo.updateStatus(correlationId, NotificationStatus.SENT);

        logger.info(
          { correlationId, userId, type, messageId: result.messageId },
          'Notification sent successfully'
        );
      } catch (error) {
        // Check if it's a circuit breaker error or provider error
        const errorMessage = (error as Error).message;
        const isCircuitOpen = errorMessage === 'Circuit breaker is OPEN';

        if (isCircuitOpen) {
          // Circuit is open - mark as CIRCUIT_OPEN
          await notificationRepo.updateStatus(
            correlationId,
            NotificationStatus.CIRCUIT_OPEN,
            'Circuit breaker is open - provider unavailable'
          );

          logger.warn(
            { correlationId, userId, type },
            'Circuit breaker is open - notification marked as CIRCUIT_OPEN'
          );
        } else {
          // Provider failure - mark as FAILED
          await notificationRepo.updateStatus(
            correlationId,
            NotificationStatus.FAILED,
            errorMessage
          );

          logger.error(
            { correlationId, userId, type, error: errorMessage },
            'Provider failed to send notification'
          );
        }

        throw error;
      }
    } catch (error) {
      logger.error(
        { correlationId, userId, type, error: (error as Error).message },
        'Error processing notification message'
      );

      // Ensure status is updated even on unexpected errors
      try {
        const current = await notificationRepo.getByCorrelationId(correlationId);
        if (current && current.status === NotificationStatus.QUEUED) {
          await notificationRepo.updateStatus(
            correlationId,
            NotificationStatus.FAILED,
            (error as Error).message
          );
        }
      } catch (updateError) {
        logger.error(
          { correlationId, error: updateError },
          'Failed to update notification status after error'
        );
      }

      throw error;
    }
  }

  /**
   * Get circuit breaker metrics
   */
  getMetrics() {
    return this.circuitBreaker.getMetrics();
  }
}

let processor: MessageProcessor | null = null;

export function initializeMessageProcessor(): MessageProcessor {
  if (!processor) {
    processor = new MessageProcessor();
  }
  return processor;
}

export function getMessageProcessor(): MessageProcessor {
  if (!processor) {
    throw new Error('MessageProcessor not initialized');
  }
  return processor;
}

export default MessageProcessor;
