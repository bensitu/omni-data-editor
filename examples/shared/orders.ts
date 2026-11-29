import {
  createEditor,
  numberField,
  selectField,
  textField,
  type BatchMutationPort,
  type MutationOutcome,
  type MutationPort,
  type ReconciliationPort,
} from '@omnidataeditor/editor';

export type OrderStatus = 'draft' | 'approved' | 'on-hold';
export interface Order {
  id: string;
  reference: string;
  quantity: number;
  status: OrderStatus;
  revision: number;
}

export const orderStatuses = [
  { value: 'draft', label: 'Draft' },
  { value: 'approved', label: 'Approved' },
  { value: 'on-hold', label: 'On hold' },
] as const;
export const orderFields = [
  textField<Order>('reference', {
    label: 'Reference',
    required: true,
    validators: [
      (value) =>
        value.trim()
          ? null
          : {
              code: 'required',
              fieldId: 'reference',
              message: 'Enter an order reference.',
            },
    ],
  }),
  numberField<Order>('quantity', {
    label: 'Quantity',
    required: true,
    min: 1,
    validators: [
      (value) =>
        Number.isInteger(value)
          ? null
          : {
              code: 'integer',
              fieldId: 'quantity',
              message: 'Enter a whole number.',
            },
    ],
  }),
  selectField<Order, OrderStatus>('status', {
    label: 'Status',
    options: orderStatuses,
  }),
];

export const responseOptions = [
  { value: 'success', label: 'Save normally' },
  { value: 'refusal', label: 'Refuse one change' },
  { value: 'conflict', label: 'Simulate a concurrent change' },
  { value: 'unknown', label: 'Lose the response after saving' },
] as const;
export const orderMessages = {
  'entity-save-failed':
    'Order {entityKey} could not be saved. Save again to retry the remaining changes.',
  'save-unknown':
    'The result is unknown. Close the form and reload the orders.',
};
export type SaveResponse = (typeof responseOptions)[number]['value'];

const initialOrders: Order[] = [
  {
    id: 'O-101',
    reference: 'North warehouse',
    quantity: 2,
    status: 'draft',
    revision: 1,
  },
  {
    id: 'O-102',
    reference: 'Harbor delivery',
    quantity: 5,
    status: 'approved',
    revision: 1,
  },
  {
    id: 'O-103',
    reference: 'Central office',
    quantity: 9,
    status: 'draft',
    revision: 1,
  },
];

const unknownResponse = {
  ok: false,
  kind: 'transport',
  certainty: 'unknown',
  retryable: false,
} as const;
const refused = {
  ok: false,
  kind: 'forbidden',
  message: 'The order service declined this change. Try saving again.',
} as const;

export class OrderService {
  private readonly records = new Map(
    initialOrders.map((order) => [order.id, { ...order }]),
  );
  private readonly saved = new Map<string, Order>();
  private readonly removed = new Set<string>();
  private nextId = 104;

  constructor(private readonly nextResponse: () => SaveResponse) {}

  list(): Order[] {
    return Array.from(this.records.values(), (order) => ({ ...order }));
  }

  private current(id: string, response: SaveResponse) {
    const record = this.records.get(id);
    if (!record || response !== 'conflict') return record;
    const remote = {
      ...record,
      quantity: record.quantity + 1,
      revision: record.revision + 1,
    };
    this.records.set(id, remote);
    return remote;
  }

  private save(
    original: Order | null,
    candidate: Order,
    token: string,
    response: SaveResponse,
  ): MutationOutcome<Order> {
    const previous = this.saved.get(token);
    if (previous) return { ok: true, entity: { ...previous } };
    if (response === 'refusal') return refused;
    const record = original && this.current(original.id, response);
    if (original && record?.revision !== original.revision)
      return {
        ok: false,
        kind: 'conflict',
        ...(record
          ? { remote: { ...record } }
          : { message: 'The order was removed. Reload the orders.' }),
      };
    const entity = {
      ...candidate,
      id: original?.id ?? `O-${this.nextId++}`,
      reference: candidate.reference.trim(),
      revision: (record?.revision ?? 0) + 1,
    };
    this.records.set(entity.id, entity);
    this.saved.set(token, entity);
    return response === 'unknown'
      ? unknownResponse
      : { ok: true, entity: { ...entity } };
  }

