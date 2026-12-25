import { DB_NAME, DB_VERSION, IDB_RETRY_BACKOFF_MS } from '../shared/constants.ts';
import type { DiagnosticsTracker } from '../shared/diagnostics.ts';
import {
  hasRequiredStores,
  initObjectStores,
  repairMissingStores,
} from './idbUpgrade.ts';

let cachedDbPromise: Promise<IDBDatabase | null> | null = null;
let openRetryAfter = 0;
let intentionalClose = false;
let activeDiagnostics: DiagnosticsTracker | null = null;

export function setIdbDiagnostics(diagnostics: DiagnosticsTracker): void {
  activeDiagnostics = diagnostics;
}

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function failOpen(code: string, error?: unknown): void {
  cachedDbPromise = null;
  openRetryAfter = Date.now() + IDB_RETRY_BACKOFF_MS;
  activeDiagnostics?.record(code, error);
}

function openRaw(allowRepair: boolean): Promise<IDBDatabase | null> {
  return new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        initObjectStores(
          request.result,
          request.transaction,
          () => {
            cachedDbPromise = null;
          },
          activeDiagnostics,
        );
      };
      request.onsuccess = () => {
        const db = request.result;
        if (!hasRequiredStores(db)) {
          db.close();
          if (!allowRepair) {
            failOpen('idb_missing_stores');
            resolve(null);
            return;
          }
          void repairMissingStores(DB_NAME, () => openRaw(false), failOpen).then(resolve);
          return;
        }
        db.onversionchange = () => {
          db.close();
          cachedDbPromise = null;
        };
        db.onclose = () => {
          cachedDbPromise = null;
          if (!intentionalClose) {
            activeDiagnostics?.record('idb_unexpected_close');
          }
        };
        resolve(db);
      };
      request.onerror = () => {
        failOpen('idb_open_error', request.error);
        resolve(null);
      };
      request.onblocked = () => {
        failOpen('idb_open_blocked');
        resolve(null);
      };
    } catch (error) {
      failOpen('idb_open_throw', error);
      resolve(null);
    }
  });
}

export function openCacheDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable() || Date.now() < openRetryAfter) {
    return Promise.resolve(null);
  }
  if (!cachedDbPromise) {
    cachedDbPromise = openRaw(true);
  }
  return cachedDbPromise;
}

export async function closeCacheDb(): Promise<void> {
  if (!cachedDbPromise) {
    return;
  }
  const db = await cachedDbPromise;
  cachedDbPromise = null;
  intentionalClose = true;
  db?.close();
  intentionalClose = false;
}

export async function deleteCacheDb(): Promise<boolean> {
  await closeCacheDb();
  openRetryAfter = 0;
  if (!isIndexedDbAvailable()) {
    return false;
  }
  return new Promise<boolean>((resolve) => {
    try {
      const request = indexedDB.deleteDatabase(DB_NAME);
      request.onsuccess = () => resolve(true);
      request.onerror = () => {
        activeDiagnostics?.record('idb_delete_error', request.error);
        resolve(false);
      };
      request.onblocked = () => {
        activeDiagnostics?.record('idb_delete_blocked');
        resolve(false);
      };
    } catch (error) {
      activeDiagnostics?.record('idb_delete_throw', error);
      resolve(false);
    }
  });
}
