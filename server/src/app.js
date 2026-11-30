import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import { env } from './config/env.js';
import queueRoutes from './routes/queueRoutes.js';
import { setupQueueSocket } from './sockets/queueSocket.js';
import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';

/**
 * Allowed browser origins. A configured `localhost` origin also covers its
 * `127.0.0.1` twin so the dev proxy works under either host name.
 *
 * @returns {string[]}
 */
const allowedOrigins = () => {
  const origins = new Set(env.CLIENT_ORIGINS);
  for (const origin of env.CLIENT_ORIGINS) {
    if (origin.includes('localhost')) origins.add(origin.replace('localhost', '127.0.0.1'));
  }
  return [...origins];
};

/**
 * Build the Express app, HTTP server and Socket.io server.
 *
 * This factory deliberately does not listen, connect to a datastore, initialise
 * Redis or load dotenv: the caller owns the boot sequence so tests can wire
 * their own in-memory stores and listen on an ephemeral port.
 *
 * @returns {{ app: import('express').Express, httpServer: import('node:http').Server, io: import('socket.io').Server }}
 */
export const createApp = () => {
  const app = express();
  const httpServer = http.createServer(app);

  const io = new Server(httpServer, {
    cors: {
      origin: allowedOrigins(),
      methods: ['GET', 'POST'],
    },
  });

  app.use(cors({ origin: allowedOrigins() }));
  app.use(express.json());

  // Attach io to app context for controllers
  app.set('io', io);

  // API Routes
  app.use('/api/queue', queueRoutes);

  app.get('/health', (req, res) => {
    res.status(200).json({ status: 'OK', message: 'MediQ Server operational' });
  });

  // Setup Socket.io Handlers
  setupQueueSocket(io);

  // Error handling must come last so every route reaches it.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return { app, httpServer, io };
};
