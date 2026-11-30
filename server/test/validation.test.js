import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startTestApp, resetDb } from './helpers/testApp.js';

const injection = { doctorId: { $ne: null } };

test('operator injection in the body is rejected', async (t) => {
  const { app, close } = await startTestApp();
  t.after(async () => { await close(); });
  await resetDb();

  for (const route of ['/api/queue/checkin', '/api/queue/skip', '/api/queue/next']) {
    const response = await request(app).post(route).send(injection);

    assert.equal(response.status, 400, route);
    assert.equal(response.body.code, 'VALIDATION_ERROR', route);
    assert.equal(response.body.message, 'Invalid request', route);
  }
});

test('an operator injection in the route params is rejected', async (t) => {
  const { app, close } = await startTestApp();
  t.after(async () => { await close(); });
  await resetDb();

  const response = await request(app).get('/api/queue/state/dr_sharma_01%20OR%201=1');

  assert.equal(response.status, 400);
  assert.equal(response.body.code, 'VALIDATION_ERROR');
});

test('an over-long patient name is rejected', async (t) => {
  const { app, close } = await startTestApp();
  t.after(async () => { await close(); });
  await resetDb();

  const response = await request(app)
    .post('/api/queue/book')
    .send({ doctorId: 'dr_sharma_01', patientName: 'a'.repeat(81) });

  assert.equal(response.status, 400);
  assert.equal(response.body.code, 'VALIDATION_ERROR');
});

test('a non-string patient name is rejected', async (t) => {
  const { app, close } = await startTestApp();
  t.after(async () => { await close(); });
  await resetDb();

  const response = await request(app)
    .post('/api/queue/book')
    .send({ doctorId: 'dr_sharma_01', patientName: { a: 1 } });

  assert.equal(response.status, 400);
  assert.equal(response.body.code, 'VALIDATION_ERROR');
});

test('a valid booking is accepted and unknown keys are stripped', async (t) => {
  const { app, close } = await startTestApp();
  t.after(async () => { await close(); });
  await resetDb();

  const response = await request(app)
    .post('/api/queue/book')
    .send({ doctorId: 'dr_sharma_01', patientName: 'Ramesh Chandra', phoneNumber: '+91 98765 00000', unexpected: 'ignored' });

  assert.equal(response.status, 201);
  assert.equal(response.body.success, true);
  assert.equal(response.body.data.patientName, 'Ramesh Chandra');
});

test('check-in requires a token number or a token id', async (t) => {
  const { app, close } = await startTestApp();
  t.after(async () => { await close(); });
  await resetDb();

  const response = await request(app).post('/api/queue/checkin').send({ doctorId: 'dr_sharma_01' });

  assert.equal(response.status, 400);
  assert.equal(response.body.code, 'VALIDATION_ERROR');
});
