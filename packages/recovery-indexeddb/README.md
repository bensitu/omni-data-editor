# @omnidataeditor/recovery-indexeddb

Browser storage for pending writes managed by `createReadyEditor`.

```ts
import { createIndexedDBRecoveryStore } from '@omnidataeditor/recovery-indexeddb';

const store = createIndexedDBRecoveryStore({ databaseName: 'shop-recovery' });
```

Pass the store to `recovery.store` alongside an authenticated account scope and a receipt service. Use a dedicated database name. Each change runs synchronously inside one read/write transaction and resolves after commit. Browser storage may be cleared or evicted. Keep the authoritative mutation history on the server.

[Recovery guide](https://github.com/bensitu/omni-data-editor/blob/main/docs/guide/durable-recovery.md)
