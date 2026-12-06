# Bootstrap Table integration

The Bootstrap Table host connects an initialized client-side table to OmniDataEditor. The application owns the table and its data source. The editor supplies validation, persistence, batch editing and conflict handling. Try the <a :href="withBase('/examples/bootstrap-table-dialog/')" target="_self">dialog order editor</a> or the <a :href="withBase('/examples/bootstrap-table-inline/')" target="_self">inline quantity editor</a>.

<script setup>
import { withBase } from 'vitepress'
</script>

## Connect a table

Install the adapter alongside the editor, theme, Bootstrap Table, jQuery and Bootstrap 5. In a repository checkout, run `pnpm build` and `pnpm dev` to open either example locally.

```sh
pnpm add @omnidataeditor/host-bootstrap-table @omnidataeditor/editor @omnidataeditor/theme-default bootstrap-table jquery bootstrap
```

Initialize the plugin from a browser entry point. Use the same stable business key in the editor and in the table's `uniqueId` option. The following code connects an existing `editor` configured for `Order` and an array of confirmed `orders`.

```ts
import $ from 'jquery';
import 'bootstrap-table';
import 'bootstrap/dist/css/bootstrap.min.css';
import 'bootstrap-table/dist/bootstrap-table.min.css';
import '@omnidataeditor/theme-default/styles.css';
import { dialog } from '@omnidataeditor/editor';
import { bootstrapTableHost } from '@omnidataeditor/host-bootstrap-table';

Object.assign(window, { jQuery: $ });
const $table = $('#orders');
$table.bootstrapTable({
  uniqueId: 'id',
  data: orders,
  maintainMetaData: true,
  search: true,
  escape: true,
  columns: [
    { field: 'selected', checkbox: true },
    { field: 'id', title: 'Order' },
    { field: 'reference', title: 'Reference', sortable: true },
  ],
});

const host = bootstrapTableHost<Order>($table, {
  identity: (order) => order.id,
  onExternalEntity: (order) => editor.notifyExternalEntity(order),
  onExternalRemoval: (key) => editor.notifyExternalRemoval(key),
});
const disconnect = editor.attach(host);
editor.use(dialog({ fields, title: 'Order details' }));
```

Bootstrap Table 1.28.0 reads the global `jQuery` constructor in its built-in search handler. When loading the plugin as a module with search enabled, expose the same jQuery instance on `window` before initializing the widget.

For one row, call `editor.edit(order)`. For multiple rows, read `host.capabilities.selection?.getSelected()` and pass the entities to `editor.editMany(entities)`. A checkbox or radio column enables selection. Use `selection: true` to require it or `selection: false` to omit it. `maintainMetaData: true` keeps selection across the table's local pages. Use `subscribeSelection()` to update application controls when the set of selected record keys changes, including after row removal. The example enables deletion only when one order is selected.

## Identity and row data

Set `uniqueId` to a top-level field containing a string or finite number. The editor preserves key types, including numeric and string keys with the same spelling. A changed key or a swap within a batch transfers selection and manual row visibility with the business record. Sorting, filtering and page numbers do not identify records.

Use plain acyclic data records with scalar values, arrays, nested records or dates. Give the selection column its own display field. The default conversion copies rows and removes the selection field and stable-sort metadata before passing entities to the editor. When the display and business types differ, supply both conversions. Both must preserve the value and type of the business key.

```ts
type Order = { id: number; reference: string };
type DisplayOrder = { orderId: number; label: string };

const host = bootstrapTableHost<Order, DisplayOrder>($table, {
  identity: (order) => order.id,
  rows: {
    toEntity: (row) => ({ id: row.orderId, reference: row.label }),
    fromEntity: (order) => ({ orderId: order.id, label: order.reference }),
  },
});
```

Set `uniqueId: 'orderId'` for this mapping. The adapter reflects complete canonical records and removes obsolete fields. It validates the final keys of a batch before updating the widget. If a committed change cannot be displayed, handle `host:reflection-failed` by loading authoritative records from the data source.

## External updates and inline editing

Body redraws refresh the adapter's independent snapshots. Call `host.refresh()` after a direct in-place change that does not redraw the table. A complete client dataset is the default. If the application uses `load` to replace a local window, set `dataScope: 'window'` and report authoritative removals explicitly. Bootstrap Table's `sidePagination: 'server'` requires a separate server reload design and is outside this adapter's supported scope.

For inline editing, give a visible field a dedicated element in its column formatter. Supply `resolveFieldAnchor(order, fieldId)` and return that element for the requested record and field, or `null` when unavailable. The example uses `rowAttributes` to encode the typed order ID and a quantity formatter to create the field element. Sorting, hiding the field or leaving its page removes the anchor and discards an unsaved draft. Each example has its own presentation and editor.

Call `await disconnect()` or `await editor.destroy()` before using `destroy` or `refreshOptions` on the widget. Attach a new connection after reinitializing it. See the [Bootstrap Table methods](https://bootstrap-table.com/docs/api/methods/) and [events](https://bootstrap-table.com/docs/api/events/) for the underlying widget operations.
