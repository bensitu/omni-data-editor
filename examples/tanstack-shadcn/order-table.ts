import type { EditorRuntime, HostConnection } from '@omnidataeditor/core';
import type { MutationReflectionCapability } from '@omnidataeditor/dom';
import type { RowSelectionState, Updater } from '@tanstack/react-table';
import type { Order } from '../shared/orders.js';

export const orderRowId = (order: Order) => `${typeof order.id}:${order.id}`;

interface Snapshot {
  orders: Order[];
  selection: RowSelectionState;
}

export class OrderTable {
  private snapshot: Snapshot;
  private readonly listeners = new Set<() => void>();

  constructor(orders: Order[]) {
    this.snapshot = { orders, selection: {} };
  }

  readonly getSnapshot = () => this.snapshot;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private publish(snapshot: Snapshot) {
    this.snapshot = snapshot;
    for (const listener of this.listeners) listener();
  }

  readonly select = (update: Updater<RowSelectionState>) => {
    const selection =
      typeof update === 'function' ? update(this.snapshot.selection) : update;
    this.publish({ ...this.snapshot, selection });
  };

  reload(orders: Order[], editor: EditorRuntime<Order> | null) {
    const previous = new Map(
      this.snapshot.orders.map((order) => [order.id, order.revision]),
    );
    const selection: RowSelectionState = {};
    for (const order of orders) {
      const id = orderRowId(order);
      if (this.snapshot.selection[id]) selection[id] = true;
    }
    this.publish({ orders, selection });
    for (const order of orders) {
      if (previous.get(order.id) !== order.revision)
        editor?.notifyExternalEntity(order);
      previous.delete(order.id);
    }
    for (const id of previous.keys()) editor?.notifyExternalRemoval(id);
  }

  connect(): HostConnection<Order> {
    let attached = true;
    const replace = (
      changes: ReadonlyMap<string, Order | null>,
      added?: Order,
    ) => {
      if (!attached) throw new Error('The order table is disconnected.');
      const remaining = new Set(changes.keys());
      const orders: Order[] = [];
      const identities = new Set<string>();
      const selection: RowSelectionState = {};
      const append = (order: Order, selected: boolean) => {
        const id = orderRowId(order);
        if (identities.has(id))
          throw new Error('Order identifiers must be unique.');
        identities.add(id);
        orders.push(order);
        if (selected) selection[id] = true;
      };
      for (const order of this.snapshot.orders) {
        const next = changes.get(order.id);
        remaining.delete(order.id);
        if (next !== null)
          append(next ?? order, !!this.snapshot.selection[orderRowId(order)]);
      }
      if (remaining.size) throw new Error('The order is no longer loaded.');
      if (added) append(added, false);
      this.publish({ orders, selection });
    };
    const reflection: MutationReflectionCapability<Order> = {
      async reflectCreate(order) {
        replace(new Map(), order);
      },
      async reflectUpdate(previous, current) {
        replace(new Map([[previous.id, current]]));
      },
      async reflectRemove(order) {
        replace(new Map([[order.id, null]]));
      },
      async reflectMany(updates) {
        const changes = new Map(
          updates.map(({ previous, current }) => [previous.id, current]),
        );
        if (changes.size !== updates.length)
          throw new Error('An order can only be updated once per batch.');
        replace(changes);
      },
    };
    return {
      capabilities: { reflection },
      resolveEntity: (target) => {
        if (!attached) return null;
        const id =
          typeof target === 'object' && target && 'id' in target
            ? target.id
            : target;
        const entity = this.snapshot.orders.find((order) => order.id === id);
        return entity ? { key: entity.id, entity } : null;
      },
      detach() {
        attached = false;
      },
    };
  }
}
