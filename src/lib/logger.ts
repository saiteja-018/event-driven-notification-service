import { pino } from 'pino';
import { pinoHttp } from 'pino-http';
import config from '../config/config.js';

const baseLogger = pino({
  level: config.logging.level,
  transport:
    config.nodeEnv === 'development'
      ? {
          target: 'pino-pretty',
          options: {
            colorize: true,
            singleLine: false,
            translateTime: 'SYS:standard',
            ignore: 'pid,hostname',
          },
        }
      : undefined,
});

export const httpLogger = pinoHttp({
  logger: baseLogger,
  customLogLevel: (_req, res) => (res.statusCode >= 400 ? 'error' : 'info'),
});

export const getLogger = (module: string) => {
  return baseLogger.child({ module });
};

export default baseLogger;
