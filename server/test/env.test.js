import test from 'node:test';
import assert from 'node:assert/strict';
import { loadEnv } from '../src/config/env.js';

test('defaults parse into a frozen configuration', () => {
  const env = loadEnv({});

  assert.equal(env.NODE_ENV, 'development');
  assert.equal(env.PORT, 5001);
  assert.equal(env.MONGODB_URI, 'mongodb://127.0.0.1:27017/mediq');
  assert.equal(env.REDIS_URL, 'redis://127.0.0.1:6379');
  assert.deepEqual(env.CLIENT_ORIGINS, ['http://localhost:5173']);
  assert.equal(env.ALLOW_INMEMORY_FALLBACK, true);
  assert.ok(Object.isFrozen(env));
});

test('the in-memory fallback is refused in production', () => {
  assert.throws(
    () => loadEnv({ NODE_ENV: 'production', ALLOW_INMEMORY_FALLBACK: 'true' }),
    /Invalid environment/,
  );
  assert.equal(loadEnv({ NODE_ENV: 'production' }).ALLOW_INMEMORY_FALLBACK, false);
  assert.equal(loadEnv({ NODE_ENV: 'test' }).ALLOW_INMEMORY_FALLBACK, false);
});

test('a non-numeric port is rejected', () => {
  assert.throws(() => loadEnv({ PORT: 'abc' }), /Invalid environment/);
});

test('the client url is split into an origin list', () => {
  assert.deepEqual(loadEnv({ CLIENT_URL: 'a, b' }).CLIENT_ORIGINS, ['a', 'b']);
  assert.deepEqual(loadEnv({ CLIENT_URL: 'http://localhost:5173,http://127.0.0.1:5173' }).CLIENT_ORIGINS,
    ['http://localhost:5173', 'http://127.0.0.1:5173']);
});
