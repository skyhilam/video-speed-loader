import assert from 'node:assert/strict';
import test from 'node:test';

import { createHlsPrefetcher } from '../src/prefetch/hlsPrefetcher.ts';
import { createInFlightRegistry } from '../src/prefetch/inFlightRegistry.ts';
import type { SegmentPutInput } from '../src/shared/types.ts';
import { normalizeMediaUrl } from '../src/shared/urlNormalizer.ts';

function makePlaylist(count: number, token = 't1'): string {
  const lines = ['#EXTM3U'];
  for (let i = 0; i < count; i += 1) {
    lines.push('#EXTINF:4.0,', `seg_${i}.ts?token=${token}`);
  }
  return lines.join('\n');
}

function createVoidDeferred(): { promise: Promise<undefined>; resolve: () => void } {
  let resolveFn: () => void = () => undefined;
  const promise = new Promise<undefined>((resolve) => {
    resolveFn = () => resolve(undefined);
  });
  return { promise, resolve: resolveFn };
}

test('依並發上限預載滑動視窗並略過已快取分片（確定性 barrier）', async () => {
  const stored = new Set<string>([normalizeMediaUrl('https://cdn.example.com/hls/seg_1.ts')]);
  const fetched: string[] = [];
  const gates = new Map<string, () => void>();
  let prefetched = 0;
  const done = createVoidDeferred();

  const prefetcher = createHlsPrefetcher({
    store: {
      has: async (key) => stored.has(key),
      put: async (input) => {
        stored.add(input.key);
        return true;
      },
      getEpoch: () => 0,
    },
    inFlight: createInFlightRegistry<SegmentPutInput | null>(),
    fetchRaw: async (url) => {
      fetched.push(url);
      const gate = createVoidDeferred();
      gates.set(url, gate.resolve);
      await gate.promise;
      return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
    },
    isEnabled: () => true,
    getConcurrency: () => 2,
    getLookahead: () => 4,
    onPrefetched: () => {
      prefetched += 1;
      if (prefetched === 3) {
        done.resolve();
      }
    },
  });

  prefetcher.onPlaylist('https://cdn.example.com/hls/index.m3u8?token=t1', makePlaylist(8));
  prefetcher.onSegmentRequested(normalizeMediaUrl('https://cdn.example.com/hls/seg_0.ts'));
  await Promise.resolve();
  for (let round = 0; round < 6; round += 1) {
    await new Promise((r) => setImmediate(r));
    for (const release of gates.values()) {
      release();
    }
    gates.clear();
  }
  await done.promise;

  assert.equal(prefetched, 3);
  assert.deepEqual(fetched, [
    'https://cdn.example.com/hls/seg_2.ts?token=t1',
    'https://cdn.example.com/hls/seg_3.ts?token=t1',
    'https://cdn.example.com/hls/seg_4.ts?token=t1',
  ]);
});

test('HTTP 403 鎖定於續期新清單時會解除退避，429 遵守 Retry-After', async () => {
  let calls = 0;
  let fakeNow = 10_000;
  let statusToReturn = 403;

  const prefetcher = createHlsPrefetcher({
    store: { has: async () => false, put: async () => true, getEpoch: () => 0 },
    inFlight: createInFlightRegistry<SegmentPutInput | null>(),
    fetchRaw: async () => {
      calls += 1;
      const headers = statusToReturn === 429 ? { 'retry-after': '10' } : undefined;
      return new Response('', { status: statusToReturn, headers });
    },
    isEnabled: () => true,
    getConcurrency: () => 1,
    getLookahead: () => 2,
    onPrefetched: () => undefined,
    now: () => fakeNow,
  });

  prefetcher.onPlaylist('https://cdn.example.com/hls/index.m3u8?token=old', makePlaylist(5, 'old'));
  prefetcher.onSegmentRequested(normalizeMediaUrl('https://cdn.example.com/hls/seg_0.ts'));
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(calls, 1);

  statusToReturn = 429;
  prefetcher.onPlaylist('https://cdn.example.com/hls/index.m3u8?token=new', makePlaylist(5, 'new'));
  prefetcher.onSegmentRequested(normalizeMediaUrl('https://cdn.example.com/hls/seg_0.ts'));
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(calls, 2);

  fakeNow += 5_000;
  prefetcher.onSegmentRequested(normalizeMediaUrl('https://cdn.example.com/hls/seg_0.ts'));
  await new Promise((r) => setImmediate(r));
  assert.equal(calls, 2);
});
