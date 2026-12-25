import { META_STORE } from '../shared/constants.ts';
import type { Mp4ManifestRecord } from '../shared/types.ts';
import { openCacheDb } from './idbConnection.ts';
import type { SegmentStore } from './segmentStore.ts';

const MANIFEST_PREFIX = 'mp4_manifest:';

export function buildMp4ManifestId(normalizedUrl: string): string {
  return `${MANIFEST_PREFIX}${normalizedUrl}`;
}

export function buildMp4ChunkKey(normalizedUrl: string, chunkIndex: number): string {
  return `mp4_chunk:${normalizedUrl}#${chunkIndex}`;
}

export async function getMp4Manifest(
  normalizedUrl: string,
): Promise<Mp4ManifestRecord | null> {
  const db = await openCacheDb();
  if (!db) {
    return null;
  }
  const id = buildMp4ManifestId(normalizedUrl);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(META_STORE, 'readonly');
      const req = tx.objectStore(META_STORE).get(id);
      req.onsuccess = () => resolve((req.result as Mp4ManifestRecord | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveMp4Manifest(manifest: Mp4ManifestRecord): Promise<boolean> {
  const db = await openCacheDb();
  if (!db) {
    return false;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(META_STORE, 'readwrite');
      tx.objectStore(META_STORE).put(manifest);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function getMissingChunkIndices(
  store: SegmentStore,
  manifest: Mp4ManifestRecord,
): Promise<number[]> {
  const missing: number[] = [];
  for (let i = 0; i < manifest.chunkCount; i += 1) {
    const key = buildMp4ChunkKey(manifest.normalizedUrl, i);
    const exists = await store.has(key);
    if (!exists) {
      missing.push(i);
    }
  }
  return missing;
}

export async function assembleCachedBlob(
  store: SegmentStore,
  manifest: Mp4ManifestRecord,
): Promise<Blob | null> {
  const parts: ArrayBuffer[] = [];
  for (let i = 0; i < manifest.chunkCount; i += 1) {
    const key = buildMp4ChunkKey(manifest.normalizedUrl, i);
    const record = await store.get(key);
    if (!record) {
      return null;
    }
    parts.push(record.data);
  }
  return new Blob(parts, { type: manifest.contentType || 'video/mp4' });
}
