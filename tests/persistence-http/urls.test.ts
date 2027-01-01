import { expect, test } from 'vitest';
import { createHttpPersistence } from '../../packages/persistence-http/src/index';

const longPrefix = '/api/' + '.'.repeat(32_000) + '/';
const repeatedSlashes = '/api/' + '/'.repeat(32_000);
test.each([
  ['trailing slashes', '/api/orders///', '/api/orders', '/api/mutations'],
  [
    'absolute URLs',
    'https://example.org/orders/',
    'https://example.org/orders',
    'https://example.org/mutations',
  ],
  ['relative URLs', 'orders', 'orders', 'mutations'],
  [
    'absolute origins',
    'https://example.org:8443/',
    'https://example.org:8443',
    'https://example.org:8443/mutations',
  ],
  [
    'network paths',
    '//example.org',
    '//example.org',
    '//example.org/mutations',
  ],
  ['root paths', '///', '', ''],
  ['empty base URLs', '', '', ''],
  [
    'long path segments',
    longPrefix + 'orders',
    longPrefix + 'orders',
    longPrefix + 'mutations',
  ],
  [
    'internal slashes',
    repeatedSlashes + 'orders/',
    repeatedSlashes + 'orders',
    repeatedSlashes + 'mutations',
  ],
  [
    'explicit receipt endpoints',
    '/api/orders/',
    '/api/orders',
    '/custom/receipts',
    '/custom/receipts/',
  ],
])(
  'preserves resource and receipt routing for %s',
  async (_name, baseUrl, resource, receipts, override?: string) => {
    const urls: string[] = [];
    const http = createHttpPersistence<{ id: number }>({
      baseUrl,
      ...(override !== undefined && { receiptsUrl: override }),
      identity: (order) => order.id,
      getVersion: () => 1,
      fetch: async (url, init) => {
        urls.push(String(url));
        return init?.method === 'POST'
          ? Response.json({ ok: true, entity: { id: 1 } }, { status: 201 })
          : Response.json({ status: 'pending' });
      },
    });
    const context = {
      signal: new AbortController().signal,
      sessionId: 'session',
      operationId: 'operation',
      clientMutationId: 'mutation',
    };
    await http.persistence.create({ candidate: { id: 1 } }, context);
    await http.receipts.lookup(
      { clientMutationId: context.clientMutationId },
      context,
    );
    expect(urls).toEqual([resource, receipts + '/mutation']);
  },
);
