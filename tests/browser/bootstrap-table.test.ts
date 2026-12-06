import $ from 'jquery';
import 'bootstrap-table';
import { expect, it, vi } from 'vitest';
import { bootstrapTableHost } from '@omnidataeditor/host-bootstrap-table';
import { hostContract, type Entity } from '../host-contract/suite.js';

type Row = {
  id: string | number;
  name: string;
  obsolete?: boolean;
  selected?: boolean;
};

function orders(data: Row[]) {
  const element = document.createElement('table');
  document.body.append(element);
  const table = $(element);
  table.bootstrapTable({
    uniqueId: 'id',
    maintainMetaData: true,
    data,
    columns: [
      { field: 'selected', checkbox: true },
      { field: 'name', title: 'Name', sortable: true },
    ],
  });
  return {
    element,
    table,
    rows: () =>
      table.bootstrapTable('getData', {
        unfiltered: true,
        includeHiddenRows: true,
      }) as Row[],
    dispose() {
      table.bootstrapTable('destroy');
      element.remove();
    },
  };
}

hostContract('Bootstrap Table', async (notify) => {
  const grid = orders([
    { id: 1, name: 'Ada', obsolete: true },
    { id: 2, name: 'Grace' },
  ]);
  const connection = bootstrapTableHost(grid.table, {
    identity: (entity: Entity) => entity.id,
    onExternalEntity: notify,
    resolveFieldAnchor: (entity, field) => {
      const rows = grid.table.bootstrapTable('getData') as Row[];
      const index = rows.findIndex((row) => row.id === entity.id);
      return field === 'name'
        ? grid.element.querySelector(
            `tbody tr[data-index="${index}"] td:last-child`,
          )
        : null;
    },
  });
  return {
    connection,
    data: (key) => connection.resolveEntity?.(key)?.entity,
    select: (key) => {
      grid.table.bootstrapTable('checkBy', { field: 'id', values: [key] });
    },
    async refresh(entity) {
      grid.table.bootstrapTable('updateByUniqueId', {
        id: entity.id,
        row: entity,
        replace: true,
      });
    },
    async reorder() {
      grid.table.bootstrapTable('sortBy', { field: 'name', sortOrder: 'desc' });
    },
    async dispose() {
      connection.detach();
      grid.dispose();
    },
  };
});

it('preserves typed identities, selections and hidden rows during complete replacements and key swaps', async () => {
  const grid = orders([
    { id: 1, name: 'Number', obsolete: true },
    { id: '1', name: 'Text' },
    { id: '01', name: 'Hidden' },
  ]);
  const notify = vi.fn();
  const host = bootstrapTableHost(grid.table, {
    identity: (row: Row) => row.id,
    onExternalEntity: notify,
  });
  const reflect = host.capabilities.reflection!;
  try {
    const originalCell = grid.element.querySelector('tbody tr td:last-child')!;
    const resolvingDuringSort = vi.fn(
      () => host.resolveEntity?.(originalCell)?.key,
    );
    grid.table.one('pre-body.bs.table', resolvingDuringSort);
    grid.table.bootstrapTable('sortBy', { field: 'name', sortOrder: 'desc' });
    expect(resolvingDuringSort.mock.results[0]?.value).toBe(1);
    expect(host.resolveEntity?.(originalCell)).toBeNull();
    grid.table.bootstrapTable('sortBy', { field: 'name', sortOrder: 'asc' });
    grid.table.bootstrapTable('checkBy', { field: 'id', values: [1] });
    const view = grid.table.bootstrapTable('getData') as Row[];
    grid.table.bootstrapTable('hideRow', {
      index: view.findIndex(({ id }) => id === '01'),
    });
    const previous = grid.rows();
    const number = Object.freeze({ id: '1', name: 'From number' });
    await reflect.reflectMany!([
      { previous: previous[0]!, current: number },
      { previous: previous[1]!, current: { id: 1, name: 'From text' } },
      { previous: previous[2]!, current: { id: '01', name: 'Still hidden' } },
    ]);
    expect(host.resolveEntity?.('1')?.entity).toEqual(number);
    expect(host.resolveEntity?.(1)?.entity.name).toBe('From text');
    expect(host.capabilities.selection!.getSelected()).toEqual([
      { key: '1', entity: number },
    ]);
    expect(grid.table.bootstrapTable('getHiddenRows')).toMatchObject([
      { id: '01', name: 'Still hidden' },
    ]);
    grid.table.bootstrapTable('filterBy', { name: 'From text' });
    await reflect.reflectUpdate(
      { id: '01', name: 'Still hidden' },
      { id: '01', name: 'Outside filter' },
    );
    grid.table.bootstrapTable('filterBy', {});
    expect(grid.table.bootstrapTable('getHiddenRows')).toMatchObject([
      { id: '01', name: 'Outside filter' },
    ]);
    await expect(
      reflect.reflectMany!([
        { previous: number, current: { id: 9, name: 'Changed' } },
        {
          previous: { id: 100, name: 'Missing' },
          current: { id: 8, name: 'Missing' },
        },
      ]),
    ).rejects.toThrow();
    expect(host.resolveEntity?.(9)).toBeNull();
    await reflect.reflectRemove(number);
    expect(host.resolveEntity?.(1)?.entity.name).toBe('From text');
    expect(notify).not.toHaveBeenCalled();
  } finally {
    host.detach();
    grid.dispose();
  }
});

it('notifies selection subscribers when the table removes a checked row', async () => {
  const grid = orders([
    { id: 1, name: 'One' },
    { id: 2, name: 'Two' },
  ]);
  const host = bootstrapTableHost(grid.table, {
    identity: (row: Row) => row.id,
  });
  const selection = host.capabilities.selection!;
  const observed = vi.fn(() => selection.getSelected().map(({ key }) => key));
  const unsubscribe = selection.subscribeSelection(observed);
  try {
    grid.table.bootstrapTable('check', 0);
    await host.capabilities.reflection!.reflectRemove({ id: 1, name: 'One' });
    expect(observed.mock.results.map(({ value }) => value)).toEqual([[1], []]);
  } finally {
    unsubscribe();
    host.detach();
    grid.dispose();
  }
});

it('distinguishes local redraws, external record changes and unloaded rows', async () => {
  const grid = orders([
    { id: 1, name: 'One' },
    { id: 2, name: 'Two' },
    { id: 3, name: 'Three' },
  ]);
  const changed = vi.fn(),
    removed = vi.fn(),
    drawn = vi.fn();
  const host = bootstrapTableHost(grid.table, {
    identity: (row: Row) => row.id,
    dataScope: 'window',
    onExternalEntity: changed,
    onExternalRemoval: removed,
  });
  try {
    grid.table.on('post-body.bs.table', drawn);
    const [one, two] = grid.rows();
    await host.capabilities.reflection!.reflectMany!([
      { previous: one!, current: { id: 1, name: 'New' } },
      { previous: two!, current: { id: 2, name: 'Updated' } },
    ]);
    expect(drawn).toHaveBeenCalledTimes(1);
    expect(changed).not.toHaveBeenCalled();
    grid.rows()[0]!.name = 'Remote';
    host.refresh();
    grid.table.bootstrapTable('load', [{ id: 1, name: 'Remote' }]);
    expect(changed.mock.calls).toEqual([[{ id: 1, name: 'Remote' }]]);
    expect(removed).not.toHaveBeenCalled();
    grid.table.bootstrapTable('destroy');
    expect(() => host.refresh()).toThrow(/detached/);
  } finally {
    host.detach();
    grid.dispose();
  }
});
