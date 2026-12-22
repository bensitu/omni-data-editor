import $ from 'jquery';
import 'bootstrap-table';
import 'bootstrap/dist/css/bootstrap.min.css';
import 'bootstrap-table/dist/bootstrap-table.min.css';
import '@omnidataeditor/theme-default/styles.css';
import './example.css';
import { dialog, inline } from '@omnidataeditor/editor';
import { bootstrapTableHost } from '@omnidataeditor/host-bootstrap-table';
import {
  createOrderEditor,
  OrderService,
  orderFields,
  orderMessages,
  orderStatuses,
  responseOptions,
  type Order,
  type SaveResponse,
} from './orders.js';

// Bootstrap Table 1.28 uses the global jQuery constructor for searches.
Object.assign(window, { jQuery: $ });
const isInline = document.body.dataset.presentation === 'inline';
const response = document.querySelector<HTMLSelectElement>('#response')!;
const edit = document.querySelector<HTMLButtonElement>('#edit')!;
const remove = document.querySelector<HTMLButtonElement>('#remove');
const element = document.querySelector<HTMLTableElement>('#orders')!;
const table = $(element);
const report = (message: string) => {
  document.querySelector('#status')!.textContent = message;
};
for (const { value, label } of responseOptions)
  response.add(new Option(label, value));
const service = new OrderService(() => {
  const next = response.value as SaveResponse;
  response.value = 'success';
  return next;
});
const rowId = (order: Order) => `${typeof order.id}:${order.id}`;
table.bootstrapTable({
  uniqueId: 'id',
  data: service.list(),
  search: true,
  pagination: true,
  pageSize: 2,
  pageList: [2],
  paginationLoop: false,
  maintainMetaData: true,
  singleSelect: isInline,
  escape: true,
  rowAttributes: (order: Order) => ({ 'data-order': rowId(order) }),
  columns: [
    { field: 'selected', checkbox: true },
    { field: 'id', title: 'Order', sortable: true },
    { field: 'reference', title: 'Reference', sortable: true },
    {
      field: 'quantity',
      title: 'Quantity',
      sortable: true,
      formatter: (value: number) => {
        const field = document.createElement('div');
        field.dataset.field = 'quantity';
        field.textContent = String(value);
        return field;
      },
      searchFormatter: false,
    },
    {
      field: 'status',
      title: 'Status',
      formatter: (value: string) =>
        orderStatuses.find((status) => status.value === value)?.label ?? '',
    },
    { field: 'revision', title: 'Revision' },
  ],
});
const anchor = (order: Order, field: string) =>
  field === 'quantity'
    ? element.querySelector<HTMLElement>(
        `tbody tr[data-order="${CSS.escape(rowId(order))}"] [data-field="quantity"]`,
      )
    : null;
function connect() {
  const editor = createOrderEditor(service, report);
  const host = bootstrapTableHost<Order>(table, {
    identity: (order) => order.id,
    selection: true,
    onExternalEntity: (order) => editor.notifyExternalEntity(order),
    onExternalRemoval: (key) => editor.notifyExternalRemoval(key),
    ...(isInline ? { resolveFieldAnchor: anchor } : {}),
  });
  editor.attach(host);
  editor.use(
    isInline
      ? inline({
          fields: orderFields,
          fieldId: 'quantity',
          messages: orderMessages,
        })
      : dialog({
          fields: orderFields,
          title: 'Order details',
          messages: orderMessages,
        }),
  );
  host.capabilities.selection!.subscribeSelection(updateControls);
  return { editor, host };
}
let connection = connect();
const selected = () =>
  connection.host.capabilities
    .selection!.getSelected()
    .map(({ entity }) => entity);
function updateControls() {
  const orders = selected();
  edit.disabled = isInline
    ? orders.length !== 1 || !anchor(orders[0]!, 'quantity')
    : !orders.length;
  if (remove) remove.disabled = orders.length !== 1;
  document.querySelector('#selection')!.textContent =
    `${orders.length} selected`;
}
function labelTable() {
  for (const heading of element.querySelectorAll<HTMLElement>(
    'thead .th-inner.sortable',
  )) {
    if (heading.querySelector('button')) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className =
      'btn btn-link p-0 fw-semibold link-body-emphasis text-decoration-none';
    button.textContent = heading.textContent;
    heading.replaceChildren(button);
  }
  for (const input of element.querySelectorAll<HTMLInputElement>(
    'input[type=checkbox]',
  )) {
    const row = input.closest('tr');
    input.setAttribute(
      'aria-label',
      row?.dataset.order
        ? `Select ${row.dataset.uniqueid}`
        : 'Select this page',
    );
  }
}
table.on('post-body.bs.table', () => {
  labelTable();
  queueMicrotask(updateControls);
});
labelTable();
updateControls();
edit.onclick = () => {
  const orders = selected();
  edit.focus();
  if (orders.length > 1) connection.editor.editMany(orders);
  else if (orders[0]) connection.editor.edit(orders[0]);
};
const create = document.querySelector<HTMLButtonElement>('#create');
if (create)
  create.onclick = () => {
    create.focus();
    connection.editor.create();
  };
if (remove)
  remove.onclick = async () => {
    const [order] = selected();
    if (!order) return;
    await connection.editor.removeOrder(order);
    if (remove.disabled) create?.focus();
  };
const reload = document.querySelector<HTMLButtonElement>('#reload')!;
reload.onclick = async () => {
  reload.disabled = true;
  const checked = new Set(selected().map((order) => order.id));
  const reconnect = connection.editor.hasUnconfirmedCreate();
  if (reconnect) await connection.editor.destroy();
  table.bootstrapTable(
    'load',
    service
      .list()
      .map((order) => ({ ...order, selected: checked.has(order.id) })),
  );
  if (reconnect) connection = connect();
  updateControls();
  report('Orders reloaded from the order service.');
  reload.disabled = false;
  reload.focus();
};
