import { expect, it, vi } from 'vitest';
import { numericVersion, textField, type ReceiptPort } from '../src/index.js';
import {
  createMemoryRecoveryStore,
  createReadyEditor,
  type RecoveryStore,
} from '../src/recovery.js';

type Item = { id: number; name: string; revision: number };
const item = { id: 1, name: 'Private value', revision: 1 };
const scope = {
  application: 'shop',
  environment: 'test',
  tenant: 'retail',
  user: 'buyer',
  resource: 'orders',
};
const options = {
  identity: (row: Item) => row.id,
  fields: [textField<Item>('name')],
  versioning: numericVersion<Item>((row) => row.revision),
};
const receipts: ReceiptPort<Item> = {
  async lookup() {
    return { status: 'unknown' };
  },
};

it('retains the editable draft without dispatch when storage fails', async () => {
  const memory = createMemoryRecoveryStore();
  let available = true;
  const store: RecoveryStore = {
    async transact(scope, change) {
      if (!available) throw new Error('Storage unavailable');
      return memory.transact(scope, change);
    },
  };
  const update = vi.fn(async () => ({
    ok: true as const,
    entity: { ...item, name: 'Edited', revision: 2 },
  }));
  const editor = await createReadyEditor<Item>({
    ...options,
    persistence: { update },
    recovery: { store, scope, receipts },
  });
  const session = editor.edit(item);
  session.set('name', 'Edited');
  available = false;
  expect(await session.submit()).toMatchObject({
    status: 'failed',
    error: { code: 'recovery-storage-failed', recoverable: true },
  });
  expect(update).not.toHaveBeenCalled();
  expect(session.snapshot().draft).toMatchObject({
    candidate: { name: 'Edited' },
  });
  available = true;
  expect(await session.submit()).toMatchObject({ status: 'committed' });
  expect(update).toHaveBeenCalledOnce();
  expect(editor.recovery.list()).toEqual([]);
});

it('protects a pending creation across restarts and reflects the current entity without resending', async () => {
  const store = createMemoryRecoveryStore();
  const recovery = { store, scope, receipts };
  let prepared: unknown;
  const create = vi.fn(async () => {
    [prepared] = await store.transact(scope, (values) => values);
    throw new Error('Connection lost');
  });
  const editor = await createReadyEditor<Item>({
    ...options,
    persistence: { create },
    recovery,
  });
  expect(await editor.create({ initial: item }).submit()).toMatchObject({
    status: 'uncertain',
  });
  expect(prepared).toMatchObject({ kind: 'create', state: 'prepared' });
  expect(JSON.stringify(editor.recovery.list())).not.toContain(item.name);
  await editor.destroy();
  const current = { ...item, revision: 2, name: 'Revised' };
  const lookup = vi
    .fn<ReceiptPort<Item>['lookup']>()
    .mockResolvedValueOnce({ status: 'unknown' })
    .mockResolvedValue({
      status: 'committed',
      items: [
        {
          key: 1,
          outcome: { ok: true, entity: item },
          current: { kind: 'present', entity: current },
        },
      ],
    });
  const next = await createReadyEditor<Item>({
    ...options,
    persistence: { create },
    recovery: { ...recovery, receipts: { lookup } },
  });
  const reflectCreate = vi.fn();
  next.attach({ capabilities: { reflection: { reflectCreate } }, detach() {} });
  await next.recovery.reconcileAll();
  expect(() => next.create({ initial: item })).toThrow(/previous write/);
  await next.recovery.reconcileAll();
  expect(next.recovery.list()).toEqual([]);
  expect(reflectCreate).toHaveBeenCalledWith(current);
  expect(create).toHaveBeenCalledOnce();
});

it('confirms an atomic batch together without overwriting a newer host row', async () => {
  const store = createMemoryRecoveryStore();
  const rows = [item, { ...item, id: 2 }];
  const items = rows.map((row) => {
    const entity = { ...row, revision: 2, name: 'Saved' };
    return {
      key: row.id,
      outcome: { ok: true as const, entity },
      current: { kind: 'present' as const, entity },
    };
  });
  const lookup = vi
    .fn<ReceiptPort<Item>['lookup']>()
    .mockResolvedValueOnce({ status: 'committed', items: items.slice(0, 1) })
    .mockResolvedValue({ status: 'committed', items });
  const recovery = { store, scope, receipts: { lookup } };
  const editor = await createReadyEditor<Item>({
    ...options,
    recovery,
    batchPersistence: {
      atomicity: 'atomic',
      async updateMany() {
        throw new Error('Interrupted');
      },
    },
  });
  const session = editor.editMany(rows);
  session.set('name', 'Saved');
  await session.submit();
  await editor.destroy();
  const restored = await createReadyEditor<Item>({ ...options, recovery });
  const reflectUpdate = vi.fn();
  const latest = { ...item, revision: 3, name: 'Latest' };
  restored.attach({
    capabilities: { reflection: { reflectUpdate } },
    resolveEntity(key) {
      return key === 1
        ? { key: 1, entity: latest }
        : { key: 2, entity: rows[1]! };
    },
    detach() {},
  });
  expect(await restored.recovery.reconcileAll()).toEqual([
    { status: 'unknown' },
  ]);
  expect(restored.recovery.list()).toMatchObject([
    { atomic: true, keys: [1, 2] },
  ]);
  expect(reflectUpdate).not.toHaveBeenCalled();
  await restored.recovery.reconcileAll();
  expect(reflectUpdate).toHaveBeenCalledExactlyOnceWith(
    rows[1],
    items[1]!.outcome.entity,
  );
  expect(restored.recovery.list()).toEqual([]);
});

it('locks only unresolved batch targets until a definitive response arrives', async () => {
  const store = createMemoryRecoveryStore();
  const recovery = {
    store,
    scope,
    receipts: {
      ...receipts,
      async close() {
        return { status: 'not-committed' as const };
      },
    },
  };
  const editor = await createReadyEditor<Item>({
    ...options,
    recovery,
    batchPersistence: {
      async updateMany({ changes }) {
        return {
          atomicity: 'non-atomic',
          items: changes.entities.map(({ key, candidate }) => ({
            key,
            outcome:
              key === 1
                ? { ok: true, entity: { ...candidate, revision: 2 } }
                : {
                    ok: false,
                    kind: 'transport',
                    certainty: 'unknown',
                    retryable: true,
                  },
          })),
        };
      },
    },
  });
  const other = { ...item, id: 2 };
  const session = editor.editMany([item, other]);
  session.set('name', 'New');
  await session.submit();
  expect(editor.recovery.list().map((record) => record.keys)).toEqual([[2]]);
  editor.notifyExternalEntity({ ...other, revision: 2 });
  expect(() => editor.edit(other)).toThrow(/previous write/);
  editor.edit(item).cancel();
  await editor.recovery.close(editor.recovery.list()[0]!.recordId);
  expect(editor.edit(other).snapshot().draft).toMatchObject({
    candidate: { revision: 2 },
  });
});
