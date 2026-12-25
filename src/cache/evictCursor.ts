import { INDEX_LAST_ACCESSED, SEGMENTS_STORE } from '../shared/constants.ts';
import type { CachedSegmentRecord } from '../shared/types.ts';

export interface UsageScanResult {
  ok: boolean;
  totalBytes: number;
  entryCount: number;
  error?: unknown;
}

export interface EvictionResult {
  ok: boolean;
  freedBytes: number;
  deletedCount: number;
  error?: unknown;
}

function safeSize(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

export function scanUsageByCursor(db: IDBDatabase): Promise<UsageScanResult> {
  return new Promise((resolve) => {
    let totalBytes = 0;
    let entryCount = 0;
    try {
      const tx = db.transaction(SEGMENTS_STORE, 'readonly');
      const req = tx.objectStore(SEGMENTS_STORE).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve({ ok: true, totalBytes, entryCount });
          return;
        }
        const record = cursor.value as Partial<CachedSegmentRecord>;
        totalBytes += safeSize(record.size);
        entryCount += 1;
        cursor.continue();
      };
      req.onerror = () => resolve({ ok: false, totalBytes: 0, entryCount: 0, error: req.error });
    } catch (error) {
      resolve({ ok: false, totalBytes: 0, entryCount: 0, error });
    }
  });
}

export function evictOldestByCursor(
  db: IDBDatabase,
  bytesToFree: number,
): Promise<EvictionResult> {
  if (bytesToFree <= 0) {
    return Promise.resolve({ ok: true, freedBytes: 0, deletedCount: 0 });
  }
  return new Promise((resolve) => {
    let freedBytes = 0;
    let deletedCount = 0;
    try {
      const tx = db.transaction(SEGMENTS_STORE, 'readwrite');
      const store = tx.objectStore(SEGMENTS_STORE);
      const req = store.index(INDEX_LAST_ACCESSED).openCursor(null, 'next');
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor || freedBytes >= bytesToFree) {
          return;
        }
        const record = cursor.value as Partial<CachedSegmentRecord>;
        freedBytes += safeSize(record.size);
        deletedCount += 1;
        cursor.delete();
        cursor.continue();
      };
      tx.oncomplete = () => resolve({ ok: true, freedBytes, deletedCount });
      tx.onerror = () => resolve({ ok: false, freedBytes: 0, deletedCount: 0, error: tx.error });
      tx.onabort = () => resolve({ ok: false, freedBytes: 0, deletedCount: 0, error: tx.error });
    } catch (error) {
      resolve({ ok: false, freedBytes: 0, deletedCount: 0, error });
    }
  });
}
