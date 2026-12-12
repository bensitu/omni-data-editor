import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { numberField } from '@omnidataeditor/core';
import {
  createMemoryRecoveryStore,
  createReadyEditor,
} from '@omnidataeditor/core/recovery';
import { createHttpPersistence } from '@omnidataeditor/persistence-http';
import type { Order } from '../src/orders.ts';
import { createService } from '../src/application.ts';
import { migrate } from '../src/database.ts';

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString)
  throw new Error('Set TEST_DATABASE_URL to a disposable PostgreSQL database.');
const schema = 'orders_' + randomUUID().replaceAll('-', '');
const admin = new Pool({ connectionString });
const pool = new Pool({
  connectionString,
  options: '-c search_path=' + schema,
});
const token = randomUUID(),
  other = randomUUID(),
  reader = randomUUID();
const app = createService(pool, [
  { token, tenant: 'shop', actor: 'editor', write: true },
  { token: other, tenant: 'another', actor: 'editor', write: true },
  { token: reader, tenant: 'shop', actor: 'viewer', write: false },
]);
const auth = (key = token) => ({ authorization: 'Bearer ' + key });
const headers = (mutation = randomUUID()) => ({
  ...auth(),
  'idempotency-key': mutation,
  'x-operation-id': randomUUID(),
});
const payload = { reference: ' Test ', quantity: 2, status: 'draft' };
const create = (id = randomUUID()) =>
  app.inject({
    method: 'POST',
    url: '/api/orders',
    headers: headers(id),
    payload,
  });

before(async () => {
  await admin.query('CREATE SCHEMA ' + schema);
  await migrate(pool);
});
after(async () => {
  await app.close();
  await pool.end();
  await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
  await admin.end();
});

test('concurrent creates share a receipt, and conflicting changes require a fresh version', async () => {
  const mutation = randomUUID();
  const [first, second] = await Promise.all([
    create(mutation),
    create(mutation),
  ]);
  assert.equal(first.statusCode, 201);
  assert.deepEqual(second.json(), first.json());
  assert.equal(first.json().entity.reference, 'Test');
  const id = first.json().entity.id;
  const url = '/api/orders/' + id;
  assert.equal(
    (await app.inject({ url, headers: auth(other) })).statusCode,
    404,
  );
  assert.equal(
    (await app.inject({ method: 'DELETE', url, headers: auth(reader) }))
      .statusCode,
    403,
  );
  assert.equal(
    (
      await app.inject({
        method: 'POST',
        url: '/api/orders',
        headers: headers(mutation),
        payload: { ...payload, quantity: 4 },
      })
    ).statusCode,
    409,
  );
  const updates = await Promise.all(
    [3, 4].map((quantity) =>
      app.inject({
        method: 'PATCH',
        url,
        headers: { ...headers(), 'if-match': '"1"' },
        payload: { changes: { quantity } },
      }),
    ),
  );
  assert.deepEqual(
    updates.map((result) => result.statusCode).sort(),
    [200, 412],
  );
  const receipt = '/api/mutations/' + mutation;
  const mismatch = await app.inject({
    url: receipt + '/close?key=' + id,
    method: 'POST',
    headers: auth(),
  });
  assert.equal(mismatch.json().status, 'unknown');
  const saved = (await app.inject({ url: receipt, headers: auth() })).json()
    .items[0];
  assert.equal(saved.outcome.entity.revision, 1);
  assert.equal(saved.current.entity.revision, 2);
  assert.equal(
    (await app.inject({ url: receipt, headers: auth(other) })).json().status,
    'unknown',
  );
  const removal = randomUUID();
  for (let i = 0; i < 2; i++) {
    const result = await app.inject({
      method: 'DELETE',
      url,
      headers: { ...headers(removal), 'if-match': '"2"' },
    });
    assert.deepEqual(result.json(), { ok: true, version: 3 });
  }
  assert.equal(
    (await app.inject({ url, headers: auth() })).json().kind,
    'absent',
  );
});

