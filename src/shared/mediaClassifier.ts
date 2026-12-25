import type { MediaKind } from './types.ts';
import { isBilibiliHost, normalizeRangeHeader } from './urlNormalizer.ts';

// 嚴格匹配路徑段邊界與常見金鑰端點，避免誤殺含 license/drm 字母之普通影片檔名
const DRM_SEGMENT_RE = new RegExp(
  '(?:^|/)(?:widevine|fairplay|playready|clearkey|drm|license|get[_-]?key|widevine[_-]license)' +
    '(?:/|\\.|$)',
  'i',
);
const HLS_SEGMENT_EXTS = ['.ts', '.aac', '.m4a', '.m4v'];
const DASH_SEGMENT_EXTS = ['.m4s', '.cmfv', '.cmfa', '.fmp4'];
const DIRECT_VIDEO_EXTS = ['.mp4', '.webm', '.ogv', '.mov'];

function hasAnyExtension(pathname: string, extensions: readonly string[]): boolean {
  return extensions.some((ext) => pathname.endsWith(ext));
}

function isDrmOrKeyRequest(pathname: string, url: URL): boolean {
  if (pathname.endsWith('.key') || DRM_SEGMENT_RE.test(pathname)) {
    return true;
  }
  return url.searchParams.has('kid') || url.searchParams.has('laurl');
}

function isYoutubeSegmentUrl(url: URL, rangeHeader?: string | null): boolean {
  const host = url.hostname.toLowerCase();
  if (!host.endsWith('.googlevideo.com') || !url.pathname.includes('/videoplayback')) {
    return false;
  }
  // 排除 UMP 及 SABR 複合串流以免破壞播放器二進位封包解碼
  if (url.searchParams.get('ump') === '1' || url.searchParams.has('sabr')) {
    return false;
  }
  const hasId = Boolean(url.searchParams.get('id'));
  const hasItag = Boolean(url.searchParams.get('itag'));
  const hasRangeOrSeq =
    Boolean(url.searchParams.get('range')) ||
    Boolean(url.searchParams.get('sq')) ||
    Boolean(normalizeRangeHeader(rangeHeader));
  return hasId && hasItag && hasRangeOrSeq;
}

function isBilibiliSegmentUrl(url: URL, pathname: string): boolean {
  if (!isBilibiliHost(url.hostname)) {
    return false;
  }
  return pathname.endsWith('.m4s') || pathname.includes('/upgcxcode/');
}

export function classifyMediaRequest(
  rawUrl: string,
  method: string,
  contentType?: string | null,
  rangeHeader?: string | null,
): MediaKind {
  if (method.toUpperCase() !== 'GET') {
    return 'ignored';
  }
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return 'ignored';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return 'ignored';
  }
  const pathname = url.pathname.toLowerCase();
  if (isDrmOrKeyRequest(pathname, url)) {
    return 'ignored';
  }
  const lowerType = (contentType ?? '').toLowerCase();
  if (pathname.endsWith('.m3u8') || lowerType.includes('mpegurl')) {
    return 'hls_playlist';
  }
  if (isYoutubeSegmentUrl(url, rangeHeader)) {
    return 'youtube_segment';
  }
  if (isBilibiliSegmentUrl(url, pathname)) {
    return 'bilibili_segment';
  }
  if (hasAnyExtension(pathname, HLS_SEGMENT_EXTS)) {
    return 'hls_segment';
  }
  if (hasAnyExtension(pathname, DASH_SEGMENT_EXTS)) {
    return 'dash_segment';
  }
  if (
    hasAnyExtension(pathname, DIRECT_VIDEO_EXTS) ||
    lowerType.includes('video/mp4') ||
    lowerType.includes('video/webm')
  ) {
    return 'direct_video';
  }
  return 'ignored';
}

export function isCacheableMediaKind(kind: MediaKind): boolean {
  return kind !== 'hls_playlist' && kind !== 'ignored';
}
