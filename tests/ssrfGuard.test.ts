import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isAllowedMediaContentType,
  isBlockedPrivateHost,
  isSafeFetchUrl,
  isValidRangeHeader,
} from '../src/background/ssrfGuard.ts';

test('公網頁面嚴格封鎖 loopback、私網、CGNAT、IPv6 及 metadata', () => {
  const blocked = [
    'http://127.0.0.1:8080/a.mp4',
    'http://localhost/a.mp4',
    'http://10.0.0.1/a.mp4',
    'http://100.64.0.1/a.mp4',
    'http://172.16.5.4/a.mp4',
    'http://192.168.1.1/a.mp4',
    'http://169.254.169.254/latest/meta-data',
    'http://metadata.google.internal/a.mp4',
    'http://[::1]/a.mp4',
    'http://[::]/a.mp4',
    'http://[fe90::1]/a.mp4',
    'http://[::ffff:127.0.0.1]/a.mp4',
    'http://[64:ff9b::169.254.169.254]/a.mp4',
  ];
  for (const url of blocked) {
    assert.equal(isSafeFetchUrl(url, 'https://video.example.com'), false, url);
  }
  assert.equal(isSafeFetchUrl('https://cdn.example.com/a.mp4', 'https://video.example.com'), true);
});

test('本機 loopback 頁面可存取 loopback 影片源，但仍永封 169.254.*', () => {
  assert.equal(isSafeFetchUrl('http://127.0.0.1:9000/v.webm', 'http://127.0.0.1:8000'), true);
  assert.equal(
    isSafeFetchUrl('http://169.254.169.254/latest/meta-data', 'http://127.0.0.1:8000'),
    false,
  );
  assert.equal(isBlockedPrivateHost('10.1.2.3', true), true);
});

test('嚴格驗證 Range Header（含拒絕倒置區間）與媒體 MIME 類型', () => {
  assert.equal(isValidRangeHeader('bytes=0-0'), true);
  assert.equal(isValidRangeHeader('bytes=1024-'), true);
  assert.equal(isValidRangeHeader('bytes=999-10'), false);
  assert.equal(isValidRangeHeader('bytes=0-1, 2-3'), false);
  assert.equal(isValidRangeHeader('items=0-10'), false);

  assert.equal(isAllowedMediaContentType('video/mp4'), true);
  assert.equal(isAllowedMediaContentType('video/webm; codecs=vp8'), true);
  assert.equal(isAllowedMediaContentType('application/octet-stream'), true);
  assert.equal(isAllowedMediaContentType('text/html; charset=utf-8'), false);
  assert.equal(isAllowedMediaContentType('application/json'), false);
});
