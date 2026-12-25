import { MAX_SINGLE_SEGMENT_BYTES } from '../shared/constants.ts';
import type { MediaKind, SegmentPutInput } from '../shared/types.ts';
import type { InterceptorDeps } from './fetchInterceptor.ts';
import { hasNoStoreDirective } from './fetchHelpers.ts';

function isTextualContentType(ct: string): boolean {
  const lower = ct.toLowerCase();
  return lower.includes('mpegurl') || lower.includes('text/') || lower.includes('json');
}

export async function resolveCachedOrInFlight(
  key: string,
  deps: InterceptorDeps,
): Promise<{ record: SegmentPutInput; cloneBuffer: boolean } | null> {
  const cached = await deps.store.get(key);
  if (cached) {
    return { record: cached, cloneBuffer: false };
  }
  const pending = deps.inFlight.get(key);
  if (!pending) {
    return null;
  }
  const release = deps.inFlight.attachWaiter(key);
  try {
    const result = await pending;
    return result ? { record: result, cloneBuffer: true } : null;
  } finally {
    release();
  }
}

export function resolveAbsoluteXhrUrl(rawUrl: string | URL): string {
  if (rawUrl instanceof URL) {
    return rawUrl.href;
  }
  try {
    return new URL(rawUrl, window.location.href).href;
  } catch {
    return rawUrl;
  }
}

export function updateXhrHeader(
  state: { rangeHeader: string | null; hasAuth: boolean },
  name: string,
  value: string,
): void {
  const lower = name.toLowerCase();
  if (lower === 'range') {
    state.rangeHeader = state.rangeHeader ? `${state.rangeHeader}, ${value}` : value;
  } else if (lower === 'authorization') {
    state.hasAuth = true;
  }
}

export async function extractXhrArrayBuffer(
  xhr: XMLHttpRequest,
  contentType: string,
): Promise<ArrayBuffer | null> {
  if (xhr.responseType === 'arraybuffer' && xhr.response instanceof ArrayBuffer) {
    return xhr.response.byteLength <= MAX_SINGLE_SEGMENT_BYTES ? xhr.response : null;
  }
  if (xhr.responseType === 'blob' && xhr.response instanceof Blob) {
    return xhr.response.size <= MAX_SINGLE_SEGMENT_BYTES ? xhr.response.arrayBuffer() : null;
  }
  const isTextType = xhr.responseType === 'text' || xhr.responseType === '';
  if (isTextType && isTextualContentType(contentType)) {
    const text = typeof xhr.responseText === 'string' ? xhr.responseText : '';
    return text.length > 0 && text.length <= MAX_SINGLE_SEGMENT_BYTES
      ? new TextEncoder().encode(text).buffer
      : null;
  }
  return null;
}

export function clearXhrShimProps(xhr: XMLHttpRequest): void {
  const keys = [
    'readyState', 'status', 'statusText', 'response', 'responseText',
    'responseURL', 'getResponseHeader', 'getAllResponseHeaders',
  ];
  const record = xhr as unknown as Record<string, unknown>;
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(xhr, key)) {
      Reflect.deleteProperty(record, key);
    }
  }
}

export function attachXhrCachingListener(
  xhr: XMLHttpRequest,
  key: string,
  url: string,
  kind: MediaKind,
  expectedEpoch: number,
  deps: InterceptorDeps,
  onDone?: (record: SegmentPutInput | null) => void,
): void {
  let playlistParsed = false;
  const parsePlaylist = (): void => {
    if (playlistParsed || xhr.status < 200 || xhr.status >= 300) {
      return;
    }
    if (xhr.responseType !== '' && xhr.responseType !== 'text') {
      return;
    }
    const text = xhr.responseText;
    if (text) {
      playlistParsed = true;
      deps.hlsPrefetcher.onPlaylist(xhr.responseURL || url, text);
    }
  };
  if (kind === 'hls_playlist') {
    xhr.addEventListener('readystatechange', () => {
      if (xhr.readyState === 4) { parsePlaylist(); }
    });
    xhr.addEventListener('load', parsePlaylist, { once: true });
    return;
  }
  xhr.addEventListener('error', () => onDone?.(null), { once: true });
  xhr.addEventListener('abort', () => onDone?.(null), { once: true });
  xhr.addEventListener('load', () => {
    const snap = {
      status: xhr.status, url: xhr.responseURL || url,
      contentType: xhr.getResponseHeader('content-type') ?? 'application/octet-stream',
      contentRange: xhr.getResponseHeader('content-range'),
      cacheControl: xhr.getResponseHeader('cache-control'),
    };
    void (async () => {
      try {
        const okStatus = snap.status === 200 || snap.status === 206;
        if (!okStatus || hasNoStoreDirective(snap.cacheControl)) { onDone?.(null); return; }
        const data = await extractXhrArrayBuffer(xhr, snap.contentType);
        if (!data) { onDone?.(null); return; }
        const rec: SegmentPutInput = {
          key, url: snap.url, contentType: snap.contentType,
          status: snap.status, contentRange: snap.contentRange, data,
        };
        onDone?.((await deps.store.put(rec, expectedEpoch)) ? rec : null);
      } catch (error) {
        deps.diagnostics.record('xhr_cache_put', error);
        onDone?.(null);
      }
    })();
  }, { once: true });
}
