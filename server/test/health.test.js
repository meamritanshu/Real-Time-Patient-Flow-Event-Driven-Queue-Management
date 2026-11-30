import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startTestApp, resetDb } from './helpers/testApp.js';

test('GET /health reports the server as operational', async (t) => {
  const { app, close } = await startTestApp();
  t.after(async () => { await close(); });
  await resetDb();

  const response = await request(app).get('/health');

  assert.equal(response.status, 200);
  assert.equal(response.body.status, 'OK');
});
