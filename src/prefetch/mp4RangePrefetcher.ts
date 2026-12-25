import { assembleCachedBlob, getMp4Manifest } from '../cache/mp4ManifestStore.ts';
import type { SegmentStore } from '../cache/segmentStore.ts';
import { MP4_RETRY_BACKOFF_MS } from '../shared/constants.ts';
import type { DiagnosticsTracker } from '../shared/diagnostics.ts';
import { classifyMediaRequest } from '../shared/mediaClassifier.ts';
import type { BgRangeFetchResult } from '../shared/types.ts';
import { normalizeMediaUrl } from '../shared/urlNormalizer.ts';
import {
  applyCachedBlobToVideo,
  mutationTouchesVideo,
  resolveVideoSourceUrl,
  revokeAllBlobUrls,
} from './mp4RangeHelpers.ts';
import { cacheDirectVideo } from './mp4CacheFlow.ts';

export interface Mp4PrefetcherDeps {
  store: SegmentStore;
  fetchRaw: (url: string, init: RequestInit) => Promise<Response>;
  bridgeFetchRange: (url: string, rangeHeader: string) => Promise<BgRangeFetchResult>;
  isEnabled: () => boolean;
  getMaxCacheBytes: () => number;
  getConcurrency: () => number;
  diagnostics?: DiagnosticsTracker;
  onHit: () => void;
  onPrefetched: () => void;
  onDetectedDirectVideo: () => void;
}

export interface Mp4Prefetcher {
  start: () => void;
  abortAll: () => void;
  clear: () => void;
}

export function createMp4RangePrefetcher(deps: Mp4PrefetcherDeps): Mp4Prefetcher {
  const activeUrls = new Set<string>();
  const skipUntil = new Map<string, number>();
  const activeBlobUrls = new Set<string>();
  const blobByVideo = new WeakMap<HTMLVideoElement, string>();
  const trackedVideos = new Map<HTMLVideoElement, string>();
  let observer: MutationObserver | null = null;
  let scanTimer: number | null = null;
  let runController = new AbortController();

  const processVideo = async (video: HTMLVideoElement): Promise<void> => {
    if (!deps.isEnabled()) {
      return;
    }
    const raw = resolveVideoSourceUrl(video);
    if (!raw || raw.startsWith('blob:') || raw.startsWith('data:')) { return; }
    let rawUrl: string;
    try { rawUrl = new URL(raw, window.location.href).href; } catch { return; }
    if (classifyMediaRequest(rawUrl, 'GET') !== 'direct_video') { return; }
    const normalizedUrl = normalizeMediaUrl(rawUrl);
    if (activeUrls.has(normalizedUrl) || Date.now() < (skipUntil.get(normalizedUrl) ?? 0)) {
      return;
    }
    activeUrls.add(normalizedUrl);
    deps.onDetectedDirectVideo();
    const expectedEpoch = deps.store.getEpoch();
    const signal = runController.signal;

    try {
      const existing = await getMp4Manifest(normalizedUrl);
      if (existing?.completed) {
        const blob = await assembleCachedBlob(deps.store, existing);
        if (blob && !signal.aborted) {
          const swapped = applyCachedBlobToVideo(video, blob, blobByVideo, activeBlobUrls, true);
          const blobNow = blobByVideo.get(video);
          if (swapped && blobNow) { trackedVideos.set(video, blobNow); deps.onHit(); }
        }
        return;
      }
      const ok = await cacheDirectVideo(
        {
          video, rawUrl, normalizedUrl, existing, maxCacheBytes: deps.getMaxCacheBytes(),
          expectedEpoch, signal, blobByVideo, activeBlobUrls,
        },
        deps,
      );
      const blobNow = blobByVideo.get(video);
      if (blobNow) { trackedVideos.set(video, blobNow); }
      if (!ok) { skipUntil.set(normalizedUrl, Date.now() + MP4_RETRY_BACKOFF_MS); }
    } finally {
      activeUrls.delete(normalizedUrl);
    }
  };

  const pruneDetachedBlobs = (): void => {
    for (const [video, url] of trackedVideos.entries()) {
      if (!video.isConnected) {
        URL.revokeObjectURL(url);
        activeBlobUrls.delete(url);
        trackedVideos.delete(video);
      }
    }
  };

  const scan = (): void => {
    pruneDetachedBlobs();
    for (const video of document.querySelectorAll('video')) {
      if (!deps.isEnabled()) {
        break;
      }
      if (video.getAttribute('preload') === 'none' && video.paused && video.currentTime === 0) {
        continue;
      }
      void processVideo(video);
    }
  };

  const scheduleScan = (): void => {
    if (scanTimer !== null) {
      return;
    }
    scanTimer = window.setTimeout(() => {
      scanTimer = null;
      scan();
    }, 250);
  };

  return {
    start: () => {
      scan();
      if (observer || !document.documentElement) { return; }
      observer = new MutationObserver((ms) => {
        if (mutationTouchesVideo(ms)) { scheduleScan(); }
      });
      observer.observe(document.documentElement, {
        childList: true, subtree: true, attributes: true, attributeFilter: ['src'],
      });
      window.addEventListener('pagehide', (e) => {
        if (!e.persisted) { revokeAllBlobUrls(activeBlobUrls); }
      });
    },
    abortAll: () => { runController.abort(); runController = new AbortController(); },
    clear: () => {
      runController.abort();
      runController = new AbortController();
      activeUrls.clear();
      skipUntil.clear();
      trackedVideos.clear();
      revokeAllBlobUrls(activeBlobUrls);
    },
  };
}
