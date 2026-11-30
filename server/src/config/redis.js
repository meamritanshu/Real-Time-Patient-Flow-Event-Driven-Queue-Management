import Redis from 'ioredis';

let redisClient = null;

/**
 * Return the shared Redis client, creating a real one on first use.
 *
 * @throws {Error} 'Redis not initialised' when called in test mode before
 *   `initRedisWithFallback()` has run.
 */
export const getRedisClient = () => {
  if (redisClient) return redisClient;

  if (process.env.NODE_ENV === 'test') {
    throw new Error('Redis not initialised');
  }

  const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';

  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: 1,
    retryStrategy(times) {
      if (times > 2) {
        return null; // Stop retrying to trigger fallback
      }
      return 200;
    },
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
  if (process.env.NODE_ENV === 'test') {
    const RedisMock = (await import('ioredis-mock')).default;
    redisClient = new RedisMock();
    redisClient.isMock = true;
    return redisClient;
  }

  const client = getRedisClient();
  try {
    await client.ping();
  } catch (err) {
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
