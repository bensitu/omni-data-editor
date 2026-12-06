import {
  configurationError,
  editorError,
  type EntityIdentity,
  type EntityKey,
  type HostConnection,
} from '@omnidataeditor/core';
import {
  browserFocus,
  browserViewport,
  type HostEntityRef,
  type PresentationCapabilities,
} from '@omnidataeditor/dom';
import { rowKey, sameData, type BootstrapTableRows } from './rows.js';

/** The jQuery operations used on a single initialized table. */
export interface BootstrapTableHandle {
  readonly length: number;
  readonly [index: number]: HTMLElement;
  data(key: string): unknown;
  bootstrapTable(method: string, ...args: unknown[]): unknown;
  on(events: string, listener: () => void): unknown;
  off(events: string, listener?: () => void): unknown;
}

export interface BootstrapTableHostOptions<
  T extends object,
  R extends object = T,
> {
  /** The business key must match the table's uniqueId value and type. */
  readonly identity: EntityIdentity<T>;
  /** Converts between independent business records and display rows. */
  readonly rows?: BootstrapTableRows<T, R>;
  /** Require, disable or automatically detect checkbox or radio selection. */
  readonly selection?: boolean;
  /** A window can unload records without deleting them from the data source. */
  readonly dataScope?: 'complete' | 'window';
  readonly onExternalEntity?: (entity: T) => void;
  readonly onExternalRemoval?: (key: EntityKey) => void;
  /** Return the visible element reserved for editing this record and field. */
  readonly resolveFieldAnchor?: (
    entity: T,
    fieldId: string,
  ) => HTMLElement | null;
}

export interface BootstrapTableConnection<T> extends HostConnection<T> {
  readonly capabilities: PresentationCapabilities<T>;
  /** Synchronize independent record snapshots after a change without a redraw. */
  refresh(): void;
}

interface TableColumn {
  field: string | number;
  checkbox?: boolean;
  radio?: boolean;
}
interface TableOptions {
  uniqueId?: string;
  sidePagination: string;
  sortStable: boolean;
  columns: TableColumn[][];
}
interface Entry<T, R> {
  entity: T;
  row: R;
}
let nextConnection = 0;

