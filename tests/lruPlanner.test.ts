import assert from 'node:assert/strict';
import test from 'node:test';

import {
  canStoreSegment,
  computeBytesToFree,
  planLruEvictions,
} from '../src/shared/lruPlanner.ts';

const MB = 1024 * 1024;

test('canStoreSegment 拒絕超過單片上限或非正數容量', () => {
  assert.equal(canStoreSegment(0, 500 * MB), false);
  assert.equal(canStoreSegment(10 * MB, 500 * MB), true);
  assert.equal(canStoreSegment(60 * MB, 500 * MB), false);
  assert.equal(canStoreSegment(30 * MB, 100 * MB), false);
});

test('computeBytesToFree 計算超出上限至 90% 水位需釋放字節', () => {
  assert.equal(computeBytesToFree(20, 30, 100), 0);
  assert.equal(computeBytesToFree(80, 30, 100), 20);
  assert.equal(computeBytesToFree(80, 40, 100), 30);
});

test('容量超出時按最舊存取時間淘汰至 90% 水位', () => {
  const candidates = [
    { key: 'newest', size: 30, lastAccessedAt: 300 },
    { key: 'oldest', size: 25, lastAccessedAt: 100 },
    { key: 'middle', size: 25, lastAccessedAt: 200 },
  ];
  assert.deepEqual(planLruEvictions(candidates, 80, 30, 100), ['oldest']);
  assert.deepEqual(planLruEvictions(candidates, 80, 40, 100), ['oldest', 'middle']);
});
