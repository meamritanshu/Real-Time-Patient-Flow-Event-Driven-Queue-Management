import mongoose from 'mongoose';
import { env } from './env.js';

let mongoMemoryServer = null;

/**
 * Connect mongoose to the configured MongoDB.
 *
 * In test mode the real datastore is skipped entirely and an in-memory server
 * is used instead. Otherwise the real MongoDB is tried first, with an
 * in-memory fallback when it is unreachable.
 *
 * @returns {Promise<typeof mongoose>}
 */
export const connectDB = async () => {
  if (env.NODE_ENV === 'test') {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    mongoMemoryServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoMemoryServer.getUri());
    return mongoose;
  }

  const uri = env.MONGODB_URI;

  try {
    console.log(`Connecting to MongoDB at ${uri}...`);
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: env.NODE_ENV === 'development' ? 2000 : 5000,
    });
    console.log('✅ Connected to MongoDB server instance');
  } catch (error) {
    if (!env.ALLOW_INMEMORY_FALLBACK) {
      console.error('❌ MongoDB connection failed and the fallback is disabled:', error.message);
      throw error;
    }
    console.warn(`⚠️ Native MongoDB connection failed (${error.message}). Initializing In-Memory Mongo Engine...`);
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    mongoMemoryServer = await MongoMemoryServer.create();
    const inMemoryUri = mongoMemoryServer.getUri();
    await mongoose.connect(inMemoryUri);
    console.log(`🚀 Connected to MongoMemoryServer at ${inMemoryUri}`);
  }
  return mongoose;
};

export const closeDB = async () => {
  await mongoose.disconnect();
  if (mongoMemoryServer) {
    await mongoMemoryServer.stop();
  }
};
