import mongoose from 'mongoose';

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
  if (process.env.NODE_ENV === 'test') {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    mongoMemoryServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoMemoryServer.getUri());
    return mongoose;
  }

  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/mediq';

  try {
    console.log(`Connecting to MongoDB at ${uri}...`);
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 2000,
    });
    console.log('✅ Connected to MongoDB server instance');
  } catch (error) {
    console.warn(`⚠️ Native MongoDB connection failed (${error.message}). Initializing In-Memory Mongo Engine...`);
    try {
      const { MongoMemoryServer } = await import('mongodb-memory-server');
      mongoMemoryServer = await MongoMemoryServer.create();
      const inMemoryUri = mongoMemoryServer.getUri();
      await mongoose.connect(inMemoryUri);
      console.log(`🚀 Connected to MongoMemoryServer at ${inMemoryUri}`);
    } catch (memError) {
      console.error('❌ Failed to launch MongoMemoryServer:', memError);
      process.exit(1);
    }
  }
  return mongoose;
};

export const closeDB = async () => {
  await mongoose.disconnect();
  if (mongoMemoryServer) {
    await mongoMemoryServer.stop();
  }
};
