import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startTestApp, resetDb } from './helpers/testApp.js';
import { QueueState } from '../src/models/QueueState.js';

test('an unknown route answers 404 NOT_FOUND', async (t) => {
  const { app, close } = await startTestApp();
  t.after(async () => { await close(); });
  await resetDb();

  const response = await request(app).get('/api/queue/does-not-exist');

  assert.equal(response.status, 404);
  assert.equal(response.body.success, false);
  assert.equal(response.body.code, 'NOT_FOUND');
});

test('completing without an active consultation answers 409 NO_ACTIVE_CONSULTATION', async (t) => {
  const { app, close } = await startTestApp();
  t.after(async () => { await close(); });
  await resetDb();

  const response = await request(app).post('/api/queue/complete').send({ doctorId: 'dr_sharma_01' });

  assert.equal(response.status, 409);
  assert.equal(response.body.code, 'NO_ACTIVE_CONSULTATION');
});

test('a malformed JSON body answers 400 VALIDATION_ERROR', async (t) => {
  const { app, close } = await startTestApp();
  t.after(async () => { await close(); });
  await resetDb();

  const response = await request(app)
    .post('/api/queue/book')
    .set('Content-Type', 'application/json')
    .send('{"doctorId": ');

  assert.equal(response.status, 400);
  assert.equal(response.body.code, 'VALIDATION_ERROR');
  assert.equal(response.body.message, 'Malformed JSON body');
});

test('an unexpected failure answers 500 without leaking internals', async (t) => {
  const { app, close } = await startTestApp();
  t.after(async () => { await close(); });
  await resetDb();

  t.mock.method(QueueState, 'findOne', () => {
    throw new Error('mongodb://user:password@host leaked');
  });

  const response = await request(app).get('/api/queue/state/dr_sharma_01');

  assert.equal(response.status, 500);
  assert.equal(response.body.code, 'INTERNAL');
  assert.equal(response.body.message, 'Internal server error');
  assert.ok(!JSON.stringify(response.body).includes('mongodb://'));
});
