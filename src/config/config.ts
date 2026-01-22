import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '../../.env') });

interface Config {
  database: {
    host: string;
    port: number;
    name: string;
    user: string;
    password: string;
  };
  rabbitmq: {
    host: string;
    port: number;
    user: string;
    password: string;
    vhost: string;
  };
  redis: {
    host: string;
    port: number;
    password?: string;
  };
  api: {
    port: number;
    host: string;
  };
  consumer: {
    workerCount: number;
  };
  rateLimiter: {
    requests: number;
    windowMs: number;
  };
  circuitBreaker: {
    failureThreshold: number;
    resetTimeoutMs: number;
    halfOpenMaxRetries: number;
  };
  mockProvider: {
    failureRate: number;
  };
  logging: {
    level: string;
  };
  nodeEnv: string;
}

const config: Config = {
  database: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    name: process.env.DB_NAME || 'notification_db',
    user: process.env.DB_USER || 'notification_user',
    password: process.env.DB_PASSWORD || 'notification_password',
  },
  rabbitmq: {
    host: process.env.RABBITMQ_HOST || 'localhost',
    port: parseInt(process.env.RABBITMQ_PORT || '5672', 10),
    user: process.env.RABBITMQ_USER || 'guest',
    password: process.env.RABBITMQ_PASSWORD || 'guest',
    vhost: process.env.RABBITMQ_VHOST || '/',
  },
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379', 10),
    password: process.env.REDIS_PASSWORD,
  },
  api: {
    port: parseInt(process.env.API_PORT || '8000', 10),
    host: process.env.API_HOST || '0.0.0.0',
  },
  consumer: {
    workerCount: parseInt(process.env.CONSUMER_WORKER_COUNT || '5', 10),
  },
  rateLimiter: {
    requests: parseInt(process.env.RATE_LIMIT_REQUESTS || '5', 10),
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '60000', 10),
  },
  circuitBreaker: {
    failureThreshold: parseInt(process.env.CIRCUIT_BREAKER_FAILURE_THRESHOLD || '5', 10),
    resetTimeoutMs: parseInt(process.env.CIRCUIT_BREAKER_RESET_TIMEOUT_MS || '60000', 10),
    halfOpenMaxRetries: parseInt(process.env.CIRCUIT_BREAKER_HALF_OPEN_MAX_RETRIES || '3', 10),
  },
  mockProvider: {
    failureRate: parseFloat(process.env.MOCK_PROVIDER_FAILURE_RATE || '0.5'),
  },
  logging: {
    level: process.env.LOG_LEVEL || 'info',
  },
  nodeEnv: process.env.NODE_ENV || 'development',
};

export default config;
