import { identifier } from './changes.js';
import { createRuntime } from './editor.js';
import {
  configurationError,
  destroyedError,
  editorError,
  recoveryFailure,
} from './errors.js';
import type { MutationJournal } from './journal.js';
import type {
  EditorOptions,
  EditorRuntime,
  EntityIdentity,
  EntityKey,
  EntityVersion,
  MutationReceipt,
  ReceiptPort,
  UncertainMutationRecord,
} from './types.js';

export interface RecoveryScope {
  readonly application: string;
  readonly environment: string;
  readonly tenant: string;
  readonly user: string;
  readonly resource: string;
}
export interface RecoveryRecord {
  readonly schemaVersion: 1;
  readonly recordId: string;
  readonly operationId: string;
  readonly clientMutationId: string;
  readonly kind: UncertainMutationRecord['kind'];
  readonly keys: readonly EntityKey[];
  readonly atomic: boolean;
  readonly versions?: readonly EntityVersion[];
  readonly state: 'prepared' | 'uncertain' | 'confirmed';
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly storeVersion: number;
  readonly leaseUntil?: number;
  readonly payload?: unknown;
}
/** Return a new array for changes. Apply the synchronous transformation atomically and resolve after commit. */
export interface RecoveryStore {
  transact(
    scope: RecoveryScope,
    change: (records: readonly RecoveryRecord[]) => readonly RecoveryRecord[],
  ): Promise<readonly RecoveryRecord[]>;
}
export interface RecoveryCodec<T> {
  encode(draft: {
    kind: RecoveryRecord['kind'];
    originals: readonly T[];
    candidates: readonly T[];
  }): unknown;
  decode(payload: unknown): unknown;
}
export interface RecoveryOptions<T> {
  readonly scope: RecoveryScope;
  readonly store: RecoveryStore;
  readonly receipts: ReceiptPort<T>;
  readonly durability?: 'required';
  readonly codec?: RecoveryCodec<T>;
}
export interface RecoveryController<T> {
  list(): readonly RecoveryRecord[];
  reload(): Promise<void>;
  reconcile(recordId: string): Promise<MutationReceipt<T>>;
  close(recordId: string): Promise<MutationReceipt<T>>;
  reconcileAll(): Promise<readonly MutationReceipt<T>[]>;
  readDraft(recordId: string): unknown;
}
export interface ReadyEditor<T> extends EditorRuntime<T> {
  readonly recovery: RecoveryController<T>;
}
export type ReadyEditorOptions<T> = EditorOptions<T> & {
  identity: EntityIdentity<T>;
  recovery: RecoveryOptions<T>;
};

export function recoveryScopeKey(scope: RecoveryScope): string {
  const parts = [
    scope.application,
    scope.environment,
    scope.tenant,
    scope.user,
    scope.resource,
  ];
  if (parts.some((value) => typeof value !== 'string' || !value.trim()))
    throw configurationError('All recovery scope values are required.');
  return JSON.stringify(parts);
}

export function createMemoryRecoveryStore(): RecoveryStore {
  const entries = new Map<string, readonly RecoveryRecord[]>();
  return {
    async transact(scope, change) {
      const key = recoveryScopeKey(scope);
      const result = change(structuredClone(entries.get(key) ?? []));
      entries.set(key, structuredClone(result));
      return result;
    },
  };
}

