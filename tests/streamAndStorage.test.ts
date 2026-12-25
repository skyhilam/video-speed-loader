import assert from 'node:assert/strict';
import test from 'node:test';

import { createDiagnostics } from '../src/shared/diagnostics.ts';
import { parseHlsMediaPlaylist } from '../src/shared/hlsParser.ts';
import { classifyMediaRequest } from '../src/shared/mediaClassifier.ts';
import { readBodyWithLimit } from '../src/shared/streamLimit.ts';
import { normalizeRangeHeader, parseTotalSizeFromRange } from '../src/shared/urlNormalizer.ts';

test('readBodyWithLimit 準確讀取範圍內串流並中止超限串流', async () => {
  const okRes = new Response(new Uint8Array([1, 2, 3, 4]));
  const okBytes = await readBodyWithLimit(okRes, 4);
  assert.equal(okBytes?.byteLength, 4);

  let limited = false;
  const bigRes = new Response(new Uint8Array(100));
  const bigBytes = await readBodyWithLimit(bigRes, 10, () => {
    limited = true;
  });
  assert.equal(bigBytes, null);
  assert.equal(limited, true);
});

test('diagnostics 記錄錯誤總數與摘要並支援 reset', () => {
  const diag = createDiagnostics();
  diag.record('idb_put_failed', new Error('QuotaExceeded'));
  assert.equal(diag.getSummary().errorCount, 1);
  assert.equal(diag.getSummary().lastError?.includes('QuotaExceeded'), true);
  diag.reset();
  assert.equal(diag.getSummary().errorCount, 0);
});

test('HLS Master Playlist 排於後段之 EXT-X-SESSION-KEY 仍會被收集', () => {
  const master = [
    '#EXTM3U',
    '#EXT-X-STREAM-INF:BANDWIDTH=800000',
    'low.m3u8',
    '#EXT-X-SESSION-KEY:METHOD=AES-128,URI="/drm/session.bin"',
  ].join('\n');
  const parsed = parseHlsMediaPlaylist(master, 'https://cdn.example.com/v/master.m3u8');
  assert.equal(parsed.isMaster, true);
  assert.deepEqual(parsed.segments, []);
  assert.deepEqual(parsed.keyUris, ['https://cdn.example.com/drm/session.bin']);
});

test('排除 YouTube sabr、非 .key 金鑰端點與無效 bytes=-', () => {
  assert.equal(
    classifyMediaRequest(
      'https://rr1---sn-x.googlevideo.com/videoplayback?id=1&itag=137&range=0-9&sabr=1',
      'GET',
    ),
    'ignored',
  );
  assert.equal(classifyMediaRequest('https://cdn.example.com/get_key.php?id=1', 'GET'), 'ignored');
  assert.equal(normalizeRangeHeader('bytes=-'), null);
  assert.equal(parseTotalSizeFromRange('bytes 0-0/21279'), 21279);
});
