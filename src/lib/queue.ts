import { connect, Channel, Connection, ConsumeMessage } from 'amqplib';
import config from '../config/config.js';
import { getLogger } from './logger.js';

const logger = getLogger('Queue');

export interface NotificationMessage {
  correlationId: string;
  userId: string;
  type: string;
  message: string;
  recipient: string;
  timestamp: string;
}

export const QUEUE_CONFIG = {
  exchange: 'notifications',
  exchangeType: 'topic',
  queues: {
    notifications: 'notifications.queue',
  },
  routingKeys: {
    notifications: 'notification.#',
  },
};

export class QueueManager {
  private connection: Connection | null = null;
  private channel: Channel | null = null;

  async connect(): Promise<void> {
    try {
      const url = `amqp://${config.rabbitmq.user}:${config.rabbitmq.password}@${config.rabbitmq.host}:${config.rabbitmq.port}${config.rabbitmq.vhost}`;
      this.connection = (await connect(url)) as unknown as Connection;
      const channel = await (this.connection as unknown as { createChannel: () => Promise<Channel> }).createChannel();
      this.channel = channel;

      // Setup exchange
      await channel.assertExchange(
        QUEUE_CONFIG.exchange,
        QUEUE_CONFIG.exchangeType,
        { durable: true }
      );

      // Setup queues
      await channel.assertQueue(QUEUE_CONFIG.queues.notifications, {
        durable: true,
      });

      // Bind queue to exchange
      await channel.bindQueue(
        QUEUE_CONFIG.queues.notifications,
        QUEUE_CONFIG.exchange,
        QUEUE_CONFIG.routingKeys.notifications
      );

      // Set prefetch for fair distribution
      await channel.prefetch(1);

      logger.info('Connected to RabbitMQ and configured exchanges/queues');
    } catch (error) {
      logger.error({ error }, 'Failed to connect to RabbitMQ');
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    try {
      if (this.channel) {
        await this.channel.close();
      }
      if (this.connection) {
        await (this.connection as unknown as { close: () => Promise<void> }).close();
      }
      logger.info('Disconnected from RabbitMQ');
    } catch (error) {
      logger.error({ error }, 'Error disconnecting from RabbitMQ');
    }
  }

  async publishNotification(message: NotificationMessage): Promise<boolean> {
    if (!this.channel) {
      throw new Error('Channel not initialized');
    }

    try {
      const routingKey = `notification.${message.type}`;
      const channel = this.channel;
      const success = channel.publish(
        QUEUE_CONFIG.exchange,
        routingKey,
        Buffer.from(JSON.stringify(message)),
        { persistent: true, contentType: 'application/json' }
      );

      if (success) {
        logger.debug(
          { correlationId: message.correlationId, routingKey },
          'Message published to queue'
        );
      } else {
        logger.warn(
          { correlationId: message.correlationId },
          'Failed to publish message (buffer full)'
        );
      }

      return success;
    } catch (error) {
      logger.error({ error, message }, 'Error publishing message');
      throw error;
    }
  }

  async consume(
    queue: string,
    callback: (message: NotificationMessage, ack: () => void, nack: () => void) => Promise<void>
  ): Promise<void> {
    if (!this.channel) {
      throw new Error('Channel not initialized');
    }

    try {
      const safeAck = (msg: ConsumeMessage): void => {
        try {
          this.channel?.ack(msg);
        } catch (error) {
          logger.warn({ error }, 'Ack skipped because channel is closed');
        }
      };

      const safeNack = (msg: ConsumeMessage): void => {
        try {
          this.channel?.nack(msg, false, true);
        } catch (error) {
          logger.warn({ error }, 'Nack skipped because channel is closed');
        }
      };

      const channel = this.channel;
      await channel.consume(queue, async (msg: ConsumeMessage | null) => {
        if (!msg) {
          return;
        }

        try {
          const content = JSON.parse(msg.content.toString()) as NotificationMessage;

          await callback(
            content,
            () => safeAck(msg),
            () => safeNack(msg) // Requeue on error
          );
        } catch (error) {
          logger.error({ error, msg: msg.content.toString() }, 'Error processing message');
          safeNack(msg);
        }
      });

      logger.info({ queue }, 'Started consuming messages');
    } catch (error) {
      logger.error({ error, queue }, 'Error setting up consumer');
      throw error;
    }
  }

  getHealth(): { connected: boolean } {
    return { connected: this.connection !== null };
  }
}

let queueManager: QueueManager | null = null;

export function initializeQueue(): QueueManager {
  // Always create a new instance for each initialization (fresh connection for tests)
  queueManager = new QueueManager();
  return queueManager;
}

export function getQueue(): QueueManager {
  if (!queueManager) {
    throw new Error('QueueManager not initialized. Call initializeQueue() first.');
  }
  return queueManager;
}

export default QueueManager;
