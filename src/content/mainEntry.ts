import { createSegmentStore } from '../cache/segmentStore.ts';
import { installFetchInterceptor } from '../interceptors/fetchInterceptor.ts';
import { installXhrInterceptor } from '../interceptors/xhrInterceptor.ts';
import { createHlsPrefetcher } from '../prefetch/hlsPrefetcher.ts';
import { createInFlightRegistry } from '../prefetch/inFlightRegistry.ts';
import { createMp4RangePrefetcher } from '../prefetch/mp4RangePrefetcher.ts';
import { DEFAULT_SETTINGS, MB, MIN_CACHE_MB } from '../shared/constants.ts';
import { createDiagnostics } from '../shared/diagnostics.ts';
import type { MainRuntimeConfig, MediaKind, SegmentPutInput } from '../shared/types.ts';
import { createMainBridge, EMPTY_BRIDGE_RESULT } from './mainBridge.ts';
import { createMainStatsTracker } from './mainStats.ts';

const MAIN_GUARD = Symbol('vsl_main');

function bootstrapMainWorld(): void {
  const globalFlags = window as unknown as Record<symbol, boolean | undefined>;
  const origin = window.location.origin;
  if (globalFlags[MAIN_GUARD] || origin === 'null') {
    return;
  }
  globalFlags[MAIN_GUARD] = true;

  let config: MainRuntimeConfig = {
    enabled: DEFAULT_SETTINGS.enabled,
    maxCacheMb: DEFAULT_SETTINGS.maxCacheMb,
    concurrency: DEFAULT_SETTINGS.concurrency,
    lookaheadSegments: DEFAULT_SETTINGS.lookaheadSegments,
    revision: 0,
  };
  const blockedKeyUrls = new Set<string>();
  const diagnostics = createDiagnostics();
  const isEnabled = (): boolean => config.enabled;
  const getMaxCacheBytes = (): number => Math.max(MIN_CACHE_MB, config.maxCacheMb) * MB;
  const store = createSegmentStore(getMaxCacheBytes, diagnostics);
  const inFlight = createInFlightRegistry<SegmentPutInput | null>();

  let bridgeRef: ReturnType<typeof createMainBridge> | null = null;
  const stats = createMainStatsTracker(window.location.origin, store, diagnostics, () => {
    bridgeRef?.scheduleStatsReport();
  });

  const initialFetch = window.fetch.bind(window);
  let rawFetch: (url: string, init: RequestInit) => Promise<Response> = (url, init) =>
    initialFetch(url, init);

  const hlsPrefetcher = createHlsPrefetcher({
    store,
    inFlight,
    fetchRaw: (url, init) => rawFetch(url, init),
    isEnabled,
    getConcurrency: () => config.concurrency,
    getLookahead: () => config.lookaheadSegments,
    getMaxCacheBytes,
    blockedKeyUrls,
    diagnostics,
    onPrefetched: stats.bumpPrefetched,
  });

  const mp4Prefetcher = createMp4RangePrefetcher({
    store,
    fetchRaw: (url, init) => rawFetch(url, init),
    bridgeFetchRange: (url, range) => (
      bridgeRef ? bridgeRef.requestBgRangeFetch(url, range) : Promise.resolve(EMPTY_BRIDGE_RESULT)
    ),
    isEnabled,
    getMaxCacheBytes,
    getConcurrency: () => config.concurrency,
    diagnostics,
    onHit: () => stats.recordHit('direct_video'),
    onPrefetched: stats.bumpPrefetched,
    onDetectedDirectVideo: () => stats.recordKind('direct_video'),
  });

  const interceptorDeps = {
    store,
    inFlight,
    hlsPrefetcher,
    blockedKeyUrls,
    isEnabled,
    getMaxCacheBytes,
    diagnostics,
    onHit: (kind: MediaKind) => stats.recordHit(kind),
    onMiss: (kind: MediaKind) => stats.recordMiss(kind),
    onPlaylist: (kind: MediaKind) => stats.recordKind(kind),
  };

  rawFetch = installFetchInterceptor(interceptorDeps);
  installXhrInterceptor(interceptorDeps);

  bridgeRef = createMainBridge({
    onConfigUpdate: (next) => {
      if (next.revision < config.revision) {
        return;
      }
      const prevMax = config.maxCacheMb;
      config = next;
      hlsPrefetcher.onConfigChanged();
      if (!next.enabled) {
        mp4Prefetcher.abortAll();
      }
      if (next.maxCacheMb < prevMax) {
        void store.trimToLimit(getMaxCacheBytes());
      }
    },
    getStats: stats.snapshot,
    onClearCache: async () => {
      inFlight.clear();
      hlsPrefetcher.clear();
      mp4Prefetcher.clear();
      const deleted = await store.clearAll();
      if (deleted) {
        stats.reset();
        diagnostics.reset();
      }
      return deleted;
    },
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => mp4Prefetcher.start(), { once: true });
  } else {
    mp4Prefetcher.start();
  }
}

bootstrapMainWorld();
