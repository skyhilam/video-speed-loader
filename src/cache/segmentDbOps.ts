import { ACCESS_TIME_UPDATE_INTERVAL_MS, SEGMENTS_STORE } from '../shared/constants.ts';
import type { CachedSegmentRecord } from '../shared/types.ts';

export interface AtomicPutResult {
  ok: boolean;
  existed: boolean;
  sizeDelta: number;
  error?: unknown;
}

function safeSize(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

function touchAccessTime(db: IDBDatabase, record: CachedSegmentRecord, now: number): void {
  try {
    const tx = db.transaction(SEGMENTS_STORE, 'readwrite');
    tx.objectStore(SEGMENTS_STORE).put({ ...record, lastAccessedAt: now });
  } catch {
    // 懶更新失敗不影響正常讀取播放
  }
}

export function readSegmentRecord(
  db: IDBDatabase,
  key: string,
): Promise<CachedSegmentRecord | null> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(SEGMENTS_STORE, 'readonly');
      const req = tx.objectStore(SEGMENTS_STORE).get(key);
      req.onsuccess = () => {
        const record = req.result as CachedSegmentRecord | undefined;
        if (!record) {
          resolve(null);
          return;
        }
        const now = Date.now();
        if (now - record.lastAccessedAt >= ACCESS_TIME_UPDATE_INTERVAL_MS) {
          touchAccessTime(db, record, now);
        }
        resolve(record);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function hasSegmentKey(db: IDBDatabase, key: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(SEGMENTS_STORE, 'readonly');
      const req = tx.objectStore(SEGMENTS_STORE).getKey(key);
      req.onsuccess = () => resolve(req.result !== undefined);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

// 單一 transaction 內讀取舊紀錄並覆寫，避免 TOCTOU 雙倍累計與容量漂移
export function putSegmentAtomic(
  db: IDBDatabase,
  record: CachedSegmentRecord,
): Promise<AtomicPutResult> {
  return new Promise((resolve) => {
    let existed = false;
    let sizeDelta = record.size;
    try {
      const tx = db.transaction(SEGMENTS_STORE, 'readwrite');
      const store = tx.objectStore(SEGMENTS_STORE);
      const getReq = store.get(record.key);
      getReq.onsuccess = () => {
        const prev = getReq.result as Partial<CachedSegmentRecord> | undefined;
        if (prev) {
          existed = true;
          sizeDelta = record.size - safeSize(prev.size);
        }
        store.put(record);
      };
      tx.oncomplete = () => resolve({ ok: true, existed, sizeDelta });
      tx.onerror = () => resolve({ ok: false, existed: false, sizeDelta: 0, error: tx.error });
      tx.onabort = () => resolve({ ok: false, existed: false, sizeDelta: 0, error: tx.error });
    } catch (error) {
      resolve({ ok: false, existed: false, sizeDelta: 0, error });
    }
  });
}
