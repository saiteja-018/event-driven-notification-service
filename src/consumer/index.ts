import { initializeDatabase } from '../lib/database.js';
import { initializeQueue, QUEUE_CONFIG, NotificationMessage } from '../lib/queue.js';
import { initializeMockProvider } from '../lib/mock-provider.js';
import { initializeNotificationRepository } from '../lib/notification-repository.js';
import {
  initializeMessageProcessor,
  getMessageProcessor,
} from './services/message-processor.js';
import config from '../config/config.js';
import { getLogger } from '../lib/logger.js';

const logger = getLogger('Consumer');

class ConsumerService {
  private isShuttingDown: boolean = false;
  private activeMessages: number = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private db: any | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private queue: any | null = null;

  async start(): Promise<void> {
    try {
      // Initialize database
      logger.info('Initializing database...');
      const db = initializeDatabase();
      await db.connect();
      this.db = db;

      // Initialize queue
      logger.info('Initializing RabbitMQ...');
      const queue = initializeQueue();
      await queue.connect();
      this.queue = queue;

      // Initialize services
      logger.info('Initializing services...');
      initializeMockProvider(config.mockProvider.failureRate);
      initializeNotificationRepository();
      initializeMessageProcessor();

      // Setup graceful shutdown
      this.setupGracefulShutdown(db, queue);

      // Start consuming messages
      logger.info('Starting message consumer...');
      await this.startConsumer(queue);

      logger.info('Consumer service started successfully');
    } catch (error) {
      logger.error({ error }, 'Failed to start consumer service');
      if (process.env.NODE_ENV === 'test') {
        throw error;
      }
      process.exit(1);
    }
  }

  private async startConsumer(queue: any): Promise<void> {
    const processor = getMessageProcessor();

    try {
      await queue.consume(
        QUEUE_CONFIG.queues.notifications,
        async (message: NotificationMessage, ack: () => void, _nack: () => void) => {
          this.activeMessages++;

          try {
            logger.debug(
              { correlationId: message.correlationId, userId: message.userId },
              'Processing message'
            );

            // Process the message
            await processor.process(message);

            // Acknowledge successful processing
            ack();
            logger.debug(
              { correlationId: message.correlationId },
              'Message acknowledged'
            );
          } catch (error) {
            logger.error(
              {
                correlationId: message.correlationId,
                error: (error as Error).message,
              },
              'Error processing message, marking failed'
            );

            // Acknowledge failures to avoid infinite requeue loops
            ack();
          } finally {
            this.activeMessages--;
          }
        }
      );
    } catch (error) {
      logger.error({ error }, 'Error starting consumer');
      throw error;
    }
  }

  async stop(): Promise<void> {
    if (this.isShuttingDown) {
      return;
    }

    this.isShuttingDown = true;

    // Allow in-flight messages to drain briefly
    const drainTimeoutMs = 5000;
    const start = Date.now();
    while (this.activeMessages > 0 && Date.now() - start < drainTimeoutMs) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    if (this.queue) {
      await this.queue.disconnect();
      this.queue = null;
    }

    if (this.db) {
      await this.db.disconnect();
      this.db = null;
    }

    this.isShuttingDown = false;
  }

  private setupGracefulShutdown(db: any, queue: any): void {
    const shutdown = async (signal: string) => {
      if (this.isShuttingDown) {
        logger.warn('Shutdown already in progress');
        return;
      }

      this.isShuttingDown = true;
      logger.info({ signal }, 'Graceful shutdown initiated');

      try {
        // Wait for active messages to complete with timeout
        const timeout = 30000; // 30 second timeout
        const startTime = Date.now();

        while (this.activeMessages > 0 && Date.now() - startTime < timeout) {
          logger.info(
            { activeMessages: this.activeMessages },
            'Waiting for active messages to complete'
          );
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }

        if (this.activeMessages > 0) {
          logger.warn(
            { activeMessages: this.activeMessages },
            'Timeout waiting for active messages, forcing shutdown'
          );
        }

        // Close connections
        logger.info('Closing queue connection');
        await queue.disconnect();

        logger.info('Closing database connection');
        await db.disconnect();

        logger.info('Graceful shutdown completed');
        process.exit(0);
      } catch (error) {
        logger.error({ error }, 'Error during graceful shutdown');
        process.exit(1);
      }
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  }
}

export async function startConsumerService(): Promise<ConsumerService> {
  const consumerService = new ConsumerService();
  await consumerService.start();
  return consumerService;
}

// Start service unless running in test environment
if (process.env.NODE_ENV !== 'test') {
  startConsumerService().catch((error) => {
    logger.error({ error }, 'Failed to start consumer service');
    process.exit(1);
  });
}

export default ConsumerService;
