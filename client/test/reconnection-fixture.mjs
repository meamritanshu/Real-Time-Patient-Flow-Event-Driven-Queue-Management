import { createServer as createHttpServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { Server } from '../../server/node_modules/socket.io/wrapper.mjs';

const snapshot = {
  doctorId: 'dr_sharma_01', status: 'ACTIVE', lastIssuedToken: 3,
  date: '2026-11-30', currentServingToken: 1, completedCount: 0,
  currentlyServing: { tokenNumber: 1, patientName: 'Demo active', status: 'IN_CONSULTATION', consultationStartTime: new Date(Date.now() - 180_000).toISOString() },
  bookedTokens: [{ tokenNumber: 2, patientName: 'Demo booked', status: 'BOOKED' }],
  waitingQueue: [{ tokenNumber: 4, patientName: 'Demo waiting', status: 'CHECKED_IN', tokensAhead: 0, estimatedWaitMinutes: 7 }],
  skippedTokens: [{ tokenNumber: 3, patientName: 'Demo skipped' }],
};
let hold = false;
let joins = 0;
let publish;
const vite = await createViteServer({
  configFile: false,
  root: fileURLToPath(new URL('../', import.meta.url)),
  server: { middlewareMode: true, hmr: false },
});
const server = createHttpServer((req, res) => {
  const json = (value) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(value));
  };
  if (req.url === '/test/drop') {
    hold = true;
    for (const socket of io.sockets.sockets.values()) socket.conn.close();
    return json({ ok: true });
  }
  if (req.url === '/test/status') return json({ joins });
  if (req.url === '/test/resume') {
    hold = false;
    publish?.();
    return json({ ok: true });
  }
  if (req.url.startsWith('/api/queue/state/')) return json({ success: true, data: snapshot });
  vite.middlewares(req, res);
});
const io = new Server(server);
io.on('connection', (socket) => {
  socket.on('join_doctor_room', () => {
    joins += 1;
    publish = () => socket.emit('queue:state_updated', snapshot);
    if (!hold) publish();
  });
});
server.listen(0, '127.0.0.1', () => console.log(`MEDIQ_PORT=${server.address().port}`));
