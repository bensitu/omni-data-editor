import {
  createReadyEditor,
  numberField,
  numericVersion,
  textField,
  type EditSession,
} from '@omnidataeditor/editor';
import { createHttpPersistence } from '@omnidataeditor/persistence-http';
import { createIndexedDBRecoveryStore } from '@omnidataeditor/recovery-indexeddb';
import '../standalone/style.css';
import './style.css';

type Order = {
  id: string;
  reference: string;
  quantity: number;
  status: 'draft' | 'approved' | 'on-hold';
  revision: number;
};
const element = (id: string) => document.getElementById(id)!;
const input = (id: string) => element(id) as HTMLInputElement;
const workspace = element('workspace') as HTMLFieldSetElement;
const message = (value: string) => {
  element('status').textContent = value;
};
function button(label: string, action: () => void) {
  const node = document.createElement('button');
  node.textContent = label;
  node.onclick = action;
  return node;
}

async function connect(token: string) {
  const headers = () => ({ Authorization: 'Bearer ' + token });
  async function read(path: string) {
    const response = await fetch('/api/' + path, {
      headers: headers(),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok)
      throw new Error(
        'Could not load the order service. Check the account and connection.',
      );
    return response.json();
  }
  const { tenant, actor, write } = await read('account');
  const identity = (order: Order) => order.id;
  const getVersion = (order: Order) => order.revision;
  const atomicity = input('atomic').checked ? 'atomic' : 'non-atomic';
  let requests = 0,
    confirmations = 0;
  const http = createHttpPersistence<Order>({
    baseUrl: '/api/orders',
    identity,
    getVersion,
    headers,
    atomicity,
    createBody: ({ reference, quantity, status }) => ({
      reference,
      quantity,
      status,
    }),
    async fetch(url, init) {
      const writing = String(url).startsWith('/api/orders');
      if (writing) requests++;
      const response = await fetch(url, init);
      if (writing && response.ok && input('interrupt').checked) {
        input('interrupt').checked = false;
        await response.text();
        throw new Error('Response discarded by the example.');
      }
      return response;
    },
  });
  const editor = await createReadyEditor<Order>({
    fields: [
      textField('reference'),
      numberField('quantity'),
      textField('status'),
    ],
    identity,
    versioning: numericVersion(getVersion),
    ...http,
    recovery: {
      store: createIndexedDBRecoveryStore({ databaseName: 'order-recovery' }),
      scope: {
        application: 'orders',
        environment: 'local',
        tenant,
        user: actor,
        resource: 'orders',
      },
      receipts: http.receipts,
    },
  });
  editor.on('mutation:committed', () => confirmations++);
  editor.on('mutation:removed', () => confirmations++);
  const selected = new Set<Order>();
  async function refresh() {
    await editor.recovery.reload();
    element('counts').textContent =
      `${requests} order write requests · ${confirmations} confirmed changes on this page`;
    const pending = element('pending');
    pending.replaceChildren();
    for (const record of editor.recovery.list()) {
      const row = document.createElement('p');
      row.textContent = `${record.kind} · ${record.state} · ${record.operationId.slice(0, 8)} `;
      row.append(
        button('Check receipt', () =>
          run(
            async () =>
              (await editor.recovery.reconcile(record.recordId)).status,
          ),
        ),
      );
      if (write)
        row.append(
          button('Close write', () => {
            if (
              confirm(
                'Stop any remaining writes for this operation, including other batch targets? Saved changes will be preserved.',
              )
            )
              run(
                async () =>
                  (await editor.recovery.close(record.recordId)).status,
              );
          }),
        );
      pending.append(row);
    }
    if (!pending.childElementCount)
      pending.textContent = 'No outstanding writes.';
    const { items }: { items: Order[] } = await read('orders');
    selected.clear();
    element('orders').replaceChildren(...items.map(renderOrder));
  }
  async function run(action: () => Promise<string>) {
    if (workspace.disabled) return;
    workspace.disabled = true;
    try {
      message(await action());
      await refresh();
    } catch (error) {
      message(
        error instanceof Error
          ? error.message
          : 'Unable to complete the request.',
      );
    } finally {
      workspace.disabled = false;
    }
  }
  async function save(session: EditSession<Order>) {
    try {
      const outcome = await session.submit();
      if (outcome.status === 'batch') {
        const saved = outcome.result.items.filter(
          (item) => item.outcome.ok,
        ).length;
        return `${saved} of ${outcome.result.items.length} changes confirmed. Check pending writes before retrying.`;
      }
      if (outcome.status === 'uncertain')
        return 'Response unavailable. Check the receipt before retrying.';
      if (outcome.status === 'failed') return outcome.error.message;
      return outcome.status;
    } finally {
      session.cancel();
    }
  }
  function renderOrder(order: Order) {
    const card = document.createElement('article');
    const title = document.createElement('h3');
    title.textContent = `${order.reference} · ${order.status} · revision ${order.revision}`;
    card.append(title);
    if (!write) {
      card.append('Quantity ' + order.quantity);
      return card;
    }
    const selection = document.createElement('input');
    selection.type = 'checkbox';
    selection.setAttribute('aria-label', 'Select ' + order.reference);
    selection.onchange = () =>
      selection.checked ? selected.add(order) : selected.delete(order);
    const quantity = document.createElement('input');
    quantity.setAttribute('aria-label', 'Quantity for ' + order.reference);
    quantity.type = 'number';
    quantity.min = '1';
    quantity.max = '2147483647';
    quantity.required = true;
    quantity.value = String(order.quantity);
    card.append(
      selection,
      quantity,
      button('Save quantity', () => {
        if (!quantity.reportValidity()) return;
        run(async () => {
          const session = editor.edit(order);
          session.set('quantity', quantity.valueAsNumber);
          return save(session);
        });
      }),
      button('Delete', () => {
        if (confirm('Delete this order?'))
          run(async () => (await editor.remove(order)).status);
      }),
    );
    return card;
  }
  element('new').onsubmit = (event) => {
    event.preventDefault();
    void run(async () =>
      save(
        editor.create({
          initial: {
            id: '',
            reference: input('reference').value,
            quantity: input('quantity').valueAsNumber,
            status: 'draft',
            revision: 0,
          },
        }),
      ),
    );
  };
  element('approve').onclick = () =>
    run(async () => {
      if (selected.size < 2) return 'Select at least two orders.';
      const session = editor.editMany([...selected]);
      session.set('status', 'approved');
      return save(session);
    });
  element('check').onclick = () =>
    run(async () => {
      const results = await editor.recovery.reconcileAll();
      return (
        results.map((result) => result.status).join(', ') ||
        'No outstanding writes.'
      );
    });
  element('refresh').onclick = () => run(async () => 'Orders refreshed.');
  element('disconnect').onclick = async () => {
    workspace.disabled = true;
    try {
      await editor.destroy();
    } finally {
      location.reload();
    }
  };
  element('login').hidden = true;
  element('account').textContent =
    `${actor} / ${tenant} · ${write ? atomicity : 'read only'}`;
  element('controls').hidden = !write;
  workspace.hidden = false;
  await run(async () => 'Connected.');
}

if (import.meta.env.DEV) {
  element('setup').hidden = true;
  element('login').hidden = false;
  element('login').onsubmit = async (event) => {
    event.preventDefault();
    const submit = element('login').querySelector('button')!;
    if (submit.disabled) return;
    submit.disabled = true;
    const token = input('token').value;
    input('token').value = '';
    try {
      await connect(token);
    } catch {
      message(
        'Check your local token, development proxy and browser storage settings.',
      );
    } finally {
      submit.disabled = false;
    }
  };
}