  readonly persistence: MutationPort<Order> = {
    create: async ({ candidate }, context) =>
      this.save(null, candidate, context.clientMutationId, this.nextResponse()),
    update: async ({ original, candidate }, context) =>
      this.save(
        original,
        candidate,
        `${context.clientMutationId}/${original.id}`,
        this.nextResponse(),
      ),
    remove: async ({ entity }, context) => {
      if (this.removed.has(context.clientMutationId)) return { ok: true };
      const response = this.nextResponse();
      if (response === 'refusal') return refused;
      if (this.current(entity.id, response)?.revision !== entity.revision)
        return {
          ok: false,
          kind: 'conflict',
          message: 'The order changed. Reload the orders.',
        };
      this.records.delete(entity.id);
      this.removed.add(context.clientMutationId);
      return response === 'unknown' ? unknownResponse : { ok: true };
    },
  };

  readonly batchPersistence: BatchMutationPort<Order> = {
    updateMany: async ({ changes }, context) => {
      const response = this.nextResponse();
      const affected = Math.min(1, changes.entities.length - 1);
      return {
        atomicity: 'non-atomic',
        items: changes.entities.map(({ key, original, candidate }, index) => ({
          key,
          outcome: this.save(
            original,
            candidate,
            `${context.clientMutationId}/${key}`,
            index === affected ? response : 'success',
          ),
        })),
      };
    },
  };

  readonly reconciliation: ReconciliationPort<Order> = {
    reconcile: async (request) => {
      const record =
        request.kind === 'by-client-mutation-id'
          ? this.saved.get(request.clientMutationId)
          : this.records.get(String(request.entityKey));
      return record
        ? { kind: 'present', entity: { ...record } }
        : { kind: 'absent', authoritative: true };
    },
  };
}

export function createOrderEditor(
  service: OrderService,
  report: (message: string) => void,
) {
  const editor = createEditor<Order>({
    fields: orderFields,
    identity: (order) => order.id,
    createInitial: () => ({
      id: '',
      reference: '',
      quantity: 1,
      status: 'draft',
      revision: 0,
    }),
    persistence: service.persistence,
    batchPersistence: service.batchPersistence,
    reconciliation: service.reconciliation,
  });
  let unconfirmedCreate: string | undefined;
  editor.on('mutation:committed', ({ entity, operationId }) => {
    if (operationId === unconfirmedCreate) unconfirmedCreate = undefined;
    report(`Saved ${entity.id} at revision ${entity.revision}.`);
  });
  editor.on('mutation:removed', ({ entityKey }) =>
    report(`Removed ${entityKey}.`),
  );
  editor.on('mutation:uncertain', (record) => {
    if (record.kind === 'create') unconfirmedCreate = record.operationId;
    report(
      'The save could not be confirmed. Reload the orders to see the current data.',
    );
  });
  editor.on('mutation:failed', ({ error }) => report(error.message));
  editor.on('host:reflection-failed', () =>
    report('The change was saved. Reload the orders to refresh the table.'),
  );
  return Object.assign(editor, {
    hasUnconfirmedCreate: () => unconfirmedCreate !== undefined,
    async removeOrder(order: Order) {
      const result = await editor.remove(order);
      if (result.status === 'conflict')
        report('The order changed. Reload the orders before removing it.');
      else if (result.status === 'failed')
        report(
          result.error.code === 'remove-failed'
            ? 'The order service declined to remove this order.'
            : result.error.message,
        );
      return result;
    },
  });
}
