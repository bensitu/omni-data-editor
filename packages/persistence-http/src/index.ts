import type {
  BatchMutationPort,
  ChangeSet,
  EntityKey,
  EntityVersion,
  MutationContext,
  MutationOutcome,
  MutationPort,
  RemoveMutationOutcome,
  MutationReceipt,
  ReceiptPort,
  ReceiptRequest,
  ReconciliationPort,
  ReconciliationResult,
  ValidationIssue,
} from '@omnidataeditor/core';

export interface HttpPersistenceOptions<T> {
  baseUrl: string;
  receiptsUrl?: string;
  identity: (entity: T) => EntityKey;
  getVersion: (entity: T) => EntityVersion;
  parseEntity?: (value: unknown) => T;
  createBody?: (candidate: T) => unknown;
  changesBody?: (change: ChangeSet<T>) => unknown;
  headers?: () => Record<string, string>;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  atomicity?: 'atomic' | 'non-atomic';
}
type JsonObject = Record<string, unknown>;
function ensure(condition: unknown): asserts condition {
  if (!condition) throw new Error('Invalid order service response.');
}
function object(value: unknown): JsonObject {
  ensure(value !== null && typeof value === 'object' && !Array.isArray(value));
  return value as JsonObject;
}
function key(value: unknown): EntityKey {
  ensure(
    (typeof value === 'string' && value.length > 0) ||
      (typeof value === 'number' && Number.isSafeInteger(value)),
  );
  return value;
}
function version(value: unknown) {
  const tag = key(value);
  ensure(/^[!#-~]+$/.test(String(tag)));
  return tag;
}
function segment(id: EntityKey) {
  const value = String(key(id));
  if (value === '.' || value === '..') throw new Error('Invalid resource key.');
  return encodeURIComponent(value);
}
function trimTrailingSlashes(url: string) {
  let end = url.length;
  while (end > 0 && url[end - 1] === '/') end--;
  return url.slice(0, end);
}
function defaultReceiptsUrl(base: string) {
  if (!base) return '';
  if (/^(?:https?:)?\/\/[^/]+$/i.test(base)) return base + '/mutations';
  return base.slice(0, base.lastIndexOf('/') + 1) + 'mutations';
}
function failed(error: unknown, dispatched: boolean) {
  return {
    ok: false,
    kind: 'transport',
    retryable: false,
    certainty: dispatched ? ('unknown' as const) : ('not-committed' as const),
    error,
  } as const;
}

/** Connect a resource to conditional HTTP writes and read-only receipt queries. */
export function createHttpPersistence<T>(options: HttpPersistenceOptions<T>) {
  const base = trimTrailingSlashes(options.baseUrl);
  const receiptsUrl =
    options.receiptsUrl === undefined
      ? defaultReceiptsUrl(base)
      : trimTrailingSlashes(options.receiptsUrl);
  const atomicity = options.atomicity ?? 'non-atomic';
  const deadline = options.timeoutMs ?? 15000;
  if (!Number.isSafeInteger(deadline) || deadline <= 0 || deadline > 2147483647)
    throw new RangeError('Invalid request timeout.');
  function entity(input: unknown, id?: EntityKey): T {
    const item = options.parseEntity
      ? options.parseEntity(input)
      : (object(input) as T);
    const actual = key(options.identity(item));
    ensure(id === undefined || actual === id);
    version(options.getVersion(item));
    return item;
  }
  function outcome(value: unknown, id?: EntityKey): MutationOutcome<T> {
    const data = object(value);
    if (data.ok === true) return { ok: true, entity: entity(data.entity, id) };
    ensure(data.ok === false);
    switch (data.kind) {
      case 'validation': {
        ensure(Array.isArray(data.issues) && data.issues.length > 0);
        const issues: ValidationIssue[] = data.issues.map((input) => {
          const issue = object(input);
          ensure(
            typeof issue.code === 'string' &&
              (issue.fieldId === undefined ||
                typeof issue.fieldId === 'string'),
          );
          return {
            code: issue.code,
            ...(issue.fieldId !== undefined && { fieldId: issue.fieldId }),
          };
        });
        return { ok: false, kind: 'validation', issues };
      }
      case 'conflict':
        return {
          ok: false,
          kind: 'conflict',
          ...(data.remote !== undefined && { remote: entity(data.remote, id) }),
        };
      case 'forbidden':
        return { ok: false, kind: 'forbidden' };
      default:
        throw new Error('Unrecognized mutation outcome.');
    }
  }
  function current(value: unknown, id: EntityKey): ReconciliationResult<T> {
    const data = object(value);
    if (data.kind === 'present')
      return { kind: 'present', entity: entity(data.entity, id) };
    if (data.kind === 'absent' && data.authoritative === true)
      return {
        kind: 'absent',
        authoritative: true,
        version: version(data.version),
      };
    ensure(data.kind === 'unknown');
    return { kind: 'unknown' };
  }
  async function receipt(
    query: ReceiptRequest,
    signal: AbortSignal,
    close = false,
  ): Promise<MutationReceipt<T>> {
    try {
      const target = query.atomic ? '*' : query.entityKey;
      const suffix =
        target === undefined
          ? ''
          : '?key=' + encodeURIComponent(String(target));
      const response = await (options.fetch ?? globalThis.fetch)(
        receiptsUrl +
          '/' +
          segment(query.clientMutationId) +
          (close ? '/close' : '') +
          suffix,
        {
          method: close ? 'POST' : 'GET',
          cache: 'no-store',
          redirect: 'error',
          headers: options.headers?.() ?? {},
          signal: AbortSignal.any([signal, AbortSignal.timeout(deadline)]),
        },
      );
      ensure(response.status === 200);
      const data = object(await response.json());
      if (
        data.status === 'not-committed' ||
        data.status === 'pending' ||
        data.status === 'unknown'
      )
        return { status: data.status };
      ensure(
        data.status === 'committed' &&
          Array.isArray(data.items) &&
          data.items.length,
      );
      const items = data.items.map((input) => {
        const item = object(input);
        const id = key(item.key);
        const result = object(item.outcome);
        ensure(result.ok === true);
        return {
          key: id,
          current: current(item.current, id),
          outcome:
            'entity' in result
              ? { ok: true as const, entity: entity(result.entity, id) }
              : { ok: true as const, version: version(result.version) },
        };
      });
      ensure(new Set(items.map((item) => item.key)).size === items.length);
      ensure(
        query.atomic ||
          (items.length === 1 &&
            (query.entityKey === undefined ||
              items[0]!.key === query.entityKey)),
      );
      return { status: 'committed', items };
    } catch {
      return { status: 'unknown' };
    }
  }

  const receipts: ReceiptPort<T> = {
    lookup: (query, ctx) => receipt(query, ctx.signal),
    close: (query, ctx) => receipt(query, ctx.signal, true),
  };
  const reconciliation: ReconciliationPort<T> = {
    async reconcile(request, ctx) {
      if (!request.clientMutationId) return { kind: 'unknown' };
      const result = await receipts.lookup(
        { ...request, clientMutationId: request.clientMutationId },
        ctx,
      );
      if (result.status !== 'committed') return { kind: 'unknown' };
      if (request.kind === 'by-client-mutation-id')
        return result.items[0]!.current;
      return (
        result.items.find((item) => item.key === request.entityKey)
          ?.current ?? { kind: 'unknown' }
      );
    },
  };
  const changes = (change: ChangeSet<T>) =>
    options.changesBody
      ? options.changesBody(change)
      : Object.fromEntries(
          change.changes.map((field) => {
            if (field.after === undefined)
              throw new Error(
                'Specify an explicit clearing value in changesBody.',
              );
            return [field.fieldId, field.after];
          }),
        );

  async function send<R>(
    ctx: MutationContext,
    prepare: () => {
      method: string;
      path: string;
      body?: unknown;
      expected?: EntityVersion;
    },
    decode: (data: JsonObject, status: number) => R,
    failure: (error: unknown, dispatched: boolean) => R,
  ): Promise<R> {
    let dispatched = false;
    try {
      const { method, path, body, expected } = prepare();
      const headers = new Headers(options.headers?.());
      headers.set('Idempotency-Key', ctx.clientMutationId);
      headers.set('X-Operation-Id', ctx.operationId);
      if (expected !== undefined)
        headers.set('If-Match', '"' + version(expected) + '"');
      if (body !== undefined) headers.set('Content-Type', 'application/json');
      const init = {
        method,
        headers,
        redirect: 'error' as const,
        ...(body !== undefined && { body: JSON.stringify(body) }),
        signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(deadline)]),
      };
      init.signal.throwIfAborted();
      dispatched = true;
      const response = await (options.fetch ?? globalThis.fetch)(
        base + path,
        init,
      );
      const data = object(await response.json());
      if (response.status >= 500)
        throw new Error('The service could not confirm the write.');
      return decode(data, response.status);
    } catch (error) {
      return failure(error, dispatched);
    }
  }
  function decode(data: JsonObject, status: number, id?: EntityKey) {
    const result = outcome(data, id);
    ensure(
      result.ok
        ? status === (id === undefined ? 201 : 200)
        : status ===
            (
              { validation: 422, conflict: 412, forbidden: 403 } as Record<
                string,
                number
              >
            )[result.kind],
    );
    return result;
  }
  const persistence: Required<MutationPort<T>> = {
    create: ({ candidate }, ctx) =>
      send<MutationOutcome<T>>(
        ctx,
        () => ({
          method: 'POST',
          path: '',
          body: options.createBody ? options.createBody(candidate) : candidate,
        }),
        (data, status) => decode(data, status),
        failed,
      ),
    update: ({ original, changes: change }, ctx) =>
      send<MutationOutcome<T>>(
        ctx,
        () => ({
          method: 'PATCH',
          path: '/' + segment(options.identity(original)),
          expected: version(options.getVersion(original)),
          body: { changes: changes(change) },
        }),
        (data, status) => decode(data, status, options.identity(original)),
        failed,
      ),
    remove: ({ entity }, ctx) =>
      send<RemoveMutationOutcome>(
        ctx,
        () => ({
          method: 'DELETE',
          path: '/' + segment(options.identity(entity)),
          expected: version(options.getVersion(entity)),
        }),
        (data, status) => {
          if (status === 200 && data.ok === true)
            return { ok: true, version: version(data.version) };
          const result = decode(data, status, options.identity(entity));
          ensure(
            !result.ok &&
              (result.kind === 'conflict' || result.kind === 'forbidden'),
          );
          return { ok: false, kind: result.kind };
        },
        failed,
      ),
  };
  const batchPersistence: Required<BatchMutationPort<T>> = {
    atomicity,
    updateMany: ({ changes: request }, ctx) =>
      send(
        ctx,
        () => ({
          method: 'POST',
          path: '/batch',
          body: {
            atomicity,
            items: request.entities.map((item) => ({
              id: item.key,
              revision: version(options.getVersion(item.original)),
              changes: changes({ ...item, dirty: true }),
            })),
          },
        }),
        (data, status) => {
          if (status === 403 && data.ok === false && data.kind === 'forbidden')
            return {
              atomicity,
              items: request.entities.map(({ key }) => ({
                key,
                outcome: { ok: false as const, kind: 'forbidden' as const },
              })),
            };
          ensure(
            status === 200 &&
              data.atomicity === atomicity &&
              Array.isArray(data.items),
          );
          const expected = new Set(request.entities.map((item) => item.key));
          const items = data.items.map((input) => {
            const item = object(input),
              id = key(item.key);
            ensure(expected.delete(id));
            return { key: id, outcome: outcome(item.outcome, id) };
          });
          ensure(
            !expected.size &&
              (atomicity !== 'atomic' ||
                items.every(
                  (item) => item.outcome.ok === items[0]!.outcome.ok,
                )),
          );
          return { atomicity, items };
        },
        (error, dispatched) => ({
          atomicity,
          items: request.entities.map(({ key }) => ({
            key,
            outcome: failed(error, dispatched),
          })),
        }),
      ),
  };
  return { persistence, batchPersistence, reconciliation, receipts };
}
