import { AppError } from '../errors/AppError.js';

/**
 * Terminal handler for requests that matched no route.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export const notFoundHandler = (req, res, next) => {
  next(new AppError(404, 'NOT_FOUND', 'Route not found'));
};

/**
 * Central error middleware: every failure leaves here as a stable envelope.
 *
 * @param {Error & { isAppError?: boolean, status?: number, code?: string, details?: unknown }} err
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export const errorHandler = (err, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  if (err.isAppError) {
    const body = { success: false, code: err.code, message: err.message };
    if (err.details !== undefined) body.details = err.details;
    res.status(err.status).json(body);
    return;
  }

  if (err.type === 'entity.parse.failed') {
    res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Malformed JSON body' });
    return;
  }

  if (err.name === 'CastError' || err.name === 'ValidationError') {
    res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Invalid input' });
    return;
  }

  console.error('Unhandled error:', err);
  res.status(500).json({ success: false, code: 'INTERNAL', message: 'Internal server error' });
};
