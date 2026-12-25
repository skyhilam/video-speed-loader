import assert from 'node:assert/strict';
import test from 'node:test';

import type { SegmentStore } from '../src/cache/segmentStore.ts';
import { installFetchInterceptor } from '../src/interceptors/fetchInterceptor.ts';
import { createInFlightRegistry } from '../src/prefetch/inFlightRegistry.ts';
import { createDiagnostics } from '../src/shared/diagnostics.ts';
import type { CachedSegmentRecord, SegmentPutInput } from '../src/shared/types.ts';

function createMemoryStore(): SegmentStore {
  const map = new Map<string, CachedSegmentRecord>();
  let epoch = 0;
  return {
    get: async (key) => map.get(key) ?? null,
    has: async (key) => map.has(key),
    put: async (input, expectedEpoch) => {
      if (expectedEpoch !== undefined && expectedEpoch !== epoch) {
        return false;
      }
      map.set(input.key, {
        ...input,
        size: input.data.byteLength,
        createdAt: Date.now(),
        lastAccessedAt: Date.now(),
      });
      return true;
    },
    trimToLimit: async () => undefined,
    getUsage: async () => ({ cachedBytes: 0, entryCount: map.size }),
    getEpoch: () => epoch,
    clearAll: async () => {
      epoch += 1;
      map.clear();
      return true;
    },
  };
}

test('相對路徑 HLS 分片可正確解析、快取、換 token 秒讀與真 in-flight 去重', async () => {
  const origWindow = globalThis.window;
  let serverCalls = 0;
  let hits = 0;
  let misses = 0;

  const mockFetch = async (): Promise<Response> => {
    serverCalls += 1;
    await new Promise((r) => setTimeout(r, 10));
    return new Response(new Uint8Array([10, 20, 30, 40]), {
      status: 200,
      headers: { 'content-type': 'video/mp2t', 'content-length': '4' },
    });
  };

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: { href: 'https://video.example.com/watch' }, fetch: mockFetch },
  });

  try {
    const store = createMemoryStore();
    installFetchInterceptor({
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
      onHit: () => {
        hits += 1;
      },
      onMiss: () => {
        misses += 1;
      },
      onPlaylist: () => undefined,
    });

    const [a, b] = await Promise.all([
      window.fetch('/hls/seg_0.ts?token=aaa'),
      window.fetch('/hls/seg_0.ts?token=bbb'),
    ]);
    await a.arrayBuffer();
    await b.arrayBuffer();
    await new Promise((r) => setImmediate(r));
    const c = await window.fetch('/hls/seg_0.ts?token=ccc');

    assert.equal(serverCalls, 1);
    assert.equal(misses, 1);
    assert.equal(hits, 2);
    assert.equal(c.headers.get('x-vsl-cache'), 'hit');

    // Authorization 請求不可快取
    await window.fetch('/hls/seg_auth.ts', { headers: { Authorization: 'Bearer secret' } });
    assert.equal(serverCalls, 2);
  } finally {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: origWindow });
  }
});
