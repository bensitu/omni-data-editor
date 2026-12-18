import { createHash } from 'node:crypto';
import rateLimit from '@fastify/rate-limit';
import Fastify, { LogController, type FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import {
  change,
  fail,
  find,
  list,
  object,
  validId,
  values,
  type Principal,
  type Outcome,
} from './orders.ts';
import { lookup, mutate } from './mutations.ts';

function createReadinessProbe(pool: Pool) {
  let cached: Promise<void> | undefined;
  async function check() {
    try {
      await pool.query('SELECT 1');
    } finally {
      // Share the in-flight query, then cache either outcome for one second.
      setTimeout(() => {
        cached = undefined;
      }, 1000).unref();
    }
  }
  return () => (cached ??= check());
}

function identifier(input: unknown) {
  if (
    typeof input !== 'string' ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(input)
  )
    fail(400, 'A UUID is required.');
  return input;
}
function revision(request: FastifyRequest) {
  const match = request.headers['if-match'];
  if (!match) fail(428, 'A version is required.');
  if (!/^"[1-9]\d{0,9}"$/.test(match)) fail(400, 'Invalid version.');
  return Number(match.slice(1, -1));
}
function orderId(request: FastifyRequest) {
  const id = object(request.params).id;
  if (!validId(id)) fail(400, 'Invalid order identity.');
  return id;
}
function status(outcome: Outcome) {
  return outcome.ok ? 200 : outcome.kind === 'conflict' ? 412 : 422;
}
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
export function createService(
  pool: Pool,
  credentials: unknown,
  logging = false,
) {
  if (!Array.isArray(credentials) || !credentials.length)
    throw new Error('Order service credentials are required.');
  const accounts = new Map<string, Principal>();
  for (const item of credentials) {
    const { token, tenant, actor, write } = object(item);
    if (
      typeof token !== 'string' ||
      !/^\S{32,256}$/.test(token) ||
      accounts.has(digest(token)) ||
      !validId(tenant) ||
      !validId(actor) ||
      typeof write !== 'boolean'
    )
      throw new Error('Invalid order service credentials.');
    accounts.set(digest(token), { tenant, actor, write });
  }
  const app = Fastify({
    logger: logging,
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: 128 * 1024,
    requestTimeout: 15000,
  });
  const users = new WeakMap<FastifyRequest, Principal>();
  const user = (request: FastifyRequest) => users.get(request)!;
  const identity = (request: FastifyRequest) => ({
    ...user(request),
    mutationId: identifier(request.headers['idempotency-key']),
    operationId: identifier(request.headers['x-operation-id']),
  });
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (request.routeOptions.url === '/health') return;
    const header = request.headers.authorization;
    const principal = header?.startsWith('Bearer ')
      ? accounts.get(digest(header.slice(7)))
      : undefined;
    if (!principal)
      return reply
        .code(401)
        .header('WWW-Authenticate', 'Bearer')
        .send({ error: 'Authentication required.' });
    if (
      request.method !== 'GET' &&
      request.method !== 'HEAD' &&
      !principal.write
    )
      return reply.code(403).send({ ok: false, kind: 'forbidden' });
    users.set(request, principal);
  });
  app.addHook('onResponse', async (request, reply) => {
    request.log.info(
      {
        route: request.routeOptions.url,
        method: request.method,
        status: reply.statusCode,
        elapsed: reply.elapsedTime,
      },
      'Request completed',
    );
  });
  app.setErrorHandler((error, request, reply) => {
    const code = (error as { statusCode?: number }).statusCode;
    if (code === 429)
      return reply.code(429).send({ error: 'Too many requests.' });
    if (code && code >= 400 && code < 500)
      return reply.code(code).send({ error: 'Invalid request.' });
    request.log.error(
      { code: (error as { code?: string }).code },
      'Order request failed',
    );
    return reply.code(503).send({ error: 'Operation could not be confirmed.' });
  });
  app.register(async (health) => {
    await health.register(rateLimit, { max: 60, timeWindow: 60_000 });
    const checkReadiness = createReadinessProbe(pool);
    health.get('/health', async () => {
      await checkReadiness();
      return { ready: true };
    });
  });
  app.get('/api/account', async (request) => user(request));
  app.get('/api/orders', async (request) => {
    const after = object(request.query).after ?? '';
    if (after !== '' && !validId(after)) fail(400, 'Invalid cursor.');
    return { items: await list(pool, user(request).tenant, after) };
  });
  app.get('/api/orders/:id', async (request, reply) => {
    const result = await find(pool, user(request).tenant, orderId(request));
    if (result.kind !== 'present') return reply.code(404).send(result);
    return reply
      .header('ETag', '"' + result.entity.revision + '"')
      .send(result);
  });
  app.post('/api/orders', async (request, reply) => {
    const [result] = await mutate(pool, identity(request), 'single', [
      { kind: 'create', values: values(request.body, true) },
    ]);
    const outcome = result!.outcome;
    if (outcome.ok && 'entity' in outcome)
      reply.header('ETag', '"' + outcome.entity.revision + '"');
    return reply.code(outcome.ok ? 201 : status(outcome)).send(outcome);
  });
  app.route({
    method: ['PATCH', 'DELETE'],
    url: '/api/orders/:id',
    async handler(request, reply) {
      const remove = request.method === 'DELETE';
      const item = change({
        id: orderId(request),
        revision: revision(request),
        changes: remove ? {} : object(request.body).changes,
      });
      const [result] = await mutate(pool, identity(request), 'single', [
        { kind: remove ? 'remove' : 'update', change: item },
      ]);
      const outcome = result!.outcome;
      if (outcome.ok && 'entity' in outcome)
        reply.header('ETag', '"' + outcome.entity.revision + '"');
      return reply.code(status(outcome)).send(outcome);
    },
  });
  app.post('/api/orders/batch', async (request) => {
    const { atomicity, items } = object(request.body);
    if (
      (atomicity !== 'atomic' && atomicity !== 'non-atomic') ||
      !Array.isArray(items) ||
      !items.length ||
      items.length > 100
    )
      fail(400, 'Invalid batch.');
    const changes = items.map(change);
    if (new Set(changes.map((item) => item.id)).size !== changes.length)
      fail(400, 'Duplicate order identities.');
    return {
      atomicity,
      items: await mutate(
        pool,
        identity(request),
        atomicity,
        changes.map((change) => ({ kind: 'update', change })),
      ),
    };
  });
  for (const close of [false, true]) {
    app.route({
      method: close ? 'POST' : 'GET',
      url: '/api/mutations/:id' + (close ? '/close' : ''),
      async handler(request) {
        const target = object(request.query).key ?? '';
        if (target !== '' && target !== '*' && !validId(target))
          fail(400, 'Invalid mutation target.');
        return lookup(
          pool,
          user(request),
          identifier(object(request.params).id),
          target,
          close,
        );
      },
    });
  }
  return app;
}
