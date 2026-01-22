import { Pool, PoolClient } from 'pg';
import config from '../config/config.js';
import { getLogger } from './logger.js';

const logger = getLogger('Database');

export class Database {
  private pool: Pool;
  private isConnected: boolean = false;

  constructor() {
    this.pool = new Pool({
      host: config.database.host,
      port: config.database.port,
      database: config.database.name,
      user: config.database.user,
      password: config.database.password,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 2000,
    });

    this.pool.on('error', (err: Error) => {
      logger.error({ error: err }, 'Unexpected error on idle client');
    });
  }

  async connect(): Promise<void> {
    try {
      const client = await this.pool.connect();
      await client.query('SELECT NOW()');
      client.release();
      this.isConnected = true;
      logger.info('Connected to PostgreSQL database');
    } catch (error) {
      logger.error(
        { error: error instanceof Error ? error.message : error },
        'Failed to connect to PostgreSQL database'
      );
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    try {
      await this.pool.end();
      this.isConnected = false;
      logger.info('Disconnected from PostgreSQL database');
    } catch (error) {
      logger.error({ error }, 'Error disconnecting from database');
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async query<T = Record<string, any>>(sql: string, params?: unknown[]): Promise<T[]> {
    try {
      const result = await this.pool.query(sql, params);
      return result.rows;
    } catch (error) {
      logger.error({ error, sql }, 'Database query error');
      throw error;
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async queryOne<T = Record<string, any>>(sql: string, params?: unknown[]): Promise<T | null> {
    const results = await this.query<T>(sql, params);
    return results.length > 0 ? results[0] : null;
  }

  async transaction<T>(callback: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');
      const result = await callback(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error({ error }, 'Transaction error');
      throw error;
    } finally {
      client.release();
    }
  }

  getHealth(): { connected: boolean } {
    return { connected: this.isConnected };
  }
}

let database: Database | null = null;

export function initializeDatabase(): Database {
  // Always create a new instance for each initialization (fresh pool for tests)
  database = new Database();
  return database;
}

export function getDatabase(): Database {
  if (!database) {
    throw new Error('Database not initialized. Call initializeDatabase() first.');
  }
  return database;
}

export default Database;
