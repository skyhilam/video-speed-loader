import type { SegmentStore } from '../cache/segmentStore.ts';
import type { HlsPrefetcher } from '../prefetch/hlsPrefetcher.ts';
import type { InFlightRegistry } from '../prefetch/inFlightRegistry.ts';
import type { DiagnosticsTracker } from '../shared/diagnostics.ts';
import { classifyMediaRequest, isCacheableMediaKind } from '../shared/mediaClassifier.ts';
import type { MediaKind, SegmentPutInput } from '../shared/types.ts';
import { normalizeMediaUrl } from '../shared/urlNormalizer.ts';
import {
  buildResponseFromData,
  createInFlightDeferred,
  hasNoStoreDirective,
  readLimitedPlaylistText,
  readLimitedSegmentBuffer,
  resolveMethod,
  resolveRequestHeader,
  resolveRequestUrl,
} from './fetchHelpers.ts';

export interface InterceptorDeps {
  store: SegmentStore;
  inFlight: InFlightRegistry<SegmentPutInput | null>;
  hlsPrefetcher: HlsPrefetcher;
  blockedKeyUrls: Set<string>;
  isEnabled: () => boolean;
  getMaxCacheBytes: () => number;
  diagnostics: DiagnosticsTracker;
  onHit: (kind: MediaKind) => void;
  onMiss: (kind: MediaKind) => void;
  onPlaylist: (kind: MediaKind) => void;
}

export function installFetchInterceptor(
  deps: InterceptorDeps,
): (url: string, init: RequestInit) => Promise<Response> {
  const originalFetch = window.fetch.bind(window);

  const interceptedFetch = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    if (!deps.isEnabled()) {
      return originalFetch(input, init);
    }
    let url: string;
    let kind: MediaKind;
    let rangeHeader: string | null;
    try {
      url = resolveRequestUrl(input);
      rangeHeader = resolveRequestHeader('range', input, init);
      if (resolveRequestHeader('authorization', input, init) || deps.blockedKeyUrls.has(url)) {
        return originalFetch(input, init);
      }
      kind = classifyMediaRequest(url, resolveMethod(input, init), null, rangeHeader);
    } catch (error) {
      deps.diagnostics.record('fetch_classify_err', error);
      return originalFetch(input, init);
    }
    if (kind === 'ignored') {
      return originalFetch(input, init);
    }
    if (kind === 'hls_playlist') {
      deps.onPlaylist(kind);
      const response = await originalFetch(input, init);
      if (response.ok && response.type !== 'opaque') {
        const text = await readLimitedPlaylistText(response, deps.diagnostics);
        if (text) {
          deps.hlsPrefetcher.onPlaylist(response.url || url, text);
        }
      }
      return response;
    }
    if (!isCacheableMediaKind(kind)) {
      return originalFetch(input, init);
    }

    const key = normalizeMediaUrl(url, rangeHeader);
    const playlistKey = normalizeMediaUrl(url);
    try {
      const cached = await deps.store.get(key);
      if (cached) {
        deps.onHit(kind);
        deps.hlsPrefetcher.onSegmentRequested(playlistKey);
        return buildResponseFromData(cached, false);
      }
      const pending = deps.inFlight.get(key);
      if (pending) {
        const release = deps.inFlight.attachWaiter(key);
        try {
          const result = await pending;
          if (result) {
            deps.onHit(kind);
            deps.hlsPrefetcher.onSegmentRequested(playlistKey);
            return buildResponseFromData(result, true);
          }
        } finally {
          release();
        }
      }
    } catch (error) {
      deps.diagnostics.record('fetch_cache_read', error);
    }

    // 被動主請求唔傳假 AbortController，避免 seek abortUnawaited 誤刪進行中去重鍵
    deps.onMiss(kind);
    const expectedEpoch = deps.store.getEpoch();
    const deferred = createInFlightDeferred();
    void deps.inFlight.track(key, deferred.promise);
    deps.hlsPrefetcher.onSegmentRequested(playlistKey);
    try {
      const response = await originalFetch(input, init);
      const okCache =
        (response.status === 200 || response.status === 206) &&
        response.type !== 'opaque' &&
        !hasNoStoreDirective(response.headers.get('cache-control'));
      if (!okCache) {
        deferred.resolve(null);
        return response;
      }
      void readLimitedSegmentBuffer(response.clone(), deps.getMaxCacheBytes())
        .then(async (data) => {
          if (!data) {
            deferred.resolve(null);
            return;
          }
          const rec: SegmentPutInput = {
            key,
            url: response.url || url,
            contentType: response.headers.get('content-type') ?? 'application/octet-stream',
            status: response.status,
            contentRange: response.headers.get('content-range'),
            data,
          };
          deferred.resolve((await deps.store.put(rec, expectedEpoch)) ? rec : null);
        })
        .catch((error) => {
          deps.diagnostics.record('fetch_cache_put', error);
          deferred.resolve(null);
        });
      return response;
    } catch (error) {
      deferred.resolve(null);
      throw error;
    }
  };

  window.fetch = interceptedFetch as typeof window.fetch;
  return (url: string, init: RequestInit) => originalFetch(url, init);
}
