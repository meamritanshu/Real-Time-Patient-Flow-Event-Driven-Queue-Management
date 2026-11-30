import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateQueueETAs } from '../src/services/etaEngine.js';

const now = Date.now();
const ready = { tokenNumber: 2, status: 'CHECKED_IN' };
const start = (elapsed) => ({ consultationStartTime: new Date(now - elapsed * 60_000) });
const estimate = (input = {}) => calculateQueueETAs({
  waitingTokens: [ready], currentlyServing: null, wma: 10, queueStatus: 'ACTIVE', now, ...input,
});

test('books do not take a position or add work to the ready queue', () => {
  const results = estimate({ waitingTokens: [
    { tokenNumber: 1, status: 'BOOKED' }, ready, { tokenNumber: 3, status: 'CHECKED_IN' },
  ] });
  assert.deepEqual(results.map(({ tokenNumber, tokensAhead, estimatedWaitMinutes }) => [tokenNumber, tokensAhead, estimatedWaitMinutes]),
    [[2, 0, 0], [3, 1, 10]]);
});

test('active visit uses the average remaining time among comparable longer visits', () => {
  const [result] = estimate({ currentlyServing: start(12), recentDurations: [7, 14, 20] });
  assert.equal(result.estimatedWaitMinutes, 5);
  assert.equal(result.projectedTime, new Date(now + 5 * 60_000).toISOString());
});

test('an overrun without enough comparable history still contributes a positive estimate', () => {
  const [result] = estimate({ currentlyServing: start(18), recentDurations: [7, 10, 22] });
  assert.ok(result.estimatedWaitMinutes > 0);
});

test('an active visit without a reliable start timestamp does not count as finished', () => {
  for (const consultationStartTime of [undefined, 'invalid', new Date(now + 60_000)]) {
    assert.equal(estimate({ currentlyServing: { consultationStartTime } })[0].estimatedWaitMinutes, 10);
  }
});

test('paused queues do not promise a wait time but retain position', () => {
  const [result] = estimate({ queueStatus: 'PAUSED', currentlyServing: start(5) });
  assert.equal(result.tokensAhead, 0);
  assert.equal(result.estimatedWaitMinutes, null);
  assert.equal(result.projectedTime, null);
});
