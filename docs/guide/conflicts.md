# Concurrent changes

External notifications and persistence conflict results are processed by the runtime. Conflict snapshots distinguish updated and deleted entities. Updated conflicts identify local changes, remote changes and overlapping field differences.

Use `session.resolveConflict({ kind: 'accept-remote' })` to accept remote data, or `rebase-local` to replay local changes onto it. `merge` takes a field identifier map with local or remote choices. Resolution invalidates validation and recomputes changes. Accepting remote deletion removes that target from a multiple-entity session. A single-target session is cancelled. Deletion cannot be rebased or merged.

The default external change policy is notify. Silent still detects conflicts and allows applications to render their own interface. Rebase-clean automatically rebases only when local and remote changes do not conflict. A persistence conflict without remote data returns a failure and requires application refresh; missing data is not evidence of deletion.

Use server revision or ETag preconditions to prevent lost writes. Client field comparison cannot prevent a server change between validation and commit.

External refreshes with unchanged registered field values update the baseline and preserve local changes without creating a conflict. Automatic rebasing after a persistence conflict returns `superseded` when there is no remaining conflict; submit the refreshed draft again. Partial batch retries require server idempotency per `(clientMutationId, entityKey)`, without replaying definitive failed responses as successful writes.

Native forms provide conflict actions even with the silent event policy. Set `renderConflicts: false` only when the application provides another resolution interface. Conflict messages are announced, and unrelated snapshot updates retain the existing action buttons. Unknown mutation results retain a locked form until dismissal; retry requires authoritative reconciliation.

## Server versions

Supply an identity and a version policy when push notifications, save responses or reloads can arrive out of order.

```ts
import { createEditor, numericVersion } from '@omnidataeditor/editor';

const editor = createEditor<Order>({
  fields,
  identity: (order) => order.id,
  versioning: numericVersion((order) => order.revision),
  persistence,
});
editor.notifyExternalEntity(updatedOrder);
editor.notifyExternalRemoval(orderId, { source: 'orders', version: 8 });
```

A server version orders canonical values for one business key. The draft revision continues to identify validation work. Numeric versions must be safe integers. For other version formats implement `getVersion` and `compare(incoming, current)` returning `older`, `equal`, `newer` or `incomparable`. Use `equals` to include properties outside the registered fields. Opaque HTTP validators alone do not establish order.

A successful save still reports its committed entity even when the session already knows a newer version. The reflection can be skipped with `stale-version`, `duplicate-version` or `reconciliation-required`. External notifications describe changes already applied to the host. If a host write was still running, the editor reapplies the latest known data after it completes. A failed display update requires reloading the host, never resubmitting the write.

Use immutable identities when enabling version comparison or persistent recovery. Keep editable order numbers and references in separate fields. Key changes do not define how versions for two different resources relate. Attempts to change the identity of an existing entity are rejected before dispatch. A response identifying a different entity requires reconciliation.

Subscribe to `entity:stale-ignored`, `entity:version-mismatch` and `entity:reconciliation-required` for diagnostics. Conflicting equal versions and missing or incomparable versions require a fresh authoritative value. Supply a newer version to resume editing. Retain a continuous version sequence across deletion and recreation. Return a version on successful removal and authoritative absence. Version history lives for the editor lifetime. Scope the editor to the active account and dataset and destroy it before switching either.
