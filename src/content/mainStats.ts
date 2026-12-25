import type { SegmentStore } from '../cache/segmentStore.ts';
import type { DiagnosticsTracker } from '../shared/diagnostics.ts';
import type { MediaKind, OriginCacheStats } from '../shared/types.ts';

export interface MainStatsTracker {
  recordKind: (kind: MediaKind) => void;
  recordHit: (kind: MediaKind) => void;
  recordMiss: (kind: MediaKind) => void;
  bumpPrefetched: () => void;
  reset: () => void;
  snapshot: () => Promise<OriginCacheStats>;
}

export function createMainStatsTracker(
  origin: string,
  store: SegmentStore,
  diagnostics: DiagnosticsTracker,
  onDirty: () => void,
): MainStatsTracker {
  let hitCount = 0;
  let missCount = 0;
  let prefetchedCount = 0;
  const activeKinds = new Set<MediaKind>();

  const recordKind = (kind: MediaKind): void => {
    if (kind !== 'ignored') {
      activeKinds.add(kind);
    }
  };

  return {
    recordKind: (kind) => {
      recordKind(kind);
      onDirty();
    },
    recordHit: (kind) => {
      recordKind(kind);
      hitCount += 1;
      onDirty();
    },
    recordMiss: (kind) => {
      recordKind(kind);
      missCount += 1;
      onDirty();
    },
    bumpPrefetched: () => {
      prefetchedCount += 1;
      onDirty();
    },
    reset: () => {
      hitCount = 0;
      missCount = 0;
      prefetchedCount = 0;
      activeKinds.clear();
    },
    snapshot: async () => {
      const usage = await store.getUsage();
      const diag = diagnostics.getSummary();
      return {
        origin,
        cachedBytes: usage.cachedBytes,
        entryCount: usage.entryCount,
        hitCount,
        missCount,
        prefetchedCount,
        activeKinds: Array.from(activeKinds),
        errorCount: diag.errorCount,
        lastError: diag.lastError,
        updatedAt: Date.now(),
      };
    },
  };
}
