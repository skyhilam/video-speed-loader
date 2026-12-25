import {
  buildMp4ManifestId,
  saveMp4Manifest,
} from '../cache/mp4ManifestStore.ts';
import type { SegmentStore } from '../cache/segmentStore.ts';
import type { DiagnosticsTracker } from '../shared/diagnostics.ts';
import type { BgRangeFetchResult, Mp4ManifestRecord } from '../shared/types.ts';
import { parseTotalSizeFromRange } from './mp4RangeHelpers.ts';

export interface ProbeInfo {
  totalSize: number;
  contentType: string;
  useBridge: boolean;
}

export interface Mp4WorkerDeps {
  store: SegmentStore;
  fetchRaw: (url: string, init: RequestInit) => Promise<Response>;
  bridgeFetchRange: (url: string, rangeHeader: string) => Promise<BgRangeFetchResult>;
  isEnabled: () => boolean;
  getConcurrency: () => number;
  diagnostics?: DiagnosticsTracker;
  onPrefetched: () => void;
}

function isCrossOriginUrl(rawUrl: string): boolean {
  try {
    return new URL(rawUrl).origin !== window.location.origin;
  } catch {
    return true;
  }
}

export async function probeMp4Source(url: string, deps: Mp4WorkerDeps): Promise<ProbeInfo | null> {
  // 跨源直接影片優先走 Background 拉取，避免於頁面觸發 CORS Console 紅字
  if (!isCrossOriginUrl(url)) {
    try {
      const res = await deps.fetchRaw(url, { method: 'GET', headers: { Range: 'bytes=0-0' } });
      if (res.status === 206) {
        const totalSize = parseTotalSizeFromRange(res.headers.get('content-range'));
        if (totalSize) {
          return {
            totalSize,
            contentType: res.headers.get('content-type') ?? 'video/mp4',
            useBridge: false,
          };
        }
      }
    } catch (error) {
      deps.diagnostics?.record('mp4_probe_direct', error);
    }
  }
  const bg = await deps.bridgeFetchRange(url, 'bytes=0-0');
  if (bg.ok && bg.status === 206 && bg.totalSize) {
    return {
      totalSize: bg.totalSize,
      contentType: bg.contentType || 'video/mp4',
      useBridge: true,
    };
  }
  return null;
}

export async function ensureMp4Manifest(
  normalizedUrl: string,
  existing: Mp4ManifestRecord | null,
  totalSize: number,
  chunkSize: number,
  contentType: string,
): Promise<Mp4ManifestRecord> {
  if (existing && existing.totalSize === totalSize && existing.chunkSize === chunkSize) {
    return existing;
  }
  const created: Mp4ManifestRecord = {
    id: buildMp4ManifestId(normalizedUrl),
    normalizedUrl,
    totalSize,
    chunkSize,
    chunkCount: Math.ceil(totalSize / chunkSize),
    contentType,
    completed: false,
    updatedAt: Date.now(),
  };
  await saveMp4Manifest(created);
  return created;
}
