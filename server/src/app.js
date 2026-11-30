import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import queueRoutes from './routes/queueRoutes.js';
import { setupQueueSocket } from './sockets/queueSocket.js';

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
      origin: '*', // Allow all origins for dev preview flexibility
      methods: ['GET', 'POST'],
    },
  });

  app.use(cors());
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

  return { app, httpServer, io };
};
