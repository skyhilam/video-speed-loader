import assert from 'node:assert/strict';
import test from 'node:test';

import {
  classifyMediaRequest,
  isCacheableMediaKind,
} from '../src/shared/mediaClassifier.ts';

test('正確分類 HLS 清單同各類媒體分片', () => {
  assert.equal(
    classifyMediaRequest('https://cdn.example.com/live/index.m3u8?token=1', 'GET'),
    'hls_playlist',
  );
  assert.equal(
    classifyMediaRequest('https://cdn.example.com/live/seg001.ts', 'GET'),
    'hls_segment',
  );
  assert.equal(
    classifyMediaRequest('https://cdn.example.com/dash/video_1.m4s', 'GET'),
    'dash_segment',
  );
  assert.equal(
    classifyMediaRequest('https://cdn.example.com/video/mit-license-guide.mp4', 'GET'),
    'direct_video',
  );
  assert.equal(
    classifyMediaRequest('https://cdn.example.com/video/sample.webm', 'GET'),
    'direct_video',
  );
});

test('正確分類 YouTube（含純 Range header）與 Bilibili 並排除 ump=1', () => {
  const ytQuery = 'https://rr1---sn-x.googlevideo.com/videoplayback?id=123&itag=137&range=0-999';
  assert.equal(classifyMediaRequest(ytQuery, 'GET'), 'youtube_segment');
  assert.equal(classifyMediaRequest(`${ytQuery}&ump=1`, 'GET'), 'ignored');

  const ytHeader = 'https://rr1---sn-x.googlevideo.com/videoplayback?id=123&itag=137';
  assert.equal(classifyMediaRequest(ytHeader, 'GET', null, 'bytes=0-1023'), 'youtube_segment');

  const bili = 'https://upos-sz-mirror.bilivideo.com/upgcxcode/1/2/v.m4s?deadline=99';
  assert.equal(classifyMediaRequest(bili, 'GET'), 'bilibili_segment');
});

test('嚴格排除非 GET、DRM 路徑段、.key 金鑰與非影片協定', () => {
  assert.equal(classifyMediaRequest('https://cdn.example.com/live/seg001.ts', 'POST'), 'ignored');
  assert.equal(classifyMediaRequest('https://cdn.example.com/live/enc.key', 'GET'), 'ignored');
  assert.equal(
    classifyMediaRequest('https://cdn.example.com/widevine/license?id=1', 'GET'),
    'ignored',
  );
  assert.equal(classifyMediaRequest('chrome-extension://abc/video.mp4', 'GET'), 'ignored');
  assert.equal(classifyMediaRequest('https://cdn.example.com/api/data.json', 'GET'), 'ignored');
});

test('isCacheableMediaKind 只將可持久快取分片標為 true', () => {
  assert.equal(isCacheableMediaKind('hls_playlist'), false);
  assert.equal(isCacheableMediaKind('ignored'), false);
  assert.equal(isCacheableMediaKind('hls_segment'), true);
  assert.equal(isCacheableMediaKind('direct_video'), true);
});
