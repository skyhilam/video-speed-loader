import { MB } from '../shared/constants.ts';
import type { MediaKind, OriginCacheStats, RuntimeMessage } from '../shared/types.ts';

const KIND_LABELS: Record<MediaKind, string> = {
  hls_playlist: 'HLS 清單',
  hls_segment: 'HLS 分片',
  dash_segment: 'DASH 分片',
  youtube_segment: 'YouTube 串流',
  bilibili_segment: 'Bilibili 串流',
  direct_video: '直接 MP4/WebM',
  ignored: '未偵測',
};

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 KB';
  }
  const mb = bytes / MB;
  if (mb < 1) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  if (mb >= 1024) {
    return `${mb % 1024 === 0 ? (mb / 1024).toFixed(0) : (mb / 1024).toFixed(2)} GB`;
  }
  return `${mb.toFixed(mb % 1 === 0 ? 0 : 1)} MB`;
}

export function formatMbLimit(mb: number): string {
  return formatBytes(mb * MB);
}

export function formatHitRate(stats: OriginCacheStats | null): string {
  if (!stats) {
    return '0%';
  }
  const total = stats.hitCount + stats.missCount;
  if (total === 0) {
    return '0%';
  }
  return `${Math.round((stats.hitCount / total) * 100)}%`;
}

export function formatMediaKinds(stats: OriginCacheStats | null): string {
  if (!stats || stats.activeKinds.length === 0) {
    return '暫無';
  }
  const labels = stats.activeKinds
    .filter((kind) => kind !== 'ignored' && kind !== 'hls_playlist')
    .map((kind) => KIND_LABELS[kind]);
  if (labels.length === 0) {
    return stats.activeKinds.includes('hls_playlist') ? KIND_LABELS.hls_playlist : '暫無';
  }
  return Array.from(new Set(labels)).join('、');
}

export function extractOrigin(rawUrl?: string): string | null {
  if (!rawUrl) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function sendBgMessage<T>(message: RuntimeMessage): Promise<T | null> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response: T | undefined) => {
      if (chrome.runtime.lastError) {
        resolve(null);
        return;
      }
      resolve(response ?? null);
    });
  });
}

export function queryLiveTabStats(tabId: number): Promise<OriginCacheStats | null> {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(
      tabId,
      { type: 'GET_TAB_STATS' } satisfies RuntimeMessage,
      { frameId: 0 },
      (response: OriginCacheStats | null | undefined) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(response ?? null);
      },
    );
  });
}
