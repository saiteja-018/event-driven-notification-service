import { Request, Response, NextFunction } from 'express';
import { getLogger } from '../../lib/logger.js';

const logger = getLogger('ErrorHandler');

export interface ApiError extends Error {
  status?: number;
  code?: string;
  correlationId?: string;
}

export class AppError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: string = 'INTERNAL_ERROR'
  ) {
    super(message);
    Error.captureStackTrace(this, this.constructor);
  }
}

export const errorHandler = (
  err: Error | ApiError,
  _req: Request,
  res: Response,
  _next: NextFunction
): void => {
  const correlationId = (res.locals as any).correlationId || 'unknown';

  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Internal server error';

  if (err instanceof AppError) {
    status = err.status;
    code = err.code;
    message = err.message;
  } else if ((err as any).status) {
    status = (err as any).status;
  }

  logger.error(
    {
      correlationId,
      status,
      code,
      message,
      stack: err.stack,
    },
    'Error occurred'
  );

  res.status(status).json({
    success: false,
    error: {
      code,
      message,
      correlationId,
      timestamp: new Date().toISOString(),
    },
  });
};

export const notFoundHandler = (_req: Request, res: Response): void => {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: 'Endpoint not found',
      correlationId: (res.locals as any).correlationId || 'unknown',
      timestamp: new Date().toISOString(),
    },
  });
};
