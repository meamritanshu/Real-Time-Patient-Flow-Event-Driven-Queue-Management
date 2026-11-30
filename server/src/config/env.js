import 'dotenv/config';
import { z } from 'zod';

const NODE_ENVS = ['development', 'test', 'production'];

const booleanFlag = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((value) => (typeof value === 'boolean' ? value : value === 'true'));

const schema = z.object({
  NODE_ENV: z.enum(NODE_ENVS, { errorMap: () => ({ message: `must be one of ${NODE_ENVS.join(', ')}` }) }),
  PORT: z.coerce.number().int().positive(),
  MONGODB_URI: z.string().min(1),
  REDIS_URL: z.string().min(1),
  CLIENT_URL: z.string().min(1),
  ALLOW_INMEMORY_FALLBACK: booleanFlag,
  CLINIC_TIMEZONE: z.string().min(1),
  DEFAULT_CLINIC_ID: z.string().min(1),
  QUEUE_LOCK_TTL_MS: z.coerce.number().int().positive(),
  QUEUE_LOCK_WAIT_MS: z.coerce.number().int().nonnegative(),
});

/**
 * Parse an environment source into a validated, frozen configuration.
 *
 * @param {Record<string, string | undefined>} source environment values to read
 * @returns {Readonly<{ NODE_ENV: string, PORT: number, MONGODB_URI: string, REDIS_URL: string, CLIENT_ORIGINS: string[], ALLOW_INMEMORY_FALLBACK: boolean }>}
 * @throws {Error} 'Invalid environment: ...' when a value is unusable
 */
export const loadEnv = (source = process.env) => {
  const nodeEnv = source.NODE_ENV ?? 'development';
  const parsed = schema.safeParse({
    NODE_ENV: source.NODE_ENV ?? nodeEnv,
    PORT: source.PORT ?? 5001,
    MONGODB_URI: source.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/mediq',
    REDIS_URL: source.REDIS_URL ?? 'redis://127.0.0.1:6379',
    CLIENT_URL: source.CLIENT_URL ?? 'http://localhost:5173',
    CLINIC_TIMEZONE: source.CLINIC_TIMEZONE ?? 'Asia/Kolkata',
    DEFAULT_CLINIC_ID: source.DEFAULT_CLINIC_ID ?? 'apollo_main_01',
    QUEUE_LOCK_TTL_MS: source.QUEUE_LOCK_TTL_MS ?? 5000,
    QUEUE_LOCK_WAIT_MS: source.QUEUE_LOCK_WAIT_MS ?? 3000,
    ALLOW_INMEMORY_FALLBACK: source.ALLOW_INMEMORY_FALLBACK ?? (nodeEnv === 'development'),
  });

  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'environment'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment: ${problems}`);
  }

  const value = parsed.data;

  if (value.NODE_ENV === 'production' && value.ALLOW_INMEMORY_FALLBACK) {
    throw new Error('Invalid environment: ALLOW_INMEMORY_FALLBACK must be false in production');
  }

  return Object.freeze({
    NODE_ENV: value.NODE_ENV,
    PORT: value.PORT,
    MONGODB_URI: value.MONGODB_URI,
    REDIS_URL: value.REDIS_URL,
    CLIENT_ORIGINS: Object.freeze(value.CLIENT_URL.split(',').map((origin) => origin.trim()).filter(Boolean)),
    ALLOW_INMEMORY_FALLBACK: value.ALLOW_INMEMORY_FALLBACK,
    CLINIC_TIMEZONE: value.CLINIC_TIMEZONE,
    DEFAULT_CLINIC_ID: value.DEFAULT_CLINIC_ID,
    QUEUE_LOCK_TTL_MS: value.QUEUE_LOCK_TTL_MS,
    QUEUE_LOCK_WAIT_MS: value.QUEUE_LOCK_WAIT_MS,
  });
};

export const env = loadEnv();
