import test from 'node:test';
import assert from 'node:assert/strict';
import { withQueueLock } from '../src/services/queueLock.js';
import { getRedisClient, initRedisWithFallback } from '../src/config/redis.js';

const doctorId = 'dr_sharma_01';
const queueDate = '2026-11-30';

const flush = async () => {
  await initRedisWithFallback();
  const redis = getRedisClient();
  await redis.flushall();
};

test('two calls on one queue run strictly one after the other', async () => {
  await flush();
  const order = [];

  const work = (label) => withQueueLock(doctorId, queueDate, async () => {
    order.push(`enter:${label}`);
    await new Promise((resolve) => setTimeout(resolve, 60));
    order.push(`exit:${label}`);
    return label;
  });

  const [first, second] = await Promise.all([work('a'), work('b')]);

  assert.equal(first, 'a');
  assert.equal(second, 'b');
  assert.deepEqual(order, ['enter:a', 'exit:a', 'enter:b', 'exit:b']);
});

test('different doctors run concurrently', async () => {
  await flush();
  const order = [];

  const work = (id) => withQueueLock(id, queueDate, async () => {
    order.push(`enter:${id}`);
    await new Promise((resolve) => setTimeout(resolve, 60));
    order.push(`exit:${id}`);
  });

  await Promise.all([work('dr_a'), work('dr_b')]);

  assert.deepEqual(order.slice(0, 2).sort(), ['enter:dr_a', 'enter:dr_b']);
  assert.deepEqual(order.slice(2).sort(), ['exit:dr_a', 'exit:dr_b']);
});

test('the lock is released when the work throws', async () => {
  await flush();

  await assert.rejects(
    () => withQueueLock(doctorId, queueDate, async () => { throw new Error('boom'); }),
    /boom/,
  );

  const redis = getRedisClient();
  assert.equal(await redis.get(`mediq:lock:queue:${doctorId}:${queueDate}`), null);

  await withQueueLock(doctorId, queueDate, async () => 'recovered');
});

test('a held lock answers QUEUE_BUSY', async () => {
  await flush();
  const redis = getRedisClient();
  await redis.set(`mediq:lock:queue:${doctorId}:${queueDate}`, 'held-by-someone-else', 'PX', 5000);

  await assert.rejects(
    () => withQueueLock(doctorId, queueDate, async () => 'never runs', { waitMs: 100 }),
    (error) => error.isAppError === true
      && error.status === 503
      && error.code === 'QUEUE_BUSY',
  );
});

test('the work still runs when Redis is unreachable', async (t) => {
  await flush();
  const redis = getRedisClient();
  t.mock.method(redis, 'set', async () => { throw new Error('connection lost'); });

  const result = await withQueueLock(doctorId, queueDate, async () => 'ran anyway');

  assert.equal(result, 'ran anyway');
});
