import { AppError } from '../errors/AppError.js';

/**
 * Validate request parts against Zod schemas and replace them with the parsed
 * output, so unknown keys are stripped and values are plain primitives.
 *
 * @param {{ body?: import('zod').ZodTypeAny, params?: import('zod').ZodTypeAny, query?: import('zod').ZodTypeAny }} schemas
 * @returns {(req: import('express').Request, res: import('express').Response, next: import('express').NextFunction) => void}
 */
export const validate = ({ body, params, query } = {}) => (req, res, next) => {
  const parts = { body, params, query };

  for (const part of ['body', 'params', 'query']) {
    const schema = parts[part];
    if (!schema) continue;

    const result = schema.safeParse(req[part]);
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      next(new AppError(400, 'VALIDATION_ERROR', 'Invalid request', details));
      return;
    }

    req[part] = result.data;
  }

  next();
};
