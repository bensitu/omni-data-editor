import { expect, it, vi } from 'vitest';
import { createEditor, numericVersion, textField } from '../src/index.js';

type Item = { id: number; name: string; revision: number };
const first = { id: 1, name: 'Initial', revision: 1 };
const latest = { id: 1, name: 'Latest', revision: 3 };
const options = {
  fields: [textField<Item>('name')],
  identity: (item: Item) => item.id,
  versioning: numericVersion<Item>((item) => item.revision),
};

it('requires a fresh removal decision when reconciliation finds a new revision', async () => {
  const remove = vi
    .fn()
    .mockResolvedValueOnce({
      ok: false,
      kind: 'transport',
      retryable: true,
      certainty: 'unknown',
    })
    .mockResolvedValueOnce({ ok: true, version: 4 });
  const editor = createEditor<Item>({
    ...options,
    persistence: { remove },
    reconciliation: {
      reconcile: async () => ({ kind: 'present', entity: latest }),
    },
  });
  expect((await editor.remove(first)).status).toBe('uncertain');
  expect(await editor.remove(first)).toEqual({
    status: 'conflict',
    entityKey: 1,
  });
  expect(remove).toHaveBeenCalledOnce();
  expect((await editor.remove(latest)).status).toBe('removed');
  expect(remove.mock.calls[1]![1].clientMutationId).not.toBe(
    remove.mock.calls[0]![1].clientMutationId,
  );
});

it('orders batch responses independently and retains deletion versions', async () => {
  const reflectMany = vi.fn();
  const editor = createEditor<Item>({
    ...options,
    batchPersistence: {
      async updateMany({ changes }) {
        editor.notifyExternalEntity(latest);
        return {
          atomicity: 'non-atomic',
          items: changes.entities.map(({ key, candidate }) => ({
            key,
            outcome: { ok: true, entity: { ...candidate, revision: 2 } },
          })),
        };
      },
    },
  });
  editor.attach({ capabilities: { reflection: { reflectMany } }, detach() {} });
  const session = editor.editMany([first, { ...first, id: 2 }]);
  session.set('name', 'Edited');
  expect(await session.submit()).toMatchObject({
    status: 'batch',
    reflections: [
      { key: 1, reflection: { reason: 'stale-version' } },
      { key: 2, reflection: { status: 'applied' } },
    ],
  });
  expect(reflectMany.mock.calls[0]?.[0]).toHaveLength(1);
  editor.notifyExternalRemoval(1, { source: 'orders', version: 4 });
  editor.notifyExternalEntity(latest);
  expect(() => editor.edit(first)).toThrow(/removed/);
  expect(editor.edit({ ...first, revision: 5 }).snapshot().draft).toMatchObject(
    { candidate: { revision: 5 } },
  );
});

it('repairs a host that finished a write after an external update', async () => {
  const rows: Item[] = [];
  const editor = createEditor<Item>({
    ...options,
    persistence: {
      async update({ candidate }) {
        return { ok: true, entity: { ...candidate, revision: 2 } };
      },
    },
  });
  editor.attach({
    capabilities: {
      reflection: {
        async reflectUpdate(_previous: Item, current: Item) {
          if (current.revision === 2) editor.notifyExternalEntity(latest);
          rows.push(current);
        },
      },
    },
    detach() {},
  });
  await editor.edit(first).submit();
  expect(rows.map((item) => item.revision)).toEqual([2, 3]);
  expect(editor.edit(first).snapshot().draft).toMatchObject({
    candidate: latest,
  });
});

it('requires reconciliation for contradictory data at the same version', async () => {
  const update = vi.fn();
  const editor = createEditor<Item>({ ...options, persistence: { update } });
  const mismatch = vi.fn();
  editor.on('entity:version-mismatch', mismatch);
  const session = editor.edit(first);
  editor.notifyExternalEntity({ ...first, name: 'Other' });
  expect(mismatch).toHaveBeenCalledWith({
    entityKey: 1,
    incomingVersion: 1,
    currentVersion: 1,
  });
  expect(await session.submit()).toMatchObject({ status: 'failed' });
  expect(update).not.toHaveBeenCalled();
  editor.notifyExternalEntity(latest);
  expect(session.snapshot().conflict).toMatchObject({ remote: latest });
});
