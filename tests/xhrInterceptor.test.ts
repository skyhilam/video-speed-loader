import assert from 'node:assert/strict';
import test from 'node:test';

import type { SegmentStore } from '../src/cache/segmentStore.ts';
import { installXhrInterceptor } from '../src/interceptors/xhrInterceptor.ts';
import { createInFlightRegistry } from '../src/prefetch/inFlightRegistry.ts';
import { createDiagnostics } from '../src/shared/diagnostics.ts';
import type { SegmentPutInput } from '../src/shared/types.ts';

class FakeXhr extends EventTarget {
  responseType: XMLHttpRequestResponseType = 'arraybuffer';
  response: unknown = null;
  responseText = '';
  responseURL = '';
  readyState = 0;
  status = 0;
  statusText = '';
  sentCount = 0;
  lastAsync = true;
  open(_m: string, url: string | URL, async = true): void {
    this.responseURL = String(url);
    this.lastAsync = async;
    this.readyState = 1;
  }
  setRequestHeader(): void {
    return undefined;
  }
  getResponseHeader(): string | null {
    return null;
  }
  getAllResponseHeaders(): string {
    return '';
  }
  abort(): void {
    this.dispatchEvent(new ProgressEvent('abort'));
  }
  send(): void {
    this.sentCount += 1;
    this.status = 200;
    this.responseText = 'sync-ok';
    this.readyState = 4;
  }
}

class FakeProgressEvent extends Event {}

test('XHR 攔截器旁路同步 XHR 且在等待快取期間 abort 不會漏出 load', async () => {
  const origWindow = globalThis.window;
  const origXhr = globalThis.XMLHttpRequest;
  const origProgress = (globalThis as Record<string, unknown>).ProgressEvent;
  let releaseGet: () => void = () => undefined;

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
    value: FakeXhr,
  });

  try {
    const store: SegmentStore = {
      get: () =>
        new Promise((resolve) => {
          releaseGet = () => resolve(null);
        }),
      has: async () => false,
      put: async () => true,
      trimToLimit: async () => undefined,
      getUsage: async () => ({ cachedBytes: 0, entryCount: 0 }),
      getEpoch: () => 0,
      clearAll: async () => true,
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
      onHit: () => undefined,
      onMiss: () => undefined,
      onPlaylist: () => undefined,
    });

    const syncXhr = new FakeXhr();
    syncXhr.open('GET', '/bili/upgcxcode/1/2/v.m4s', false);
    syncXhr.send();
    assert.equal(syncXhr.status, 200);
    assert.equal(syncXhr.sentCount, 1);

    const asyncXhr = new FakeXhr();
    let abortedEvents = 0;
    let loadEvents = 0;
    asyncXhr.addEventListener('abort', () => {
      abortedEvents += 1;
    });
    asyncXhr.addEventListener('load', () => {
      loadEvents += 1;
    });
    asyncXhr.open('GET', '/bili/upgcxcode/1/2/v.m4s', true);
    asyncXhr.send();
    asyncXhr.abort();
    releaseGet();
    await new Promise((r) => setImmediate(r));
    assert.equal(abortedEvents, 1);
    assert.equal(loadEvents, 0);
    assert.equal(asyncXhr.sentCount, 0);
  } finally {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: origWindow });
    Object.defineProperty(globalThis, 'XMLHttpRequest', { configurable: true, value: origXhr });
    Object.defineProperty(globalThis, 'ProgressEvent', {
      configurable: true,
      value: origProgress,
    });
  }
});
