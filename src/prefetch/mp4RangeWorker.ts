import { buildMp4ChunkKey } from '../cache/mp4ManifestStore.ts';
import type { Mp4ManifestRecord } from '../shared/types.ts';
import type { Mp4WorkerDeps } from './mp4Probe.ts';
import { decodeBase64ToArrayBuffer } from './mp4RangeHelpers.ts';

export async function fetchAndStoreMp4Chunk(
  url: string,
  manifest: Mp4ManifestRecord,
  chunkIndex: number,
  useBridge: boolean,
  expectedEpoch: number,
  signal: AbortSignal,
  deps: Mp4WorkerDeps,
): Promise<{ ok: boolean; rateLimited: boolean }> {
  const start = chunkIndex * manifest.chunkSize;
  const end = Math.min(manifest.totalSize - 1, start + manifest.chunkSize - 1);
  const expectedLength = end - start + 1;
  const rangeHeader = `bytes=${start}-${end}`;
  let data: ArrayBuffer | null;
  let contentType = manifest.contentType;
  let contentRange: string | null = `bytes ${start}-${end}/${manifest.totalSize}`;

  if (useBridge) {
    const bg = await deps.bridgeFetchRange(url, rangeHeader);
    if (!bg.ok || bg.status !== 206 || !bg.base64 || signal.aborted) {
      return { ok: false, rateLimited: bg.status === 429 || bg.status === 403 };
    }
    data = decodeBase64ToArrayBuffer(bg.base64);
    contentType = bg.contentType || contentType;
    contentRange = bg.contentRange ?? contentRange;
  } else {
    try {
      const res = await deps.fetchRaw(url, {
        method: 'GET',
        headers: { Range: rangeHeader },
        signal,
      });
      if (res.status !== 206) {
        await res.body?.cancel().catch(() => undefined);
        return { ok: false, rateLimited: res.status === 429 || res.status === 403 };
      }
      data = await res.arrayBuffer();
      contentType = res.headers.get('content-type') ?? contentType;
      contentRange = res.headers.get('content-range') ?? contentRange;
    } catch (error) {
      if (!signal.aborted) {
        deps.diagnostics?.record('mp4_chunk_err', error);
      }
      return { ok: false, rateLimited: false };
    }
  }
  if (!data || data.byteLength !== expectedLength) {
    const actualLen = data?.byteLength ?? -1;
    deps.diagnostics?.record('mp4_chunk_len_mismatch', `${actualLen}/${expectedLength}`);
    return { ok: false, rateLimited: false };
  }
  const chunkRecord = {
    key: buildMp4ChunkKey(manifest.normalizedUrl, chunkIndex),
    url, contentType, status: 206, contentRange, data,
  };
  const stored = await deps.store.put(chunkRecord, expectedEpoch);
  if (stored) {
    deps.onPrefetched();
  }
  return { ok: stored, rateLimited: false };
}

export async function downloadMissingChunks(
  rawUrl: string,
  manifest: Mp4ManifestRecord,
  missing: readonly number[],
  useBridge: boolean,
  expectedEpoch: number,
  signal: AbortSignal,
  deps: Mp4WorkerDeps,
): Promise<boolean> {
  let cursor = 0;
  let allOk = true;
  let halted = false;
  const maxWorkers = Math.max(1, deps.getConcurrency());
  const poolSize = useBridge ? Math.min(2, maxWorkers) : maxWorkers;
  const workers = Array.from({ length: poolSize }, async () => {
    while (cursor < missing.length && deps.isEnabled() && !signal.aborted && !halted) {
      const idx = missing[cursor];
      cursor += 1;
      if (idx === undefined) {
        break;
      }
      const res = await fetchAndStoreMp4Chunk(
        rawUrl, manifest, idx, useBridge, expectedEpoch, signal, deps,
      );
      if (!res.ok) {
        allOk = false;
        if (res.rateLimited) {
          halted = true;
        }
      }
    }
  });
  await Promise.all(workers);
  return allOk;
}