/** Connect a client-side Bootstrap Table without taking ownership of the widget. */
export function bootstrapTableHost<T extends object, R extends object = T>(
  table: BootstrapTableHandle,
  options: BootstrapTableHostOptions<T, R>,
): BootstrapTableConnection<T> {
  const element = table[0];
  if (
    table.length !== 1 ||
    !(element instanceof HTMLTableElement) ||
    typeof table.bootstrapTable !== 'function'
  )
    throw configurationError('Pass one initialized Bootstrap Table element.');
  const instance = table.data('bootstrap.table');
  if (!instance)
    throw configurationError(
      'Initialize Bootstrap Table before connecting the editor.',
    );
  const config = table.bootstrapTable('getOptions') as TableOptions;
  const { uniqueId } = config;
  if (
    typeof uniqueId !== 'string' ||
    !uniqueId ||
    config.sidePagination === 'server'
  )
    throw configurationError(
      'Bootstrap Table requires a uniqueId field and client-side pagination.',
    );
  const selectionColumn = config.columns
    .flat()
    .find((column) => column.checkbox || column.radio);
  const selectionField = selectionColumn && String(selectionColumn.field);
  if (selectionField === uniqueId)
    throw configurationError(
      'The selection column must use a separate field from uniqueId.',
    );
  if (options.selection && !selectionColumn)
    throw editorError(
      'capability',
      'selection-unavailable',
      'Configure a checkbox or radio column to enable selection.',
    );

  const namespace = `.omnidataeditor${++nextConnection}`;
  let entries = new Map<EntityKey, Entry<T, R>>();
  let rowKeys = new WeakMap<object, EntityKey>();
  let renderedKeys = new WeakMap<HTMLTableRowElement, EntityKey>();
  let selectionKeys = new Set<EntityKey>();
  const selectionListeners = new Set<() => void>();
  let detached = false;
  let writing = false;
  let restoringVisibility = false;
  let hidden = new Set<EntityKey>();
  const deferredHidden = new Set<EntityKey>();

  const detach = () => {
    if (detached) return;
    detached = true;
    table.off(namespace);
    entries.clear();
    hidden.clear();
    deferredHidden.clear();
    selectionListeners.clear();
    selectionKeys.clear();
    rowKeys = new WeakMap();
    renderedKeys = new WeakMap();
  };
  const ensure = () => {
    if (detached || table.data('bootstrap.table') !== instance) {
      detach();
      throw editorError(
        'host',
        'host-detached',
        'The Bootstrap Table connection is detached.',
      );
    }
  };
  const project = (row: R): T => {
    const copy = structuredClone(row);
    if (selectionField !== undefined)
      Reflect.deleteProperty(copy, selectionField);
    if (config.sortStable) Reflect.deleteProperty(copy, '_position');
    const entity = options.rows
      ? options.rows.toEntity(copy)
      : (copy as unknown as T);
    if (options.identity(entity) !== rowKey(row, uniqueId))
      throw configurationError(
        'The Bootstrap Table uniqueId must match the editor identity.',
      );
    return entity;
  };
  const displayRow = (entity: T, previous?: R): R => {
    const row = structuredClone(
      options.rows ? options.rows.fromEntity(entity) : (entity as unknown as R),
    );
    if (rowKey(row, uniqueId) !== options.identity(entity))
      throw configurationError(
        'The canonical record must preserve the Bootstrap Table uniqueId.',
      );
    if (selectionField !== undefined)
      Reflect.set(
        row,
        selectionField,
        previous ? Reflect.get(previous, selectionField) === true : false,
      );
    if (config.sortStable && previous && Object.hasOwn(previous, '_position'))
      Reflect.set(row, '_position', Reflect.get(previous, '_position'));
    return row;
  };
  const allRows = () =>
    table.bootstrapTable('getData', {
      unfiltered: true,
      includeHiddenRows: true,
    }) as R[];
  const viewRows = () => table.bootstrapTable('getData') as R[];
  const bindRenderedRows = () => {
    const rows = viewRows();
    const keys = new WeakMap<HTMLTableRowElement, EntityKey>();
    for (const tr of element.querySelectorAll<HTMLTableRowElement>(
      ':scope > tbody > tr[data-index]',
    )) {
      const row = rows[Number(tr.dataset.index)];
      if (row) {
        const key = rowKey(row, uniqueId);
        if (tr.dataset.uniqueid === String(key)) keys.set(tr, key);
      }
    }
    renderedKeys = keys;
  };
  const ref = (key: EntityKey | undefined): HostEntityRef<T> | null => {
    const entry = key === undefined ? undefined : entries.get(key);
    return key !== undefined && entry ? { key, entity: entry.entity } : null;
  };
  const getSelected = () => {
    ensure();
    return (table.bootstrapTable('getSelections') as R[]).flatMap((row) => {
      const selected = ref(rowKeys.get(row));
      return selected ? [selected] : [];
    });
  };
  const selectedKeys = () => new Set(getSelected().map(({ key }) => key));
  const notifySelection = () => {
    if (!selectionListeners.size || writing || restoringVisibility) return;
    const next = selectedKeys();
    if (
      next.size === selectionKeys.size &&
      [...next].every((key) => selectionKeys.has(key))
    )
      return;
    selectionKeys = next;
    for (const listener of [...selectionListeners]) listener();
  };
  const duplicate = () =>
    editorError(
      'host',
      'duplicate-entity-key',
      'Bootstrap Table row identities must be unique.',
    );
  const missing = () =>
    editorError(
      'host',
      'entity-not-found',
      'The record is not present in Bootstrap Table.',
    );
  const syncHiddenRows = () => {
    const indices = new Map(
      viewRows().map((row, index) => [rowKey(row, uniqueId), index]),
    );
    // Bootstrap Table reports hidden rows only within the current filter.
    for (const key of hidden)
      if (!indices.has(key) && entries.has(key)) deferredHidden.add(key);
    hidden = new Set(
      (table.bootstrapTable('getHiddenRows') as R[]).map((row) =>
        rowKey(row, uniqueId),
      ),
    );
    restoringVisibility = true;
    try {
      for (const key of deferredHidden) {
        const index = indices.get(key);
        if (index === undefined && entries.has(key)) continue;
        deferredHidden.delete(key);
        if (index !== undefined && !hidden.has(key)) {
          hidden.add(key);
          table.bootstrapTable('hideRow', { index });
        }
      }
    } finally {
      restoringVisibility = false;
    }
  };
  const rebuild = (
    notify: boolean,
    expected = new Map<EntityKey, T | null>(),
  ) => {
    ensure();
    const next = new Map<EntityKey, Entry<T, R>>();
    const nextRowKeys = new WeakMap<object, EntityKey>();
    for (const row of allRows()) {
      const key = rowKey(row, uniqueId);
      if (next.has(key)) throw duplicate();
      const entity = project(row);
      next.set(key, { row, entity });
      nextRowKeys.set(row, key);
    }
    const previous = entries;
    entries = next;
    rowKeys = nextRowKeys;
    syncHiddenRows();
    if (!notify) return;
    for (const [key, { entity }] of next) {
      if (
        !sameData(previous.get(key)?.entity, entity) &&
        !sameData(expected.get(key), entity)
      )
        options.onExternalEntity?.(entity);
    }
    if (options.dataScope !== 'window')
      for (const key of previous.keys())
        if (!next.has(key) && expected.get(key) !== null)
          options.onExternalRemoval?.(key);
    notifySelection();
  };
  const refresh = () => {
    ensure();
    if (!writing && !restoringVisibility) rebuild(true);
  };
  const resolve = (target: unknown): HostEntityRef<T> | null => {
    ensure();
    if (typeof target === 'string' || typeof target === 'number')
      return ref(target);
    if (target instanceof Element) {
      const tr = target.closest<HTMLTableRowElement>('tbody > tr[data-index]');
      if (!tr || !element.contains(tr) || target.closest('table') !== element)
        return null;
      return ref(renderedKeys.get(tr));
    }
    if (!target || typeof target !== 'object') return null;
    return ref(rowKeys.get(target) ?? options.identity(target as T));
  };

  const write = (expected: Map<EntityKey, T | null>, apply: () => void) => {
    writing = true;
    try {
      apply();
    } finally {
      writing = false;
      rebuild(true, expected);
    }
    for (const [key, entity] of expected) {
      if (
        entity === null
          ? entries.has(key)
          : !sameData(entries.get(key)?.entity, entity)
      )
        throw editorError(
          'host',
          'reflection-failed',
          'Bootstrap Table did not apply the canonical record.',
        );
    }
  };
  const updateMany = async (
    updates: readonly { previous: T; current: T }[],
  ) => {
    ensure();
    if (!updates.length) return;
    refresh();
    const replacements = new Map<EntityKey, R>();
    const expected = new Map<EntityKey, T | null>();
    const destinations = new Set<EntityKey>();
    let reload = false;
    for (const { previous, current } of updates) {
      const source = options.identity(previous),
        destination = options.identity(current);
      const entry = entries.get(source);
      if (!entry) throw missing();
      if (replacements.has(source) || destinations.has(destination))
        throw duplicate();
      replacements.set(source, displayRow(current, entry.row));
      destinations.add(destination);
      expected.set(source, null);
      if (
        source !== destination ||
        table.bootstrapTable('getRowByUniqueId', source) !== entry.row
      )
        reload = true;
    }
    for (const { current } of updates) {
      const key = options.identity(current);
      if (entries.has(key) && !replacements.has(key)) throw duplicate();
      expected.set(key, current);
    }
    const hiddenDestinations = updates
      .filter(
        ({ previous }) =>
          hidden.has(options.identity(previous)) ||
          deferredHidden.has(options.identity(previous)),
      )
      .map(({ current }) => options.identity(current));
    write(expected, () => {
      for (const key of replacements.keys()) {
        hidden.delete(key);
        deferredHidden.delete(key);
      }
      for (const key of hiddenDestinations) deferredHidden.add(key);
      if (reload)
        table.bootstrapTable(
          'load',
          allRows().map(
            (row) => replacements.get(rowKey(row, uniqueId)) ?? row,
          ),
        );
      else
        table.bootstrapTable(
          'updateByUniqueId',
          Array.from(replacements, ([id, row]) => ({ id, row, replace: true })),
        );
    });
  };

  rebuild(false);
  bindRenderedRows();
  const onRowsRendered = () => {
    if (table.data('bootstrap.table') !== instance) detach();
    else bindRenderedRows();
  };
  const onDraw = () => {
    onRowsRendered();
    if (!detached && !writing && !restoringVisibility) rebuild(true);
  };
  table.on(`post-body.bs.table${namespace}`, onDraw);
  table.on(`virtual-scroll.bs.table${namespace}`, onRowsRendered);
  table.on(`refresh-options.bs.table${namespace}`, detach);
  const hasSelection = selectionColumn && options.selection !== false;
  if (hasSelection)
    table.on(
      [
        'check',
        'uncheck',
        'check-all',
        'uncheck-all',
        'check-some',
        'uncheck-some',
      ]
        .map((event) => `${event}.bs.table${namespace}`)
        .join(' '),
      notifySelection,
    );
  const capabilities: PresentationCapabilities<T> = {
    binding: { resolve },
    reflection: {
      reflectMany: updateMany,
      reflectUpdate: (previous, current) => updateMany([{ previous, current }]),
      async reflectCreate(entity) {
        refresh();
        const key = options.identity(entity);
        if (entries.has(key)) throw duplicate();
        const row = displayRow(entity);
        write(new Map([[key, entity]]), () => {
          table.bootstrapTable('append', [row]);
        });
      },
      async reflectRemove(entity) {
        refresh();
        const key = options.identity(entity),
          entry = entries.get(key);
        if (!entry) throw missing();
        write(new Map([[key, null]]), () => {
          if (table.bootstrapTable('getRowByUniqueId', key) === entry.row)
            table.bootstrapTable('removeByUniqueId', key);
          else
            table.bootstrapTable(
              'load',
              allRows().filter((row) => row !== entry.row),
            );
        });
      },
    },
    focus: browserFocus(),
    viewport: browserViewport(),
    ...(options.resolveFieldAnchor
      ? {
          anchor: {
            resolveFieldAnchor(entity: T, fieldId: string) {
              ensure();
              const anchor = options.resolveFieldAnchor!(entity, fieldId);
              return anchor?.isConnected &&
                anchor.getClientRects().length &&
                resolve(anchor)?.key === options.identity(entity)
                ? anchor
                : null;
            },
          },
        }
      : {}),
    ...(hasSelection
      ? {
          selection: {
            getSelected,
            subscribeSelection(listener: () => void) {
              ensure();
              if (!selectionListeners.size) selectionKeys = selectedKeys();
              selectionListeners.add(listener);
              return () => {
                selectionListeners.delete(listener);
              };
            },
          },
        }
      : {}),
  };
  return { capabilities, resolveEntity: resolve, refresh, detach };
}
