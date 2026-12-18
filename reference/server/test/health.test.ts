import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { Pool } from 'pg';
import { createService } from '../src/application.ts';

function healthService(t: TestContext, check: () => Promise<void>) {
  const pool = new Pool();
  const query = t.mock.method(pool, 'query', check);
  const token = randomUUID();
  const app = createService(pool, [
    { token, tenant: 'shop', actor: 'viewer', write: false },
  ]);
  t.after(async () => {
    await app.close();
    await pool.end();
  });
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  return { app, query, token };
}

test('concurrent probes share a query and refresh after failure and recovery', async (t) => {
  let online = true;
  const { app, query } = healthService(t, async () => {
    await setImmediate();
    if (!online) throw new Error('Database unavailable');
  });
  const probe = () => app.inject({ url: '/health' });
  const responses = await Promise.all([probe(), probe(), probe()]);
  for (const response of responses) {
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { ready: true });
    assert.equal(response.headers['cache-control'], 'no-store');
  }
  assert.equal(query.mock.callCount(), 1);

  online = false;
  t.mock.timers.tick(999);
  assert.equal((await probe()).statusCode, 200);
  t.mock.timers.tick(1);
  assert.equal((await probe()).statusCode, 503);
  online = true;
  assert.equal((await probe()).statusCode, 503);
  assert.equal(query.mock.callCount(), 2);
  t.mock.timers.tick(1000);
  assert.equal((await probe()).statusCode, 200);
  assert.equal(query.mock.callCount(), 3);
});

test('GET and HEAD share a client limit without blocking other clients or account access', async (t) => {
  const { app, query, token } = healthService(t, async () => {});
  for (let i = 0; i < 60; i++) {
    const response = await app.inject({ url: '/health' });
    assert.equal(response.statusCode, 200);
  }
  t.mock.timers.tick(1000);
  const limited = await app.inject({
    method: 'HEAD',
    url: '/health',
    headers: { 'x-forwarded-for': '192.0.2.1' },
  });
  assert.equal(limited.statusCode, 429);
  assert.equal(limited.headers['retry-after'], '59');
  assert.equal(query.mock.callCount(), 1);
  const other = await app.inject({
    url: '/health',
    remoteAddress: '192.0.2.2',
  });
  assert.equal(other.statusCode, 200);
  const account = await app.inject({
    url: '/api/account',
    headers: { authorization: 'Bearer ' + token },
  });
  assert.equal(account.statusCode, 200);
  t.mock.timers.tick(59_000);
  assert.equal((await app.inject({ url: '/health' })).statusCode, 200);
});
