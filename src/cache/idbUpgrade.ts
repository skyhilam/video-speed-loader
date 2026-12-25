import {
  INDEX_LAST_ACCESSED,
  META_STORE,
  SEGMENTS_STORE,
} from '../shared/constants.ts';
import type { DiagnosticsTracker } from '../shared/diagnostics.ts';

export function hasRequiredStores(db: IDBDatabase): boolean {
  return (
    db.objectStoreNames.contains(SEGMENTS_STORE) &&
    db.objectStoreNames.contains(META_STORE)
  );
}

export function initObjectStores(
  db: IDBDatabase,
  tx: IDBTransaction | null,
  onReset: () => void,
  diagnostics: DiagnosticsTracker | null,
): void {
  if (!db.objectStoreNames.contains(SEGMENTS_STORE)) {
    const segmentStore = db.createObjectStore(SEGMENTS_STORE, { keyPath: 'key' });
    segmentStore.createIndex(INDEX_LAST_ACCESSED, 'lastAccessedAt', { unique: false });
  }
  if (!db.objectStoreNames.contains(META_STORE)) {
    db.createObjectStore(META_STORE, { keyPath: 'id' });
  }
  if (tx) {
    tx.onerror = () => {
      onReset();
      diagnostics?.record('idb_upgrade_error', tx.error);
    };
    tx.onabort = () => {
      onReset();
      diagnostics?.record('idb_upgrade_abort');
    };
  }
}

export function repairMissingStores(
  dbName: string,
  retry: () => Promise<IDBDatabase | null>,
  onFail: (code: string, err?: unknown) => void,
): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const delReq = indexedDB.deleteDatabase(dbName);
      delReq.onsuccess = () => void retry().then(resolve);
      delReq.onerror = () => {
        onFail('idb_repair_failed', delReq.error);
        resolve(null);
      };
      delReq.onblocked = () => {
        onFail('idb_repair_blocked');
        resolve(null);
      };
    } catch (error) {
      onFail('idb_repair_throw', error);
      resolve(null);
    }
  });
}
