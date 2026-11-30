import crypto from 'node:crypto';
import { getRedisClient } from '../config/redis.js';
import { env } from '../config/env.js';
import { AppError } from '../errors/AppError.js';

const RELEASE_SCRIPT = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1])
else
  return 0
end
`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Run `fn` while holding the lock for one doctor's queue.
 *
 * The lock fails open: if Redis itself is unreachable the work still runs,
 * because correctness is guaranteed by the compare-and-set writes, not by
 * the lock. Release errors are logged and swallowed; errors from `fn` always
 * propagate after the lock is released.
 *
 * @template T
 * @param {string} doctorId
 * @param {string} queueDate
 * @param {() => Promise<T>} fn
 * @param {{ ttlMs?: number, waitMs?: number }} [opts]
 * @returns {Promise<T>}
 */
export const withQueueLock = async (doctorId, queueDate, fn, opts = {}) => {
  const ttlMs = opts.ttlMs ?? env.QUEUE_LOCK_TTL_MS;
  const waitMs = opts.waitMs ?? env.QUEUE_LOCK_WAIT_MS;
  const key = `mediq:lock:queue:${doctorId}:${queueDate}`;
  const lockToken = crypto.randomUUID();

  let redis = null;
  try {
    redis = getRedisClient();
  } catch (err) {
    console.warn('⚠️ Redis unavailable, running without the queue lock:', err.message);
  }

  let acquired = false;
  if (redis) {
    const deadline = Date.now() + waitMs;
    try {
      while (true) {
        const result = await redis.set(key, lockToken, 'PX', ttlMs, 'NX');
        if (result === 'OK') {
          acquired = true;
          break;
        }
        if (Date.now() >= deadline) break;
        await sleep(Math.min(50, Math.max(0, deadline - Date.now())));
      }
    } catch (err) {
      console.warn('⚠️ Redis lock unavailable, running without the queue lock:', err.message);
      redis = null;
    }

    if (redis && !acquired) {
      throw new AppError(503, 'QUEUE_BUSY', 'Queue is busy, retry');
    }
  }

  try {
    return await fn();
  } finally {
    if (redis && acquired) {
      try {
        await redis.eval(RELEASE_SCRIPT, 1, key, lockToken);
      } catch (err) {
        console.warn('⚠️ Redis lock release failed:', err.message);
      }
    }
  }
};
