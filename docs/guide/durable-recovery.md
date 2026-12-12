# HTTP and persistent recovery

A server can commit an order before the browser receives a response. Write the operation identifiers to storage before sending the request. After a reload, query the receipt and display the latest server state. Sending the same form as a new creation could create a second order.

Use `createEditor` for the [in-memory workflow](./persistence.md). Use `createReadyEditor` when an outstanding write must remain visible after the editor is destroyed. Both expose the same session commands. Version comparison works with either factory.

## Connect an order editor

Install matching versions of the packages you use.

```sh
pnpm add @omnidataeditor/core @omnidataeditor/persistence-http @omnidataeditor/recovery-indexeddb
```

The [local order service](https://github.com/bensitu/omni-data-editor/tree/main/reference/server) provides the endpoints in this example. The application obtains its account from the authenticated service and supplies a current access token for each request.

```ts
import { numberField, numericVersion, textField } from '@omnidataeditor/core';
import { createReadyEditor } from '@omnidataeditor/core/recovery';
import { createHttpPersistence } from '@omnidataeditor/persistence-http';
import { createIndexedDBRecoveryStore } from '@omnidataeditor/recovery-indexeddb';

type Order = {
  id: string;
  revision: number;
  reference: string;
  quantity: number;
  status: 'draft' | 'approved' | 'on-hold';
};

export async function connectOrders(
  account: { tenant: string; actor: string },
  accessToken: () => string,
) {
  const identity = (order: Order) => order.id;
  const getVersion = (order: Order) => order.revision;
  const http = createHttpPersistence<Order>({
    baseUrl: '/api/orders',
    identity,
    getVersion,
    headers: () => ({ Authorization: 'Bearer ' + accessToken() }),
    createBody: ({ reference, quantity, status }) => ({
      reference,
      quantity,
      status,
    }),
    atomicity: 'non-atomic',
  });

  return createReadyEditor<Order>({
    fields: [
      textField('reference'),
      numberField('quantity'),
      textField('status'),
    ],
    identity,
    versioning: numericVersion(getVersion),
    persistence: http.persistence,
    batchPersistence: http.batchPersistence,
    recovery: {
      durability: 'required',
      store: createIndexedDBRecoveryStore({ databaseName: 'shop-recovery' }),
      scope: {
        application: 'shop',
        environment: 'local',
        tenant: account.tenant,
        user: account.actor,
        resource: 'orders',
      },
      receipts: http.receipts,
    },
  });
}
```

The `@omnidataeditor/editor` entry also exports the recovery factory and types. Keep keys immutable, including their string or number type. For domain-specific response validation, supply `parseEntity` and reject malformed records before they reach the editor. By default the HTTP adapter reads identity and version from an object. The default update body maps changed field identifiers to values. Use `changesBody` for nested data or explicit clearing semantics. Configure `receiptsUrl` if mutation lookup is outside the sibling `mutations` resource.

## Resume work

1. Wait for initialization before enabling editing. Bind a host, register error handlers and load current rows. If the store is unavailable or a record format is unsupported, keep writes disabled and report the initialization error.
2. Use `editor.recovery.list()` to show pending operations. Call `await editor.recovery.reconcileAll()` for sequential checks, or `await editor.recovery.reconcile(recordId)` for a specific record. These calls query receipts without resending business changes.
3. Reload the host after recovery if it does not support keyed lookup and reflection. A saved receipt may describe revision 2 while the server already reports revision 3 or a later deletion. Commit events describe the acknowledged write. Display the current version. Subscribe to `host:reflection-failed` to request a view reload.
4. Call `await editor.recovery.reload()` when returning to a tab to refresh the local list from storage. Destroy the editor and detach its UI before switching accounts, data sources or credentials belonging to a different principal.

| Result          | Action                                                                                                                                                   |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `committed`     | Confirm the original operation. Refresh affected rows and handle any reflection error separately.                                                        |
| `not-committed` | The service guarantees the write cannot commit later. Open a new session, validate the input and obtain explicit user intent before sending a new write. |
| `pending`       | Another connection may be checking this record or the server may still be processing it. Check again later.                                              |
| `unknown`       | Retain the record. Restore authorization or connectivity and verify the server history using the operation identifier.                                   |

A lost create response blocks further creation in its scope. Updates and removals protect individual keys. An independent batch retains only unresolved targets. An atomic batch needs a complete receipt for every changed key. External notifications still inform [version ordering](./conflicts.md). They cannot confirm which request changed a row.

With a service that supports closure, `await editor.recovery.close(recordId)` explicitly abandons **all outstanding targets of the same logical mutation**. Ask for confirmation before invoking it. The service serializes closure with writes, preserves earlier successes and rejects later execution. Resolve other records from the same batch separately. A missing receipt, a timeout or a hidden row cannot prove that the write failed.

## Failure handling and storage

The runtime saves `prepared` records in a single transaction before dispatch. A storage error at that point leaves the draft editable and sends no business request. After a restart a prepared record may have reached the server. An ambiguous outcome leaves the record `uncertain`. A definitive lookup marks it `confirmed` before updating the view and removing the record. Cleanup failures can cause repeated receipt reads and notifications. Deduplicate downstream effects by operation identifier and entity key. Keep durable business effects on the server.

Implement `RecoveryStore.transact` with atomic read, synchronous transformation and conditional replacement within one scope. Return a new array for changes and the original array for reads. Resolve only after commit and reject on rollback. The IndexedDB adapter serializes these transactions across connections. A 30-second claim with a stored version prevents an expired claimant from deleting a newer record. The service remains responsible for deduplicating all writes. `createMemoryRecoveryStore()` only retains data for the life of that store instance.

By default, records contain operation metadata, keys and available base versions. They exclude entity contents, access tokens and exception details. Keys can themselves be sensitive. Use `recovery.codec` only when an application can define a field allowlist, encoding version, migration and retention policy. Encode a cloneable payload synchronously. `editor.recovery.readDraft(recordId)` returns the decoded value while the record exists. Read it before resolving the record if the user needs to review it. Revalidate any restored values in a new session.

Handle quota errors, blocked upgrades and unreadable data explicitly. A `recovery-storage-failed` result during submission indicates that preparation failed before dispatch. For `reconciliation-required`, reload the outstanding operations and check their receipts. Avoid deleting a database to resolve an outstanding write. [Browser storage can be evicted](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria). Provide an account-level process to inspect server history even when local identifiers have been lost. Set the supported recovery interval within server receipt retention.

## Service requirements

The [HTTP contract](https://github.com/bensitu/omni-data-editor/tree/main/specifications/persistence) covers conditional updates and deletes, batch semantics, response validation and receipt lookup. The reference service retains receipts and closed identifiers indefinitely. Set request limits, authenticate every operation and isolate the receipt namespace by tenant and actor. A custom service must atomically commit each change with its receipt and prevent execution of closed identifiers.

For a hands-on check, follow the [browser example instructions](https://github.com/bensitu/omni-data-editor/tree/main/reference/server#browser-example). Enable response loss, create an order and reload. Reconnect with the same account. A receipt check should confirm the original order with zero new order write requests on the reloaded page.
