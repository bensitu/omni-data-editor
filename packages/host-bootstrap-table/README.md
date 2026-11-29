# @omnidataeditor/host-bootstrap-table

Connect an initialized Bootstrap Table to OmniDataEditor using a stable business key.

```ts
import { bootstrapTableHost } from '@omnidataeditor/host-bootstrap-table';

const host = bootstrapTableHost($table, {
  identity: (order: Order) => order.id,
  onExternalEntity: (order) => editor.notifyExternalEntity(order),
  onExternalRemoval: (key) => editor.notifyExternalRemoval(key),
});
const disconnect = editor.attach(host);
```

Set the table's `uniqueId` to the matching field before connecting. Load jQuery, Bootstrap Table and the desired styles in your application. Call `await disconnect()` before destroying or reconfiguring the table. See the [integration guide](https://bensitu.github.io/omni-data-editor/guide/bootstrap-table) for selection, row conversion and inline editing.
