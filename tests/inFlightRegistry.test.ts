import assert from 'node:assert/strict';
import test from 'node:test';

import { createInFlightRegistry } from '../src/prefetch/inFlightRegistry.ts';

test('並發去重：重複追蹤相同鍵會回傳同一個 Promise', async () => {
  const registry = createInFlightRegistry<string>();
  let resolveFn: (value: string) => void = () => undefined;
  const p1 = new Promise<string>((resolve) => {
    resolveFn = resolve;
  });
  const tracked1 = registry.track('seg1', p1);
  const tracked2 = registry.track('seg1', Promise.resolve('other'));
  assert.equal(tracked1, tracked2);
  assert.equal(registry.size(), 1);
  resolveFn('ok');
  assert.equal(await tracked1, 'ok');
  assert.equal(registry.size(), 0);
});

test('abortUnawaited 會跳過播放器正在等待及保留集合內嘅任務', () => {
  const registry = createInFlightRegistry<string>();
  const c1 = new AbortController();
  const c2 = new AbortController();
  const c3 = new AbortController();

  void registry.track('keep', new Promise<string>(() => undefined), c1);
  void registry.track('waited', new Promise<string>(() => undefined), c2);
  void registry.track('stale', new Promise<string>(() => undefined), c3);

  const release = registry.attachWaiter('waited');
  const aborted = registry.abortUnawaited(new Set(['keep']));

  assert.equal(aborted, 1);
  assert.equal(c1.signal.aborted, false);
  assert.equal(c2.signal.aborted, false);
  assert.equal(c3.signal.aborted, true);
  release();
});
