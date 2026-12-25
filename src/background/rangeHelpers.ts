import { readBodyWithLimit } from '../shared/streamLimit.ts';
import type { BgRangeFetchResult } from '../shared/types.ts';

const BASE64_CHUNK_SIZE = 0x8000;

export function uint8ToBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK_SIZE) {
    const slice = bytes.subarray(i, i + BASE64_CHUNK_SIZE);
    chunks.push(String.fromCharCode(...slice));
  }
  return btoa(chunks.join(''));
}

export function failRangeResult(error: string, status = 0): BgRangeFetchResult {
  return {
    ok: false,
    status,
    contentType: '',
    contentRange: null,
    totalSize: null,
    base64: '',
    error,
  };
}

export { readBodyWithLimit };
