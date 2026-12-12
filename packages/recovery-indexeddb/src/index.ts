import {
  recoveryScopeKey,
  type RecoveryRecord,
  type RecoveryStore,
} from '@omnidataeditor/core/recovery';

export interface IndexedDBRecoveryOptions {
  /** Use a dedicated database so other features can manage their schemas independently. */
  readonly databaseName: string;
}

const table = 'records';

function openDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    let blocked = false;
    request.onupgradeneeded = () => {
      if (blocked) request.transaction?.abort();
      else request.result.createObjectStore(table);
    };
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Close other connections to upgrade recovery storage.'));
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      if (blocked) database.close();
      else resolve(database);
    };
  });
}

/** Serialize changes from all connections and wait for the write transaction to complete. */
export function createIndexedDBRecoveryStore({
  databaseName,
}: IndexedDBRecoveryOptions): RecoveryStore {
  if (!databaseName.trim())
    throw new TypeError('A recovery database name is required.');
  return {
    async transact(scope, change) {
      const key = recoveryScopeKey(scope);
      const database = await openDatabase(databaseName);
      try {
        return await new Promise<readonly RecoveryRecord[]>(
          (resolve, reject) => {
            const transaction = database.transaction(table, 'readwrite', {
              durability: 'strict',
            });
            const records = transaction.objectStore(table);
            const request = records.get(key);
            let next: readonly RecoveryRecord[];
            let failure: unknown;
            transaction.oncomplete = () => resolve(next);
            transaction.onabort = () =>
              reject(
                failure ??
                  transaction.error ??
                  new Error('Recovery storage was interrupted.'),
              );
            request.onsuccess = () => {
              try {
                const previous: readonly RecoveryRecord[] =
                  request.result === undefined ? [] : request.result;
                next = change(previous);
                if (previous !== next) {
                  if (next.length) records.put(next, key);
                  else records.delete(key);
                }
              } catch (cause) {
                failure = cause;
                transaction.abort();
              }
            };
          },
        );
      } finally {
        database.close();
      }
    },
  };
}
