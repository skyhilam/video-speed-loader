import assert from 'node:assert/strict';
import test from 'node:test';

import { parseHlsMediaPlaylist } from '../src/shared/hlsParser.ts';

test('偵測 Master Playlist 並回傳 isMaster=true 及 keyUris', () => {
  const master = [
    '#EXTM3U',
    '#EXT-X-SESSION-KEY:METHOD=AES-128,URI="keys/session.bin"',
    '#EXT-X-STREAM-INF:BANDWIDTH=1280000,RESOLUTION=720x480',
    'low/index.m3u8',
  ].join('\n');

  const result = parseHlsMediaPlaylist(master, 'https://cdn.example.com/video/master.m3u8');
  assert.equal(result.isMaster, true);
  assert.deepEqual(result.segments, []);
  assert.deepEqual(result.keyUris, ['https://cdn.example.com/video/keys/session.bin']);
});

test('解析 Media Playlist、EXT-X-MAP 及 EXT-X-KEY URI', () => {
  const media = [
    '#EXTM3U',
    '#EXT-X-VERSION:7',
    '#EXT-X-KEY:METHOD=AES-128,URI="enc/key_1"',
    '#EXT-X-MAP:URI="init.mp4"',
    '#EXTINF:4.0,',
    'seg_0.m4s',
    '#EXTINF:4.0,',
    '/root/seg_1.m4s',
    '#EXTINF:4.0,',
    'https://other.example.com/seg_2.m4s',
    '#EXTINF:4.0,',
    'seg_0.m4s',
  ].join('\n');

  const result = parseHlsMediaPlaylist(media, 'https://cdn.example.com/a/b/playlist.m3u8');
  assert.equal(result.isMaster, false);
  assert.deepEqual(result.segments, [
    'https://cdn.example.com/a/b/init.mp4',
    'https://cdn.example.com/a/b/seg_0.m4s',
    'https://cdn.example.com/root/seg_1.m4s',
    'https://other.example.com/seg_2.m4s',
  ]);
  assert.deepEqual(result.keyUris, ['https://cdn.example.com/a/b/enc/key_1']);
});

test('空白內容安全回傳空陣列', () => {
  assert.deepEqual(parseHlsMediaPlaylist('', 'https://cdn.example.com/p.m3u8'), {
    isMaster: false,
    segments: [],
    keyUris: [],
  });
});
