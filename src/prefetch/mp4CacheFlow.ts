import {
  assembleCachedBlob,
  getMissingChunkIndices,
  saveMp4Manifest,
} from '../cache/mp4ManifestStore.ts';
import {
  BG_RANGE_CHUNK_BYTES,
  DIRECT_MP4_CHUNK_BYTES,
  MAX_DIRECT_MP4_BYTES,
  MAX_DIRECT_MP4_RATIO,
} from '../shared/constants.ts';
import type { Mp4ManifestRecord } from '../shared/types.ts';
import { ensureMp4Manifest, probeMp4Source, type Mp4WorkerDeps } from './mp4Probe.ts';
import { applyCachedBlobToVideo } from './mp4RangeHelpers.ts';
import { downloadMissingChunks } from './mp4RangeWorker.ts';

export interface CacheDirectContext {
  video: HTMLVideoElement;
  rawUrl: string;
  normalizedUrl: string;
  existing: Mp4ManifestRecord | null;
  maxCacheBytes: number;
  expectedEpoch: number;
  signal: AbortSignal;
  blobByVideo: WeakMap<HTMLVideoElement, string>;
  activeBlobUrls: Set<string>;
}

export async function cacheDirectVideo(
  ctx: CacheDirectContext,
  deps: Mp4WorkerDeps,
): Promise<boolean> {
  const info = await probeMp4Source(ctx.rawUrl, deps);
  const maxAllowed = Math.min(
    MAX_DIRECT_MP4_BYTES,
    Math.floor(ctx.maxCacheBytes * MAX_DIRECT_MP4_RATIO),
  );
  if (!info || info.totalSize > maxAllowed || ctx.signal.aborted) {
    return false;
  }
  const chunkSize = info.useBridge ? BG_RANGE_CHUNK_BYTES : DIRECT_MP4_CHUNK_BYTES;
  const manifest = await ensureMp4Manifest(
    ctx.normalizedUrl,
    ctx.existing,
    info.totalSize,
    chunkSize,
    info.contentType,
  );
  const missing = await getMissingChunkIndices(deps.store, manifest);
  const allOk = await downloadMissingChunks(
    ctx.rawUrl,
    manifest,
    missing,
    info.useBridge,
    ctx.expectedEpoch,
    ctx.signal,
    deps,
  );
  const stale =
    !deps.isEnabled() || ctx.signal.aborted || ctx.expectedEpoch !== deps.store.getEpoch();
  if (!allOk || stale) {
    return false;
  }
  manifest.completed = true;
  manifest.updatedAt = Date.now();
  await saveMp4Manifest(manifest);
  // 僅於尚未開播且暫停時切換 Blob，絕不打斷播放中或緩衝中音訊
  const canSwapAtInit =
    ctx.video.paused && ctx.video.currentTime === 0 && !ctx.video.currentSrc.startsWith('blob:');
  if (canSwapAtInit) {
    const blob = await assembleCachedBlob(deps.store, manifest);
    if (blob && !ctx.signal.aborted) {
      applyCachedBlobToVideo(ctx.video, blob, ctx.blobByVideo, ctx.activeBlobUrls, true);
    }
  }
  return true;
}
