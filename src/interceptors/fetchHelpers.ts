import {
  MAX_PLAYLIST_BYTES,
  MAX_SINGLE_SEGMENT_BYTES,
  MAX_SINGLE_SEGMENT_RATIO,
} from '../shared/constants.ts';
import type { DiagnosticsTracker } from '../shared/diagnostics.ts';
import { canStoreSegment } from '../shared/lruPlanner.ts';
import { readBodyWithLimit, readTextWithLimit } from '../shared/streamLimit.ts';
import type { CachedSegmentRecord, SegmentPutInput } from '../shared/types.ts';

export function resolveRequestUrl(input: RequestInfo | URL): string {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  try {
    return new URL(raw, window.location.href).href;
  } catch {
    return raw;
  }
}

export function resolveMethod(input: RequestInfo | URL, init?: RequestInit): string {
  return init?.method ?? (input instanceof Request ? input.method : 'GET');
}

export function resolveRequestHeader(
  name: string,
  input: RequestInfo | URL,
  init?: RequestInit,
): string | null {
  if (init?.headers) {
    const val = new Headers(init.headers).get(name);
    if (val) {
      return val;
    }
  }
  return input instanceof Request ? input.headers.get(name) : null;
}

export function hasNoStoreDirective(cacheControl: string | null): boolean {
  if (!cacheControl) {
    return false;
  }
  const lower = cacheControl.toLowerCase();
  return lower.includes('no-store') || lower.includes('private');
}

export function createInFlightDeferred(): {
  promise: Promise<SegmentPutInput | null>;
  resolve: (value: SegmentPutInput | null) => void;
} {
  let resolveFn: (value: SegmentPutInput | null) => void = () => undefined;
  const promise = new Promise<SegmentPutInput | null>((resolve) => {
    resolveFn = resolve;
  });
  return { promise, resolve: resolveFn };
}

export function buildResponseFromData(
  data: SegmentPutInput | CachedSegmentRecord,
  cloneBuffer: boolean,
): Response {
  const headers = new Headers();
  headers.set('content-type', data.contentType || 'application/octet-stream');
  if (data.contentRange) {
    headers.set('content-range', data.contentRange);
  }
  headers.set('x-vsl-cache', 'hit');
  const status = data.status === 206 ? 206 : 200;
  return new Response(cloneBuffer ? data.data.slice(0) : data.data, { status, headers });
}

export async function readLimitedSegmentBuffer(
  response: Response,
  maxCacheBytes: number,
): Promise<ArrayBuffer | null> {
  const limit = Math.min(
    MAX_SINGLE_SEGMENT_BYTES,
    Math.floor(maxCacheBytes * MAX_SINGLE_SEGMENT_RATIO),
  );
  const len = Number.parseInt(response.headers.get('content-length') ?? '0', 10);
  if (len > 0 && !canStoreSegment(len, maxCacheBytes)) {
    return null;
  }
  const bytes = await readBodyWithLimit(response, limit);
  if (!bytes || !canStoreSegment(bytes.byteLength, maxCacheBytes)) {
    return null;
  }
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export async function readLimitedPlaylistText(
  response: Response,
  diagnostics: DiagnosticsTracker,
): Promise<string | null> {
  try {
    return await readTextWithLimit(response.clone(), MAX_PLAYLIST_BYTES);
  } catch (error) {
    diagnostics.record('fetch_m3u8_read', error);
    return null;
  }
}
