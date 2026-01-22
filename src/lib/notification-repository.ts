import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../lib/database.js';
import { getLogger } from '../lib/logger.js';

const logger = getLogger('NotificationRepository');

export enum NotificationStatus {
  QUEUED = 'QUEUED',
  SENT = 'SENT',
  FAILED = 'FAILED',
  RATE_LIMITED = 'RATE_LIMITED',
  CIRCUIT_OPEN = 'CIRCUIT_OPEN',
}

export interface Notification {
  id: string;
  correlationId: string;
  userId: string;
  type: string;
  message: string;
  recipient: string;
  status: NotificationStatus;
  sentAt?: Date;
  errorDetails?: string;
  createdAt: Date;
  updatedAt: Date;
}

export class NotificationRepository {
  /**
   * Create a new notification record
   */
  async create(
    correlationId: string,
    userId: string,
    type: string,
    message: string,
    recipient: string,
    status: NotificationStatus = NotificationStatus.QUEUED
  ): Promise<Notification> {
    const db = getDatabase();
    const id = uuidv4();
    const now = new Date();

    const sql = `
      INSERT INTO notifications (id, correlation_id, user_id, type, message, recipient, status, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING id, correlation_id, user_id, type, message, recipient, status, sent_at, error_details, created_at, updated_at;
    `;

    try {
      const result = await db.queryOne<Notification>(sql, [
        id,
        correlationId,
        userId,
        type,
        message,
        recipient,
        status,
        now,
        now,
      ]);

      if (!result) {
        throw new Error('Failed to create notification');
      }

      logger.debug(
        { id, correlationId, userId, type },
        'Notification record created'
      );
      return result;
    } catch (error) {
      logger.error(
        { error, correlationId, userId },
        'Error creating notification record'
      );
      throw error;
    }
  }

  /**
   * Check if a notification with the given correlationId already exists
   */
  async existsByCorrelationId(correlationId: string): Promise<boolean> {
    const db = getDatabase();
    const sql = 'SELECT id FROM notifications WHERE correlation_id = $1 LIMIT 1;';

    try {
      const result = await db.queryOne<{ id: string }>(sql, [correlationId]);
      return result !== null;
    } catch (error) {
      logger.error({ error, correlationId }, 'Error checking notification existence');
      throw error;
    }
  }

  /**
   * Get notification by correlation ID
   */
  async getByCorrelationId(correlationId: string): Promise<Notification | null> {
    const db = getDatabase();
    const sql = 'SELECT * FROM notifications WHERE correlation_id = $1;';

    try {
      const result = await db.queryOne<Notification>(sql, [correlationId]);
      return result || null;
    } catch (error) {
      logger.error({ error, correlationId }, 'Error fetching notification');
      throw error;
    }
  }

  /**
   * Update notification status
   */
  async updateStatus(
    correlationId: string,
    status: NotificationStatus,
    errorDetails?: string
  ): Promise<Notification | null> {
    const db = getDatabase();
    const now = new Date();

    const sql = `
      UPDATE notifications 
      SET status = $1, error_details = $2, sent_at = CURRENT_TIMESTAMP, updated_at = $3
      WHERE correlation_id = $4
      RETURNING id, correlation_id, user_id, type, message, recipient, status, sent_at, error_details, created_at, updated_at;
    `;

    try {
      const result = await db.queryOne<Notification>(sql, [
        status,
        errorDetails || null,
        now,
        correlationId,
      ]);

      if (result) {
        logger.debug(
          { correlationId, status, hasError: !!errorDetails },
          'Notification status updated'
        );
      }

      return result || null;
    } catch (error) {
      logger.error(
        { error, correlationId, status },
        'Error updating notification status'
      );
      throw error;
    }
  }

  /**
   * Get notifications by user and type
   */
  async getByUserAndType(
    userId: string,
    type: string,
    limit: number = 100
  ): Promise<Notification[]> {
    const db = getDatabase();
    const sql = `
      SELECT * FROM notifications 
      WHERE user_id = $1 AND type = $2
      ORDER BY created_at DESC
      LIMIT $3;
    `;

    try {
      return await db.query<Notification>(sql, [userId, type, limit]);
    } catch (error) {
      logger.error({ error, userId, type }, 'Error fetching notifications');
      throw error;
    }
  }

  /**
   * Get notifications by status
   */
  async getByStatus(status: NotificationStatus, limit: number = 100): Promise<Notification[]> {
    const db = getDatabase();
    const sql = `
      SELECT * FROM notifications 
      WHERE status = $1
      ORDER BY created_at ASC
      LIMIT $2;
    `;

    try {
      return await db.query<Notification>(sql, [status, limit]);
    } catch (error) {
      logger.error({ error, status }, 'Error fetching notifications by status');
      throw error;
    }
  }

  /**
   * Get notification statistics
   */
  async getStatistics(): Promise<{
    total: number;
    byStatus: Record<string, number>;
  }> {
    const db = getDatabase();
    const sql = `
      SELECT 
        COUNT(*) as total,
        status,
        COUNT(*) as count
      FROM notifications
      GROUP BY status;
    `;

    try {
      const results = await db.query<{ status: string; count: string; total: string }>(sql);

      const byStatus: Record<string, number> = {};
      let total = 0;

      results.forEach((row) => {
        byStatus[row.status] = parseInt(row.count, 10);
        total = parseInt(row.total, 10);
      });

      return { total, byStatus };
    } catch (error) {
      logger.error({ error }, 'Error fetching notification statistics');
      throw error;
    }
  }
}

let repository: NotificationRepository | null = null;

export function initializeNotificationRepository(): NotificationRepository {
  if (!repository) {
    repository = new NotificationRepository();
  }
  return repository;
}

export function getNotificationRepository(): NotificationRepository {
  if (!repository) {
    throw new Error('NotificationRepository not initialized');
  }
  return repository;
}

export default NotificationRepository;