function validKey(value: unknown) {
  return (
    typeof value === 'string' ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}
function validate(records: readonly RecoveryRecord[]) {
  if (
    !Array.isArray(records) ||
    records.some(
      (record) =>
        record?.schemaVersion !== 1 ||
        !Number.isSafeInteger(record.storeVersion) ||
        record.storeVersion < 1 ||
        !Number.isFinite(record.createdAt) ||
        !Number.isFinite(record.updatedAt) ||
        (record.leaseUntil !== undefined &&
          !Number.isFinite(record.leaseUntil)) ||
        typeof record.recordId !== 'string' ||
        !record.recordId ||
        typeof record.operationId !== 'string' ||
        !record.operationId ||
        typeof record.clientMutationId !== 'string' ||
        !record.clientMutationId ||
        !['prepared', 'uncertain', 'confirmed'].includes(record.state) ||
        !['create', 'update', 'remove', 'updateMany'].includes(record.kind) ||
        typeof record.atomic !== 'boolean' ||
        (record.atomic && record.kind !== 'updateMany') ||
        !Array.isArray(record.keys) ||
        !record.keys.every(validKey) ||
        (record.versions !== undefined &&
          (!Array.isArray(record.versions) ||
            record.versions.length !== record.keys.length ||
            !record.versions.every(validKey))) ||
        (record.kind === 'create'
          ? record.keys.length !== 0
          : record.atomic
            ? record.keys.length === 0
            : record.keys.length !== 1) ||
        new Set(record.keys).size !== record.keys.length,
    ) ||
    new Set(records.map((record) => record.recordId)).size !== records.length
  )
    throw configurationError('Unsupported or damaged recovery data.');
}
function protect(
  records: readonly RecoveryRecord[],
  keys: readonly (EntityKey | undefined)[],
) {
  const targets = new Set(keys);
  if (
    records.some((record) =>
      record.kind === 'create'
        ? targets.has(undefined)
        : record.keys.some((key) => targets.has(key)),
    )
  )
    throw editorError(
      'reconciliation',
      'reconciliation-required',
      'Check the previous write before continuing.',
    );
}
function validReceipt<T>(
  record: RecoveryRecord,
  result: MutationReceipt<T>,
  { identity, versioning, fields }: ReadyEditorOptions<T>,
) {
  if (result.status !== 'committed') return result.status === 'not-committed';
  const keys = new Set(record.keys);
  if (result.items.length !== (record.kind === 'create' ? 1 : keys.size))
    return false;
  return result.items.every(({ key, outcome, current }) => {
    if (versioning) {
      const saved =
        'version' in outcome
          ? outcome.version
          : versioning.getVersion(outcome.entity);
      const now =
        current.kind === 'present'
          ? versioning.getVersion(current.entity)
          : current.kind === 'absent'
            ? current.version
            : undefined;
      if (now === undefined || !validKey(saved) || !validKey(now)) return false;
      const order = versioning.compare(now, saved);
      const base = record.versions?.[record.keys.indexOf(key)];
      if (
        base !== undefined &&
        !['equal', 'newer'].includes(versioning.compare(saved, base))
      )
        return false;
      if (
        order === 'equal' &&
        'entity' in outcome &&
        current.kind === 'present'
      ) {
        const same =
          versioning.equals?.(current.entity, outcome.entity) ??
          fields.every((field) =>
            (field.equals ?? Object.is)(
              field.read(current.entity),
              field.read(outcome.entity),
            ),
          );
        if (!same) return false;
      }
      if (
        order !== 'newer' &&
        (order !== 'equal' ||
          'entity' in outcome !== (current.kind === 'present'))
      )
        return false;
    }
    return (
      validKey(key) &&
      (record.kind === 'create' || keys.delete(key)) &&
      outcome.ok === true &&
      (record.kind === 'remove'
        ? 'version' in outcome && validKey(outcome.version)
        : 'entity' in outcome && identity(outcome.entity) === key) &&
      (current.kind === 'present'
        ? identity(current.entity) === key
        : current.kind === 'absent' && current.authoritative === true)
    );
  });
}

/** Load outstanding operations before exposing an editor that can dispatch writes. */
export async function createReadyEditor<T>(
  options: ReadyEditorOptions<T>,
): Promise<ReadyEditor<T>> {
  const { store, codec, receipts } = options.recovery;
  const scope = Object.freeze({ ...options.recovery.scope });
  recoveryScopeKey(scope);
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const active = new Set<string>();
  let records: readonly RecoveryRecord[] = [];
  const run = async (
    change: (values: readonly RecoveryRecord[]) => readonly RecoveryRecord[],
  ) => {
    const result = await store.transact(scope, (values) => {
      validate(values);
      return change(values);
    });
    validate(result);
    records = result;
  };
  const reload = async () => {
    signal.throwIfAborted();
    await run((values) => values);
  };
  await reload();

  const journal: MutationJournal<T> = {
    guard(keys) {
      protect(records, keys);
    },
    async prepare(pending, originals, candidates, cancel) {
      const first = pending[0]!;
      const atomic =
        first.kind === 'updateMany' &&
        options.batchPersistence?.atomicity === 'atomic';
      const now = Date.now();
      const entries = (atomic ? [pending] : pending.map((item) => [item])).map(
        (group, index): RecoveryRecord => {
          const before = atomic ? originals : originals.slice(index, index + 1);
          const after = atomic
            ? candidates
            : candidates.slice(index, index + 1);
          return {
            schemaVersion: 1,
            recordId: identifier(),
            kind: first.kind,
            operationId: first.operationId,
            clientMutationId: first.clientMutationId,
            atomic,
            keys: group.flatMap((item) =>
              item.entityKey === undefined ? [] : [item.entityKey],
            ),
            ...(options.versioning && {
              versions: before.map((entity) =>
                options.versioning!.getVersion(entity),
              ),
            }),
            ...(codec && {
              payload: codec.encode({
                kind: first.kind,
                originals: before,
                candidates: after,
              }),
            }),
            state: 'prepared',
            createdAt: now,
            updatedAt: now,
            storeVersion: 1,
          };
        },
      );
      validate(entries);
      try {
        await run((values) => {
          cancel.throwIfAborted();
          records = values;
          protect(
            values,
            pending.map((item) => item.entityKey),
          );
          return [...values, ...entries];
        });
      } catch (cause) {
        if (cancel.aborted) return;
        throw (
          recoveryFailure(cause) ??
          editorError(
            'reconciliation',
            'recovery-storage-failed',
            'The operation could not be stored. Check storage access before retrying.',
            cause,
          )
        );
      }
      active.add(first.operationId);
    },
    async finish(operationId, uncertainties) {
      if (!active.delete(operationId)) return;
      const pending = new Set(uncertainties.map((item) => item.entityKey));
      try {
        await run((values) =>
          values.flatMap((record) => {
            if (
              record.operationId !== operationId ||
              record.state === 'confirmed'
            )
              return [record];
            const keep =
              record.kind === 'create'
                ? pending.has(undefined)
                : record.keys.some((key) => pending.has(key));
            return keep
              ? [
                  {
                    ...record,
                    state: 'uncertain' as const,
                    updatedAt: Date.now(),
                    storeVersion: record.storeVersion + 1,
                  },
                ]
              : [];
          }),
        );
      } catch (cause) {
        try {
          options.logger?.log('warn', 'recovery-storage-failed', { cause });
        } catch {
          /* Preserve the server result. */
        }
      }
    },
  };
  const runtime = createRuntime(options, journal);
  const find = (id: string) => records.find((record) => record.recordId === id);
  const reconcile = async (
    id: string,
    close = false,
  ): Promise<MutationReceipt<T>> => {
    signal.throwIfAborted();
    let claim: RecoveryRecord | undefined;
    const time = Date.now();
    await run((values) =>
      values.map((record) => {
        if (
          record.recordId !== id ||
          active.has(record.operationId) ||
          (record.leaseUntil ?? 0) > time
        )
          return record;
        claim = {
          ...record,
          storeVersion: record.storeVersion + 1,
          leaseUntil: time + 30000,
          updatedAt: time,
        };
        return claim;
      }),
    );
    if (!claim) return { status: 'pending' };
    const owned = claim;
    const query = {
      clientMutationId: owned.clientMutationId,
      atomic: owned.atomic,
      ...(!owned.atomic &&
        owned.keys.length > 0 && { entityKey: owned.keys[0]! }),
    };
    let completed = false;
    try {
      signal.throwIfAborted();
      const result =
        close && receipts.close
          ? await receipts.close(query, { signal })
          : await receipts.lookup(query, { signal });
      signal.throwIfAborted();
      if (!validReceipt(owned, result, options))
        return { status: result.status === 'pending' ? 'pending' : 'unknown' };
      let retained = false;
      await run((values) =>
        values.map((record) => {
          if (
            record.recordId !== id ||
            record.storeVersion !== owned.storeVersion
          )
            return record;
          retained = true;
          return {
            ...record,
            state: 'confirmed' as const,
            updatedAt: Date.now(),
          };
        }),
      );
      if (!retained) return { status: 'pending' };
      signal.throwIfAborted();
      await journal.resolve!(owned.operationId, owned.keys, result);
      completed = true;
      return result;
    } finally {
      await run((values) =>
        values.flatMap((record) => {
          if (
            record.recordId !== id ||
            record.storeVersion !== owned.storeVersion
          )
            return [record];
          if (completed) return [];
          return [
            { ...record, leaseUntil: 0, storeVersion: record.storeVersion + 1 },
          ];
        }),
      );
    }
  };
  const recovery: RecoveryController<T> = {
    list: () => structuredClone(records),
    reload,
    reconcile,
    close: (id) => {
      if (!receipts.close)
        throw configurationError(
          'The receipt service does not support closing writes.',
        );
      return reconcile(id, true);
    },
    async reconcileAll() {
      await reload();
      const results: MutationReceipt<T>[] = [];
      for (const record of records)
        results.push(await reconcile(record.recordId));
      return results;
    },
    readDraft(id) {
      const record = find(id);
      return record && 'payload' in record
        ? codec?.decode(structuredClone(record.payload))
        : undefined;
    },
  };
  return {
    ...runtime,
    recovery,
    destroy() {
      lifetime.abort(destroyedError());
      return runtime.destroy();
    },
  };
}
