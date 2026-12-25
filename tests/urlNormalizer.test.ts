import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeMediaUrl, normalizeRangeHeader } from '../src/shared/urlNormalizer.ts';

test('normalizeRangeHeader 標準化 Range 字串', () => {
  assert.equal(normalizeRangeHeader('bytes=0-1023'), '0-1023');
  assert.equal(normalizeRangeHeader('  BYTES=512- '), '512-');
  assert.equal(normalizeRangeHeader('items=0-10'), null);
  assert.equal(normalizeRangeHeader(null), null);
});

test('一般 HLS URL 移除動態簽名參數並保留 key 與 t 參數', () => {
  const first = normalizeMediaUrl(
    'https://cdn.example.com/hls/seg_01.ts?b=2&token=abc&expire=100&a=1&key=k1&t=999',
  );
  const second = normalizeMediaUrl(
    'https://cdn.example.com/hls/seg_01.ts?a=1&sign=xyz&t=999&key=k1&b=2',
  );
  assert.equal(first, 'https://cdn.example.com/hls/seg_01.ts?a=1&b=2&key=k1&t=999|r=full');
  assert.equal(first, second);

  const differentKey = normalizeMediaUrl('https://cdn.example.com/hls/seg_01.ts?a=1&b=2&key=k2&t=999');
  assert.notEqual(first, differentKey);
});

test('相同網址配合不同 HTTP Range 會產生唔同快取鍵', () => {
  const first = normalizeMediaUrl('https://cdn.example.com/movie.mp4', 'bytes=0-999');
  const second = normalizeMediaUrl('https://cdn.example.com/movie.mp4', 'bytes=1000-1999');
  assert.notEqual(first, second);
  assert.equal(first.endsWith('|r=0-999'), true);
});

test('YouTube videoplayback 納入 id、itag、xtags、lmt 同 range/sq', () => {
  const urlA =
    'https://rr1---sn-a.googlevideo.com/videoplayback?id=abc&itag=248&range=0-999&expire=1&rn=1';
  const urlB =
    'https://rr5---sn-b.googlevideo.com/videoplayback?id=abc&itag=248&range=0-999&expire=2&rn=9';
  assert.equal(normalizeMediaUrl(urlA), 'yt:abc:248:0-999');
  assert.equal(normalizeMediaUrl(urlA), normalizeMediaUrl(urlB));

  const xtagsUrl =
    'https://rr2---sn-c.googlevideo.com/videoplayback?id=abc&itag=140&sq=12&xtags=acont%3Ddub&lmt=5';
  assert.equal(normalizeMediaUrl(xtagsUrl), 'yt:abc:140:acont=dub:5:sq12');
});

test('Bilibili m4s 與海外鏡像忽略域名與簽名參數', () => {
  const a = normalizeMediaUrl(
    'https://upos-sz-mirrorcos.bilivideo.com/upgcxcode/12/34/vid.m4s?e=1&deadline=123',
    'bytes=0-2047',
  );
  const b = normalizeMediaUrl(
    'https://akamaized.bstarstatic.com/upgcxcode/12/34/vid.m4s?e=2&trid=abc',
    'bytes=0-2047',
  );
  assert.equal(a, 'bili:/upgcxcode/12/34/vid.m4s|r=0-2047');
  assert.equal(a, b);
});

test('非法相對 URL 仍會區分 Range 鍵避免碰撞', () => {
  assert.notEqual(
    normalizeMediaUrl('not-a-valid-url', 'bytes=0-10'),
    normalizeMediaUrl('not-a-valid-url', 'bytes=11-20'),
  );
});
