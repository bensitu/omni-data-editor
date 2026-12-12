import { expect, it, vi } from 'vitest';
import { textField } from '@omnidataeditor/core';
import { createReadyEditor } from '@omnidataeditor/core/recovery';
import { createIndexedDBRecoveryStore } from '@omnidataeditor/recovery-indexeddb';

it('serializes concurrent writes across connections and isolates recovery by account', async () => {
  const databaseName = crypto.randomUUID();
  const item = { id: 1, name: 'Original' };
  const update = vi.fn(async () => {
    throw new Error('Response lost');
  });
  const lookup = vi.fn(async () => ({ status: 'not-committed' as const }));
  const connect = (user: string) =>
    createReadyEditor<typeof item>({
      identity: (entity) => entity.id,
      fields: [textField('name')],
      persistence: { update },
      recovery: {
        store: createIndexedDBRecoveryStore({ databaseName }),
        scope: {
          application: 'shop',
          environment: 'test',
          tenant: 'retail',
          user,
          resource: 'orders',
        },
        receipts: { lookup },
      },
    });
  try {
    const [first, second] = await Promise.all([
      connect('buyer'),
      connect('buyer'),
    ]);
    const results = await Promise.all(
      [first, second].map((editor) => editor.edit(item).submit()),
    );
    expect(results.map((result) => result.status).sort()).toEqual([
      'failed',
      'uncertain',
    ]);
    expect(update).toHaveBeenCalledOnce();
    await Promise.all([first.destroy(), second.destroy()]);
    const other = await connect('manager');
    expect(other.recovery.list()).toEqual([]);
    const [left, right] = await Promise.all([
      connect('buyer'),
      connect('buyer'),
    ]);
    const [record] = left.recovery.list();
    expect(record).toMatchObject({ keys: [1], state: 'uncertain' });
    await Promise.all([
      left.recovery.reconcile(record!.recordId),
      right.recovery.reconcile(record!.recordId),
    ]);
    expect(lookup).toHaveBeenCalledOnce();
    await right.recovery.reload();
    expect(right.recovery.list()).toEqual([]);
    await Promise.all([other.destroy(), left.destroy(), right.destroy()]);
  } finally {
    indexedDB.deleteDatabase(databaseName);
  }
});
