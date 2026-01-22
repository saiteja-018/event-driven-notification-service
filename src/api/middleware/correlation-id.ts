import { Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getLogger } from '../../lib/logger.js';

const logger = getLogger('CorrelationMiddleware');

export const correlationIdMiddleware = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  // Get or create correlation ID
  let correlationId = req.headers['x-correlation-id'] as string;

  if (!correlationId) {
    correlationId = uuidv4();
  }

  // Store in response locals for easy access
  (res.locals as any).correlationId = correlationId;

  // Add to response headers
  res.setHeader('x-correlation-id', correlationId);

  // Log request start
  logger.debug(
    {
      correlationId,
      method: req.method,
      path: req.path,
      ip: req.ip,
    },
    'Request started'
  );

  // Capture response finish
  const originalSend = res.send;
  res.send = function (data: any) {
    logger.debug(
      {
        correlationId,
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
      },
      'Request completed'
    );

    return originalSend.call(this, data);
  };

  next();
};

export default correlationIdMiddleware;
