import express, { Express, Request, Response, NextFunction } from 'express';
import { Server } from 'http';
import { initializeDatabase, getDatabase } from '../lib/database.js';
import { initializeQueue, getQueue } from '../lib/queue.js';
import { initializePublisher } from './services/notification-publisher.js';
import { initializeNotificationRepository } from '../lib/notification-repository.js';
import config from '../config/config.js';
import { getLogger, httpLogger } from '../lib/logger.js';
import correlationIdMiddleware from './middleware/correlation-id.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import notificationsRouter from './routes/notifications.js';

const logger = getLogger('API');

class APIService {
  private app: Express;
  private isShuttingDown: boolean = false;
  private server: Server | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private db: any | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private queue: any | null = null;

  constructor() {
    this.app = express();
    this.setupMiddleware();
    this.setupRoutes();
    this.setupErrorHandling();
  }

  private setupMiddleware(): void {
    // HTTP logging
    this.app.use(httpLogger);

    // Body parsing
    this.app.use(express.json({ limit: '10mb' }));
    this.app.use(express.urlencoded({ limit: '10mb', extended: true }));

    // Correlation ID
    this.app.use(correlationIdMiddleware);

    // CORS
    this.app.use((req: Request, res: Response, next: NextFunction) => {
      res.header('Access-Control-Allow-Origin', '*');
      res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.header('Access-Control-Allow-Headers', 'Content-Type, X-Correlation-ID, Authorization');

      if (req.method === 'OPTIONS') {
        res.sendStatus(200);
      } else {
        next();
      }
    });
  }

  private setupRoutes(): void {
    // Health check
    this.app.get('/health', async (_req: Request, res: Response) => {
      try {
        const db = getDatabase();
        const queue = getQueue();

        const health = {
          status: 'healthy',
          timestamp: new Date().toISOString(),
          uptime: process.uptime(),
          database: db.getHealth(),
          queue: queue.getHealth(),
        };

        const isHealthy = health.database.connected && health.queue.connected;

        res.status(isHealthy ? 200 : 503).json(health);
      } catch (error) {
        logger.error({ error }, 'Health check failed');
        res.status(503).json({
          status: 'unhealthy',
          timestamp: new Date().toISOString(),
          error: 'Health check failed',
        });
      }
    });

    // API routes
    this.app.use('/api/notifications', notificationsRouter);

    // Catch-all 404
    this.app.use(notFoundHandler);
  }

  private setupErrorHandling(): void {
    this.app.use(errorHandler);
  }

  /**
   * Expose express app (useful for testing)
   */
  getApp(): Express {
    return this.app;
  }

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
      initializePublisher();
      initializeNotificationRepository();

      // Start server
      const port = config.api.port;
      const host = config.api.host;

      this.server = this.app.listen(port, host, () => {
        logger.info({ host, port }, 'API service started');
      });

      // Setup graceful shutdown
      this.setupGracefulShutdown(db, queue);
    } catch (error) {
      logger.error({ error }, 'Failed to start API service');
      if (process.env.NODE_ENV === 'test') {
        throw error;
      }
      process.exit(1);
    }
  }

  async stop(): Promise<void> {
    // Graceful shutdown helper for tests
    if (this.isShuttingDown) {
      return;
    }

    this.isShuttingDown = true;

    if (this.server) {
      await new Promise<void>((resolve) => {
        this.server?.close(() => resolve());
      });
      this.server = null;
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
        // Stop accepting new requests
        // Wait for in-flight requests to complete (with timeout)
        if (this.server) {
          await new Promise((resolve) => {
            const timeout = setTimeout(() => {
              logger.warn('Shutdown timeout, forcing exit');
              resolve(null);
            }, 10000); // 10 second timeout

            this.server?.close(() => {
              clearTimeout(timeout);
              resolve(null);
            });
          });
        }

        // Close connections
        logger.info('Closing database connection');
        await db.disconnect();

        logger.info('Closing queue connection');
        await queue.disconnect();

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

// Start service unless running in test environment
if (process.env.NODE_ENV !== 'test') {
  const apiService = new APIService();
  apiService.start().catch((error) => {
    logger.error({ error }, 'Failed to start API service');
    process.exit(1);
  });
}

export default APIService;
