import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, resetDb } from './helpers/testApp.js';
import { Token } from '../src/models/Token.js';
import { getQueueSnapshot, bookToken } from '../src/services/queueService.js';
import { getClinicDateString } from '../src/utils/clinicDate.js';

const doctorId = 'dr_sharma_01';
const yesterday = getClinicDateString(new Date(Date.now() - 24 * 60 * 60 * 1000));

test("yesterday's tokens are not part of today's queue", async (t) => {
  const { close } = await startTestApp();
  t.after(async () => { await close(); });
  await resetDb();

  await Token.create({
    tokenNumber: 1,
    patientName: 'Yesterday Patient',
    doctorId,
    queueDate: yesterday,
    status: 'CHECKED_IN',
  });

  const snapshot = await getQueueSnapshot(doctorId);

  assert.deepEqual(snapshot.waitingQueue, []);
});

test('booking twice today yields token numbers 1 and 2', async (t) => {
  const { close } = await startTestApp();
  t.after(async () => { await close(); });
  await resetDb();

  const first = await bookToken({ doctorId, patientName: 'First Patient' });
  const second = await bookToken({ doctorId, patientName: 'Second Patient' });

  assert.equal(first.newToken.tokenNumber, 1);
  assert.equal(second.newToken.tokenNumber, 2);
  assert.equal(first.newToken.queueDate, getClinicDateString());
});

test('a duplicate token number for the same doctor and day is rejected', async (t) => {
  const { close } = await startTestApp();
  t.after(async () => { await close(); });
  await resetDb();
  await Token.syncIndexes();

  await Token.create({
    tokenNumber: 1,
    patientName: 'First Patient',
    doctorId,
    queueDate: getClinicDateString(),
  });

  await assert.rejects(
    () => Token.create({
      tokenNumber: 1,
      patientName: 'Duplicate Patient',
      doctorId,
      queueDate: getClinicDateString(),
    }),
    (error) => error.code === 11000,
  );
});
