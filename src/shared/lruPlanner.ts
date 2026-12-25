import {
  LRU_TARGET_RATIO,
  MAX_SINGLE_SEGMENT_BYTES,
  MAX_SINGLE_SEGMENT_RATIO,
} from './constants.ts';

export interface LruCandidate {
  key: string;
  size: number;
  lastAccessedAt: number;
}

export function canStoreSegment(segmentSize: number, maxCacheBytes: number): boolean {
  if (segmentSize <= 0 || maxCacheBytes <= 0) {
    return false;
  }
  const allowedMax = Math.min(
    MAX_SINGLE_SEGMENT_BYTES,
    Math.floor(maxCacheBytes * MAX_SINGLE_SEGMENT_RATIO),
  );
  return segmentSize <= allowedMax;
}

export function computeBytesToFree(
  currentTotalBytes: number,
  incomingBytes: number,
  maxCacheBytes: number,
): number {
  if (currentTotalBytes + incomingBytes <= maxCacheBytes) {
    return 0;
  }
  const targetTotal = Math.floor(maxCacheBytes * LRU_TARGET_RATIO);
  return Math.max(0, currentTotalBytes + incomingBytes - targetTotal);
}

export function planLruEvictions(
  candidates: readonly LruCandidate[],
  currentTotalBytes: number,
  incomingBytes: number,
  maxCacheBytes: number,
): string[] {
  const bytesToFree = computeBytesToFree(currentTotalBytes, incomingBytes, maxCacheBytes);
  if (bytesToFree <= 0) {
    return [];
  }

  const sorted = [...candidates].sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);
  const keysToEvict: string[] = [];
  let freed = 0;

  for (const item of sorted) {
    if (freed >= bytesToFree) {
      break;
    }
    keysToEvict.push(item.key);
    freed += item.size;
  }

  return keysToEvict;
}
