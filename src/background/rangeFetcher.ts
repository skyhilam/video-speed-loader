import { BG_RANGE_CHUNK_BYTES, RANGE_REQUEST_TIMEOUT_MS } from '../shared/constants.ts';
import { classifyMediaRequest } from '../shared/mediaClassifier.ts';
import type { BgRangeFetchResult } from '../shared/types.ts';
import { parseTotalSizeFromRange } from '../shared/urlNormalizer.ts';
import { failRangeResult, readBodyWithLimit, uint8ToBase64 } from './rangeHelpers.ts';
import {
  isAllowedMediaContentType,
  isSafeFetchUrl,
  isValidRangeHeader,
} from './ssrfGuard.ts';

const MAX_BG_BYTES = BG_RANGE_CHUNK_BYTES * 2;
const MAX_PROBE_BYTES = 4096;
const MAX_REDIRECTS = 3;
const MAX_BG_CONCURRENT = 4;
let activeBgFetches = 0;

async function fetchWithSafeRedirects(
  initialUrl: string,
  rangeHeader: string,
  senderOrigin: string,
  signal: AbortSignal,
): Promise<Response | null> {
  let currentUrl = initialUrl;
  for (let hops = 0; hops <= MAX_REDIRECTS; hops += 1) {
    if (!isSafeFetchUrl(currentUrl, senderOrigin)) {
      return null;
    }
    if (classifyMediaRequest(currentUrl, 'GET') !== 'direct_video') {
      return null;
    }
    const res = await fetch(currentUrl, {
      method: 'GET',
      headers: { Range: rangeHeader },
      credentials: 'omit',
      redirect: 'manual',
      signal,
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      await res.body?.cancel().catch(() => undefined);
      if (!location) {
        return null;
      }
      currentUrl = new URL(location, currentUrl).href;
      continue;
    }
    return res;
  }
  return null;
}

export async function fetchRangeViaBackground(
  rawUrl: string,
  rangeHeader: string,
  senderOrigin: string,
): Promise<BgRangeFetchResult> {
  if (!isSafeFetchUrl(rawUrl, senderOrigin)) {
    return failRangeResult('blocked_url');
  }
  if (!isValidRangeHeader(rangeHeader)) {
    return failRangeResult('invalid_range');
  }
  if (activeBgFetches >= MAX_BG_CONCURRENT) {
    return failRangeResult('bg_rate_limited', 429);
  }
  activeBgFetches += 1;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RANGE_REQUEST_TIMEOUT_MS);
  const limitBytes = rangeHeader.trim().toLowerCase() === 'bytes=0-0'
    ? MAX_PROBE_BYTES
    : MAX_BG_BYTES;

  try {
    const response = await fetchWithSafeRedirects(
      rawUrl,
      rangeHeader,
      senderOrigin,
      controller.signal,
    );
    if (!response) {
      return failRangeResult('blocked_redirect');
    }
    if (response.status !== 206) {
      await response.body?.cancel().catch(() => undefined);
      return failRangeResult(`http_${response.status}`, response.status);
    }
    const contentType = response.headers.get('content-type') ?? '';
    if (!isAllowedMediaContentType(contentType)) {
      await response.body?.cancel().catch(() => undefined);
      return failRangeResult('disallowed_mime', response.status);
    }
    const contentLength = Number.parseInt(response.headers.get('content-length') ?? '0', 10);
    if (Number.isFinite(contentLength) && contentLength > limitBytes) {
      await response.body?.cancel().catch(() => undefined);
      return failRangeResult('chunk_too_large', response.status);
    }
    const bytes = await readBodyWithLimit(response, limitBytes, () => controller.abort());
    if (!bytes) {
      return failRangeResult('chunk_too_large', response.status);
    }
    const contentRange = response.headers.get('content-range');
    return {
      ok: true,
      status: response.status,
      contentType,
      contentRange,
      totalSize: parseTotalSizeFromRange(contentRange),
      base64: uint8ToBase64(bytes),
    };
  } catch {
    return failRangeResult('fetch_failed');
  } finally {
    clearTimeout(timer);
    activeBgFetches = Math.max(0, activeBgFetches - 1);
  }
}