test('the order and operation identity roll back when receipt storage fails', async () => {
  const id = randomUUID();
  const count = async () =>
    (await pool.query('SELECT count(*)::int AS total FROM orders')).rows[0]
      .total;
  const before = await count();
  await pool.query(
    'ALTER TABLE order_receipts ADD CONSTRAINT reject_receipt CHECK (false) NOT VALID',
  );
  try {
    assert.equal((await create(id)).statusCode, 503);
    assert.equal(await count(), before);
    assert.equal(
      (await pool.query('SELECT 1 FROM order_mutations WHERE id=$1', [id]))
        .rowCount,
      0,
    );
  } finally {
    await pool.query(
      'ALTER TABLE order_receipts DROP CONSTRAINT reject_receipt',
    );
  }
  assert.equal((await create(id)).statusCode, 201);
  assert.equal(await count(), before + 1);
});

test('a closed mutation cannot execute after an interrupted request', async () => {
  const id = randomUUID();
  const url = '/api/mutations/' + id;
  assert.equal(
    (await app.inject({ headers: auth(), url })).json().status,
    'unknown',
  );
  assert.equal(
    (
      await app.inject({ headers: auth(), method: 'POST', url: url + '/close' })
    ).json().status,
    'not-committed',
  );
  assert.equal((await create(id)).statusCode, 409);
});

test('atomic failures roll back writes and independent successes can be replayed', async () => {
  const a = (await create()).json().entity.id;
  const b = (await create()).json().entity.id;
  const items = [
    { id: a, revision: 1, changes: { quantity: 10 } },
    { id: b, revision: 1, changes: { quantity: 0 } },
  ];
  const batch = (atomicity: string, id = randomUUID()) =>
    app.inject({
      method: 'POST',
      url: '/api/orders/batch',
      headers: headers(id),
      payload: { atomicity, items },
    });
  const read = async (id: string) =>
    (await app.inject({ url: '/api/orders/' + id, headers: auth() })).json()
      .entity;
  const failed = await batch('atomic');
  assert.equal(failed.statusCode, 200);
  assert.equal((await read(a)).revision, 1);
  const id = randomUUID();
  const partial = await batch('non-atomic', id);
  assert.equal(partial.statusCode, 200);
  assert.deepEqual((await batch('non-atomic', id)).json(), partial.json());
  assert.equal((await read(a)).revision, 2);
  assert.equal((await read(b)).revision, 1);
  items[0]!.revision = 2;
  items[1]!.changes.quantity = 9;
  const success = randomUUID();
  const complete = await batch('atomic', success);
  assert.equal(complete.statusCode, 200);
  assert.deepEqual((await batch('atomic', success)).json(), complete.json());
  assert.equal((await read(a)).revision, 3);
  assert.equal((await read(b)).revision, 2);
});
test('an interrupted create can be reconciled by the HTTP client without resubmitting', async () => {
  const url = await app.listen({ host: '127.0.0.1', port: 0 });
  let writes = 0;
  const identity = (order: Order) => order.id;
  const http = createHttpPersistence<Order>({
    identity,
    baseUrl: url + '/api/orders',
    getVersion: (order) => order.revision,
    headers: () => auth(),
    createBody: ({ reference, quantity, status }) => ({
      reference,
      quantity,
      status,
    }),
    async fetch(input, options) {
      const response = await fetch(input, options);
      if (options?.method === 'POST') {
        writes++;
        await response.text();
        throw new Error('Connection interrupted.');
      }
      return response;
    },
  });
  const options = {
    identity,
    fields: [numberField<Order>('quantity')],
    ...http,
    recovery: {
      store: createMemoryRecoveryStore(),
      receipts: http.receipts,
      scope: {
        application: 'shop',
        environment: 'test',
        tenant: 'shop',
        user: 'editor',
        resource: 'orders',
      },
    },
  };
  const editor = await createReadyEditor<Order>(options);
  const initial = { ...payload, status: 'draft' as const, id: '', revision: 0 };
  assert.equal((await editor.create({ initial }).submit()).status, 'uncertain');
  await editor.destroy();
  const resumed = await createReadyEditor<Order>(options);
  const created: Order[] = [];
  resumed.on('mutation:committed', (event) => created.push(event.entity));
  await resumed.recovery.reconcileAll();
  assert.deepEqual(resumed.recovery.list(), []);
  assert.equal(writes, 1);
  assert.equal(created.length, 1);
  assert.equal(created[0]!.reference, 'Test');
  await resumed.destroy();
});
