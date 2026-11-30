import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, resetDb } from './helpers/testApp.js';
import { QueueState } from '../src/models/QueueState.js';
import { Token } from '../src/models/Token.js';
import { getQueueSnapshot, callNextPatient } from '../src/services/queueService.js';
import { getClinicDateString } from '../src/utils/clinicDate.js';

const doctorId = 'dr_sharma_01';

const seedToken = (overrides) =>
  Token.create({
    tokenNumber: 1,
    patientName: 'Test Patient',
    doctorId,
    queueDate: getClinicDateString(),
    status: 'BOOKED',
    priorityScore: 0,
    ...overrides,
  });

const seedQueueState = () =>
  QueueState.create({
    clinicId: 'apollo_main_01',
    doctorId,
    date: getClinicDateString(),
    status: 'ACTIVE',
    recentConsultationDurations: [10],
  });

test('snapshot lists reservations separately and ranks only checked-in patients', async (t) => {
  const { close } = await startTestApp();
  t.after(async () => { await close(); });
  await resetDb();
  await seedQueueState();
  await seedToken({ tokenNumber: 1, status: 'BOOKED' });
  await seedToken({ tokenNumber: 2, status: 'CHECKED_IN' });
  await seedToken({ tokenNumber: 3, status: 'EMERGENCY', priorityScore: 100 });

  const snapshot = await getQueueSnapshot(doctorId);

  assert.deepEqual(snapshot.waitingQueue.map((token) => token.tokenNumber), [3, 2]);
  assert.deepEqual(snapshot.waitingQueue.map((token) => token.tokensAhead), [0, 1]);
  assert.deepEqual(snapshot.bookedTokens.map((token) => token.tokenNumber), [1]);
});

test('dispatch skips an unchecked-in reservation and keeps emergency priority', async (t) => {
  const { close } = await startTestApp();
  t.after(async () => { await close(); });
  await resetDb();
  await seedQueueState();
  await seedToken({ tokenNumber: 1, status: 'BOOKED' });
  await seedToken({ tokenNumber: 2, status: 'CHECKED_IN' });
  await seedToken({ tokenNumber: 3, status: 'EMERGENCY', priorityScore: 100 });

  assert.equal((await callNextPatient(doctorId)).tokenNumber, 3);
  assert.equal((await callNextPatient(doctorId)).tokenNumber, 2);
  assert.equal(await callNextPatient(doctorId), null);

  const reservation = await Token.findOne({ tokenNumber: 1 });
  assert.equal(reservation.status, 'BOOKED');
});
