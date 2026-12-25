import assert from 'node:assert/strict';
import test from 'node:test';

import type { SegmentStore } from '../src/cache/segmentStore.ts';
import { installXhrInterceptor } from '../src/interceptors/xhrInterceptor.ts';
import { createInFlightRegistry } from '../src/prefetch/inFlightRegistry.ts';
import { createDiagnostics } from '../src/shared/diagnostics.ts';
import type { CachedSegmentRecord, SegmentPutInput } from '../src/shared/types.ts';

class FakeProgressEvent extends Event {}

class FakeCacheXhr extends EventTarget {
  responseType: XMLHttpRequestResponseType = 'arraybuffer';
  response: unknown = null;
  responseText = '';
  responseURL = '';
  readyState = 0;
  status = 0;
  statusText = '';
  lastAsync = true;
  private headers = new Map<string, string>();
  private reqHeaders = new Map<string, string>();
  open(_m: string, url: string | URL, async = true): void {
    this.responseURL = String(url);
    this.lastAsync = async;
    this.readyState = 1;
  }
  setRequestHeader(name: string, value: string): void {
    this.reqHeaders.set(name.toLowerCase(), value);
  }
  getResponseHeader(name: string): string | null {
    return this.headers.get(name.toLowerCase()) ?? null;
  }
  getAllResponseHeaders(): string {
    return '';
  }
  abort(): void {
    this.dispatchEvent(new ProgressEvent('abort'));
  }
  send(): void {
    queueMicrotask(() => {
      this.status = 206;
      this.headers.set('content-type', 'video/iso.segment');
      this.headers.set('content-range', 'bytes 0-3/8');
      this.response = new Uint8Array([10, 20, 30, 40]).buffer;
      this.readyState = 4;
      this.dispatchEvent(new Event('readystatechange'));
      this.dispatchEvent(new ProgressEvent('load'));
    });
  }
}

function runXhr(url: string, responseType: XMLHttpRequestResponseType): Promise<FakeCacheXhr> {
  return new Promise((resolve) => {
    const xhr = new FakeCacheXhr();
    xhr.responseType = responseType;
    xhr.addEventListener('load', () => resolve(xhr), { once: true });
    xhr.open('GET', url, true);
    xhr.setRequestHeader('Range', 'bytes=0-3');
    xhr.send();
  });
}

test('XHR 攔截器支援 miss 寫入並於簽名輪換後命中 arraybuffer 與 blob', async () => {
  const origWindow = globalThis.window;
  const origXhr = globalThis.XMLHttpRequest;
  const origProgress = (globalThis as Record<string, unknown>).ProgressEvent;
  const mem = new Map<string, CachedSegmentRecord>();
  let hits = 0;
  let misses = 0;

  Object.defineProperty(globalThis, 'ProgressEvent', {
    configurable: true,
    value: FakeProgressEvent,
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: { href: 'https://video.example.com/' } },
  });
  Object.defineProperty(globalThis, 'XMLHttpRequest', {
    configurable: true,
    value: FakeCacheXhr,
  });

  try {
    const store: SegmentStore = {
      get: async (key) => mem.get(key) ?? null,
      has: async (key) => mem.has(key),
      put: async (rec) => {
        mem.set(rec.key, {
          ...rec,
          size: rec.data.byteLength,
          createdAt: Date.now(),
          lastAccessedAt: Date.now(),
        });
        return true;
      },
      trimToLimit: async () => undefined,
      getUsage: async () => ({ cachedBytes: 0, entryCount: mem.size }),
      getEpoch: () => 0,
      clearAll: async () => {
        mem.clear();
        return true;
      },
    };
    installXhrInterceptor({
      store,
      inFlight: createInFlightRegistry<SegmentPutInput | null>(),
      hlsPrefetcher: {
        onPlaylist: () => undefined,
        onSegmentRequested: () => undefined,
        onConfigChanged: () => undefined,
        clear: () => undefined,
      },
      blockedKeyUrls: new Set(),
      isEnabled: () => true,
      getMaxCacheBytes: () => 500 * 1024 * 1024,
      diagnostics: createDiagnostics(),
      onHit: () => { hits += 1; },
      onMiss: () => { misses += 1; },
      onPlaylist: () => undefined,
    });

    const base = '/bili/upgcxcode/1/2/v.m4s';
    const miss = await runXhr(`${base}?e=1&deadline=100&trid=a`, 'arraybuffer');
    assert.equal(miss.getResponseHeader('x-vsl-cache'), null);
    await new Promise((r) => setTimeout(r, 20));

    const hitAb = await runXhr(`${base}?e=1&deadline=999&trid=b`, 'arraybuffer');
    assert.equal(hitAb.getResponseHeader('x-vsl-cache'), 'hit');
    assert.equal((hitAb.response as ArrayBuffer).byteLength, 4);

    const hitBlob = await runXhr(`${base}?e=1&deadline=888&trid=c`, 'blob');
    assert.equal(hitBlob.getResponseHeader('x-vsl-cache'), 'hit');
    assert.equal((hitBlob.response as Blob).size, 4);

    const diffE = await runXhr(`${base}?e=2&deadline=100&trid=d`, 'arraybuffer');
    assert.equal(diffE.getResponseHeader('x-vsl-cache'), null);
    assert.equal(hits, 2);
    assert.equal(misses, 2);
  } finally {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: origWindow });
    Object.defineProperty(globalThis, 'XMLHttpRequest', { configurable: true, value: origXhr });
    Object.defineProperty(globalThis, 'ProgressEvent', {
      configurable: true,
      value: origProgress,
    });
  }
});
