import mongoose from 'mongoose';
import { connectDB, closeDB } from '../../src/config/db.js';
import { initRedisWithFallback, getRedisClient } from '../../src/config/redis.js';
import { createApp } from '../../src/app.js';

process.env.NODE_ENV = 'test';


/**
 * Start the MediQ app against in-memory stores on an ephemeral port.
 *
 * @returns {Promise<{ app: import('express').Express, httpServer: import('node:http').Server, io: import('socket.io').Server, baseUrl: string, close: () => Promise<void> }>}
 */
export const startTestApp = async () => {
  process.env.NODE_ENV = 'test';

  await connectDB();
  await initRedisWithFallback();

  const { app, httpServer, io } = createApp();

  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();

  const close = async () => {
    await new Promise((resolve) => io.close(resolve));
    await closeDB();
  };

  return { app, httpServer, io, baseUrl: `http://127.0.0.1:${port}`, close };
};

/**
 * Empty every collection and flush the Redis cache between tests.
 */
export const resetDb = async () => {
  const collections = Object.values(mongoose.connection.collections);
  await Promise.all(collections.map((collection) => collection.deleteMany({})));

  const redis = getRedisClient();
  await redis.flushall();
};
