import type { DiagnosticsTracker } from '../shared/diagnostics.ts';
import { canStoreSegment, computeBytesToFree } from '../shared/lruPlanner.ts';
import type { CachedSegmentRecord, SegmentPutInput } from '../shared/types.ts';
import { evictOldestByCursor, scanUsageByCursor } from './evictCursor.ts';
import { deleteCacheDb, openCacheDb, setIdbDiagnostics } from './idbConnection.ts';
import { hasSegmentKey, putSegmentAtomic, readSegmentRecord } from './segmentDbOps.ts';

export interface CacheUsage {
  cachedBytes: number;
  entryCount: number;
}

export interface SegmentStore {
  get: (key: string) => Promise<CachedSegmentRecord | null>;
  has: (key: string) => Promise<boolean>;
  put: (input: SegmentPutInput, expectedEpoch?: number) => Promise<boolean>;
  trimToLimit: (maxCacheBytes: number) => Promise<void>;
  getUsage: () => Promise<CacheUsage>;
  getEpoch: () => number;
  clearAll: () => Promise<boolean>;
}

export function createSegmentStore(
  getMaxCacheBytes: () => number,
  diagnostics?: DiagnosticsTracker,
): SegmentStore {
  if (diagnostics) {
    setIdbDiagnostics(diagnostics);
  }
  let cachedBytes = 0;
  let entryCount = 0;
  let usageInitialized = false;
  let dbEmpty = false;
  let epoch = 0;
  let writeChain: Promise<unknown> = Promise.resolve();

  const enqueue = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = writeChain.then(fn, fn);
    writeChain = run.catch(() => undefined);
    return run;
  };

  const ensureUsage = async (db: IDBDatabase): Promise<void> => {
    if (usageInitialized) {
      return;
    }
    const scanEpoch = epoch;
    const usage = await scanUsageByCursor(db);
    if (usage.ok && scanEpoch === epoch) {
      cachedBytes = usage.totalBytes;
      entryCount = usage.entryCount;
      usageInitialized = true;
    } else if (!usage.ok) {
      diagnostics?.record('idb_scan_failed');
    }
  };

  const evictIfNeeded = async (db: IDBDatabase, incoming: number, limit: number): Promise<void> => {
    const bytesToFree = computeBytesToFree(cachedBytes, incoming, limit);
    if (bytesToFree <= 0) {
      return;
    }
    const evicted = await evictOldestByCursor(db, bytesToFree);
    if (evicted.ok) {
      cachedBytes = Math.max(0, cachedBytes - evicted.freedBytes);
      entryCount = Math.max(0, entryCount - evicted.deletedCount);
    } else {
      usageInitialized = false;
      diagnostics?.record('idb_evict_failed');
    }
  };

  return {
    get: async (key) => {
      const db = dbEmpty ? null : await openCacheDb();
      if (!db) {
        return null;
      }
      await ensureUsage(db);
      return readSegmentRecord(db, key);
    },
    has: async (key) => {
      const db = dbEmpty ? null : await openCacheDb();
      return db ? hasSegmentKey(db, key) : false;
    },
    put: (input, expectedEpoch) =>
      enqueue(async () => {
        if (expectedEpoch !== undefined && expectedEpoch !== epoch) {
          return false;
        }
        const maxBytes = getMaxCacheBytes();
        const size = input.data.byteLength;
        if (!canStoreSegment(size, maxBytes)) {
          return false;
        }
        const db = await openCacheDb();
        if (!db) {
          return false;
        }
        await ensureUsage(db);
        await evictIfNeeded(db, size, maxBytes);
        const now = Date.now();
        const rec: CachedSegmentRecord = { ...input, size, createdAt: now, lastAccessedAt: now };
        const res = await putSegmentAtomic(db, rec);
        if (!res.ok) {
          diagnostics?.record('idb_put_failed');
          return false;
        }
        dbEmpty = false;
        cachedBytes = Math.max(0, cachedBytes + res.sizeDelta);
        if (!res.existed) {
          entryCount += 1;
        }
        return true;
      }),
    trimToLimit: (maxBytes) =>
      enqueue(async () => {
        const db = dbEmpty ? null : await openCacheDb();
        if (db) {
          await ensureUsage(db);
          await evictIfNeeded(db, 0, maxBytes);
        }
      }),
    getUsage: async () => {
      const db = dbEmpty ? null : await openCacheDb();
      if (db) {
        await ensureUsage(db);
      }
      return { cachedBytes, entryCount };
    },
    getEpoch: () => epoch,
    clearAll: () =>
      enqueue(async () => {
        epoch += 1;
        const deleted = await deleteCacheDb();
        if (deleted) {
          cachedBytes = 0;
          entryCount = 0;
          usageInitialized = true;
          dbEmpty = true;
        } else {
          usageInitialized = false;
        }
        return deleted;
      }),
  };
}
