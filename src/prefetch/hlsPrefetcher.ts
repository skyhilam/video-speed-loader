import type { SegmentStore } from '../cache/segmentStore.ts';
import type { DiagnosticsTracker } from '../shared/diagnostics.ts';
import { parseHlsMediaPlaylist } from '../shared/hlsParser.ts';
import type { SegmentPutInput } from '../shared/types.ts';
import { normalizeMediaUrl } from '../shared/urlNormalizer.ts';
import {
  pruneAndEnqueueWindow,
  startSegmentPrefetch,
  type PlaylistEntry,
  type PlaylistState,
} from './hlsSegmentFetcher.ts';
import type { InFlightRegistry } from './inFlightRegistry.ts';

export interface HlsPrefetcherDeps {
  store: Pick<SegmentStore, 'has' | 'put' | 'getEpoch'>;
  inFlight: InFlightRegistry<SegmentPutInput | null>;
  fetchRaw: (url: string, init: RequestInit) => Promise<Response>;
  isEnabled: () => boolean;
  getConcurrency: () => number;
  getLookahead: () => number;
  getMaxCacheBytes?: () => number;
  blockedKeyUrls?: Set<string>;
  diagnostics?: DiagnosticsTracker;
  onPrefetched: () => void;
  now?: () => number;
}

export interface HlsPrefetcher {
  onPlaylist: (baseUrl: string, playlistText: string) => void;
  onSegmentRequested: (normalizedKey: string) => void;
  onConfigChanged: () => void;
  clear: () => void;
}

function getSafeOrigin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

export function createHlsPrefetcher(deps: HlsPrefetcherDeps): HlsPrefetcher {
  const getNow = deps.now ?? (() => Date.now());
  const getMaxBytes = deps.getMaxCacheBytes ?? (() => 500 * 1024 * 1024);
  const playlists = new Map<string, PlaylistState>();
  const originBackoffUntil = new Map<string, number>();
  const keyToLoc = new Map<string, { playlistId: string; index: number }>();
  const queue: Array<{ playlistId: string; key: string }> = [];
  const queuedKeys = new Set<string>();
  let activeCount = 0;

  const isBackedOff = (state: PlaylistState): boolean =>
    getNow() < state.backoffUntil || getNow() < (originBackoffUntil.get(state.origin) ?? 0);

  const lookupLatestEntry = (state: PlaylistState, key: string): PlaylistEntry | null => {
    const loc = keyToLoc.get(key);
    if (loc && loc.playlistId === state.id) {
      const candidate = state.entries[loc.index];
      if (candidate && candidate.key === key) {
        return candidate;
      }
    }
    return state.entries.find((item) => item.key === key) ?? null;
  };

  const pumpQueue = (): void => {
    const maxConcurrency = Math.max(1, deps.getConcurrency());
    while (activeCount < maxConcurrency && queue.length > 0 && deps.isEnabled()) {
      const next = queue.shift();
      if (!next) {
        break;
      }
      queuedKeys.delete(next.key);
      const state = playlists.get(next.playlistId);
      const entry = state && !isBackedOff(state) ? lookupLatestEntry(state, next.key) : null;
      if (!state || !entry) {
        continue;
      }
      activeCount += 1;
      void startSegmentPrefetch({
        state, entry, originBackoffUntil, store: deps.store, inFlight: deps.inFlight,
        fetchRaw: deps.fetchRaw, getNow, getMaxCacheBytes: getMaxBytes,
        diagnostics: deps.diagnostics, onPrefetched: deps.onPrefetched,
      }).finally(() => {
        activeCount = Math.max(0, activeCount - 1);
        pumpQueue();
      });
    }
  };

  const clearQueue = (): void => {
    queue.length = 0;
    queuedKeys.clear();
  };

  return {
    onPlaylist: (baseUrl, playlistText) => {
      if (!deps.isEnabled()) {
        return;
      }
      const parsed = parseHlsMediaPlaylist(playlistText, baseUrl);
      if (deps.blockedKeyUrls) {
        parsed.keyUris.forEach((uri) => {
          if (deps.blockedKeyUrls && deps.blockedKeyUrls.size < 500) {
            deps.blockedKeyUrls.add(uri);
          }
        });
      }
      if (parsed.isMaster || parsed.segments.length === 0) { return; }
      const playlistId = normalizeMediaUrl(baseUrl);
      for (const [oldKey, loc] of keyToLoc.entries()) {
        if (loc.playlistId === playlistId) { keyToLoc.delete(oldKey); }
      }
      const entries = parsed.segments.map((url) => ({ url, key: normalizeMediaUrl(url) }));
      const existing = playlists.get(playlistId);
      const reset = existing?.backoffReason === '403';
      playlists.set(playlistId, {
        id: playlistId, origin: getSafeOrigin(baseUrl), entries,
        backoffUntil: reset ? 0 : (existing?.backoffUntil ?? 0),
        backoffReason: reset ? 'none' : (existing?.backoffReason ?? 'none'),
      });
      entries.forEach((entry, index) => keyToLoc.set(entry.key, { playlistId, index }));
    },
    onSegmentRequested: (normalizedKey) => {
      if (!deps.isEnabled()) {
        return;
      }
      const loc = keyToLoc.get(normalizedKey);
      const state = loc ? playlists.get(loc.playlistId) : undefined;
      if (!loc || !state || isBackedOff(state)) {
        return;
      }
  const winSize = Math.max(1, deps.getLookahead());
      const win = state.entries.slice(loc.index + 1, loc.index + 1 + winSize);
      pruneAndEnqueueWindow(queue, queuedKeys, deps.inFlight, state.id, normalizedKey, win);
      pumpQueue();
    },
    onConfigChanged: () => {
      if (!deps.isEnabled()) { clearQueue(); deps.inFlight.abortUnawaited(new Set()); return; }
      const limit = Math.max(1, deps.getLookahead());
      while (queue.length > limit) {
        const dropped = queue.pop();
        if (dropped) { queuedKeys.delete(dropped.key); }
      }
      pumpQueue();
    },
    clear: () => { playlists.clear(); originBackoffUntil.clear(); keyToLoc.clear(); clearQueue(); },
  };
}
