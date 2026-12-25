import type { SegmentStore } from '../cache/segmentStore.ts';
import { hasNoStoreDirective } from '../interceptors/fetchHelpers.ts';
import {
  MAX_SINGLE_SEGMENT_BYTES,
  MAX_SINGLE_SEGMENT_RATIO,
  PREFETCH_BACKOFF_MS,
} from '../shared/constants.ts';
import type { DiagnosticsTracker } from '../shared/diagnostics.ts';
import { canStoreSegment } from '../shared/lruPlanner.ts';
import { readBodyWithLimit } from '../shared/streamLimit.ts';
import type { SegmentPutInput } from '../shared/types.ts';
import type { InFlightRegistry } from './inFlightRegistry.ts';

export interface PlaylistEntry {
  url: string;
  key: string;
}

export interface PlaylistState {
  id: string;
  origin: string;
  entries: PlaylistEntry[];
  backoffUntil: number;
  backoffReason: '403' | '429' | 'none';
}

export interface SegmentFetchParams {
  state: PlaylistState;
  entry: PlaylistEntry;
  originBackoffUntil: Map<string, number>;
  store: Pick<SegmentStore, 'has' | 'put' | 'getEpoch'>;
  inFlight: InFlightRegistry<SegmentPutInput | null>;
  fetchRaw: (url: string, init: RequestInit) => Promise<Response>;
  getNow: () => number;
  getMaxCacheBytes: () => number;
  diagnostics?: DiagnosticsTracker;
  onPrefetched: () => void;
}

function parseRetryAfterMs(header: string | null, now: number): number {
  if (!header) {
    return PREFETCH_BACKOFF_MS;
  }
  const trimmed = header.trim();
  if (/^\d+$/.test(trimmed)) {
    return Math.min(300_000, Math.max(1_000, Number.parseInt(trimmed, 10) * 1_000));
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return dateMs <= now ? 1_000 : Math.min(300_000, Math.max(1_000, dateMs - now));
  }
  return PREFETCH_BACKOFF_MS;
}

export function pruneAndEnqueueWindow(
  queue: Array<{ playlistId: string; key: string }>,
  queuedKeys: Set<string>,
  inFlight: InFlightRegistry<SegmentPutInput | null>,
  playlistId: string,
  normalizedKey: string,
  windowEntries: readonly PlaylistEntry[],
): void {
  const keepKeys = new Set<string>([normalizedKey, ...windowEntries.map((item) => item.key)]);
  inFlight.abortUnawaited(keepKeys);
  for (let i = queue.length - 1; i >= 0; i -= 1) {
    const item = queue[i];
    if (item && !keepKeys.has(item.key)) {
      queuedKeys.delete(item.key);
      queue.splice(i, 1);
    }
  }
  for (const entry of windowEntries) {
    if (!queuedKeys.has(entry.key) && !inFlight.has(entry.key)) {
      queuedKeys.add(entry.key);
      queue.push({ playlistId, key: entry.key });
    }
  }
}

export function startSegmentPrefetch(params: SegmentFetchParams): Promise<void> {
  const { state, entry, originBackoffUntil, store, inFlight, fetchRaw, getNow } = params;
  const now = getNow();
  const originBlocked = now < (originBackoffUntil.get(state.origin) ?? 0);
  if (now < state.backoffUntil || originBlocked || inFlight.has(entry.key)) {
    return Promise.resolve();
  }
  const expectedEpoch = store.getEpoch();
  const controller = new AbortController();
  const maxBytes = params.getMaxCacheBytes();
  const segLimit = Math.min(
    MAX_SINGLE_SEGMENT_BYTES,
    Math.floor(maxBytes * MAX_SINGLE_SEGMENT_RATIO),
  );
  const task = (async (): Promise<SegmentPutInput | null> => {
    try {
      if ((await store.has(entry.key)) || controller.signal.aborted) {
        return null;
      }
      const res = await fetchRaw(entry.url, { method: 'GET', signal: controller.signal });
      if (res.status === 429 || res.status === 403) {
        const delay = parseRetryAfterMs(res.headers.get('retry-after'), getNow());
        const until = getNow() + delay;
        if (res.status === 429) {
          state.backoffReason = '429';
          state.backoffUntil = Math.max(state.backoffUntil, until);
          originBackoffUntil.set(state.origin, until);
        } else if (state.backoffReason !== '429' || getNow() >= state.backoffUntil) {
          state.backoffReason = '403';
          state.backoffUntil = until;
        }
        await res.body?.cancel().catch(() => undefined);
        return null;
      }
      const noStore = hasNoStoreDirective(res.headers.get('cache-control'));
      if (!res.ok || res.type === 'opaque' || noStore) {
        await res.body?.cancel().catch(() => undefined);
        return null;
      }
      const len = Number.parseInt(res.headers.get('content-length') ?? '0', 10);
      if (len > 0 && !canStoreSegment(len, maxBytes)) {
        await res.body?.cancel().catch(() => undefined);
        return null;
      }
      const bytes = await readBodyWithLimit(res, segLimit);
      if (!bytes || controller.signal.aborted || !canStoreSegment(bytes.byteLength, maxBytes)) {
        return null;
      }
      const data = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
      const rec: SegmentPutInput = {
        key: entry.key, url: entry.url,
        contentType: res.headers.get('content-type') ?? 'video/mp2t',
        status: res.status, contentRange: res.headers.get('content-range'), data,
      };
      if (await store.put(rec, expectedEpoch)) {
        params.onPrefetched();
        return rec;
      }
      return null;
    } catch (error) {
      if (!controller.signal.aborted) {
        params.diagnostics?.record('hls_prefetch_err', error);
      }
      return null;
    }
  })();
  return inFlight.track(entry.key, task, controller).then(() => undefined);
}
