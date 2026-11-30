import Redis from 'ioredis';
import { env } from './env.js';

let redisClient = null;

/**
 * Ping Redis, giving up after the given number of milliseconds.
 *
 * @param {import('ioredis').Redis} client
 * @param {number} timeoutMs
 * @returns {Promise<string>}
 */
const pingWithTimeout = async (client, timeoutMs) => {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Redis ping timed out after ${timeoutMs}ms`)), timeoutMs);
  });
  try {
    return await Promise.race([client.ping(), timeout]);
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Return the shared Redis client, creating a real one on first use.
 *
 * @throws {Error} 'Redis not initialised' when called in test mode before
 *   `initRedisWithFallback()` has run.
 */
export const getRedisClient = () => {
  if (redisClient) return redisClient;

  if (env.NODE_ENV === 'test') {
    throw new Error('Redis not initialised');
  }

  const client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 3,
    retryStrategy: (times) => Math.min(times * 200, 2000),
    lazyConnect: false,
  });

  client.on('connect', () => {
    console.log('✅ Connected to Redis server instance');
  });

  client.on('error', (err) => {
    if (!redisClient || redisClient.isMock) {
      // Handled via fallback
      return;
    }
    console.warn('⚠️ Redis error encountered:', err.message);
  });

  redisClient = client;
  return redisClient;
};

/**
 * Connect to Redis, falling back to an in-memory mock when it is unreachable.
 *
 * @returns {Promise<import('ioredis').Redis>}
 */
export const initRedisWithFallback = async () => {
  if (env.NODE_ENV === 'test') {
    const RedisMock = (await import('ioredis-mock')).default;
    redisClient = new RedisMock();
    redisClient.isMock = true;
    return redisClient;
  }

  const client = getRedisClient();
  try {
    await pingWithTimeout(client, 5000);
  } catch (err) {
    if (!env.ALLOW_INMEMORY_FALLBACK) {
      if (redisClient && typeof redisClient.disconnect === 'function') {
        try { redisClient.disconnect(); } catch (_) {}
      }
      console.error('❌ Redis is unreachable and the in-memory fallback is disabled:', err.message);
      throw err;
    }
    console.warn('⚠️ Redis ping failed. Switching to ioredis-mock...');
    if (redisClient && typeof redisClient.disconnect === 'function') {
      try { redisClient.disconnect(); } catch (_) {}
    }
    const RedisMock = (await import('ioredis-mock')).default;
    redisClient = new RedisMock();
    redisClient.isMock = true;
    console.log('🚀 Initialized ioredis-mock for ultra-fast in-memory caching');
  }
  return redisClient;
};
