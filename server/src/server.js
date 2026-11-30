import dotenv from 'dotenv';
import { connectDB } from './config/db.js';
import { initRedisWithFallback } from './config/redis.js';
import { createApp } from './app.js';

dotenv.config();

// 5001 matches the Vite dev proxy target and the client socket URL. `server/.env`
// is git-ignored, so a fresh clone has no PORT set: default to the same port.
const PORT = process.env.PORT || 5001;

const startServer = async () => {
  await connectDB();
  await initRedisWithFallback();

  const { httpServer } = createApp();

  httpServer.listen(PORT, () => {
    console.log(`🚀 MediQ Server running on port ${PORT}`);
    console.log('📡 Socket.io server ready for real-time events');
  });
};

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
