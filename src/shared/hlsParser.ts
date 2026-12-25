export interface ParsedHlsPlaylist {
  isMaster: boolean;
  segments: string[];
  keyUris: string[];
}

function resolveAbsoluteUrl(rawUri: string, baseUrl: string): string | null {
  const cleaned = rawUri.trim();
  if (!cleaned) {
    return null;
  }
  try {
    const resolved = new URL(cleaned, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return null;
    }
    return resolved.href;
  } catch {
    return null;
  }
}

function extractUriAttribute(line: string): string | null {
  const match = /URI="([^"]+)"/i.exec(line);
  return match?.[1] ?? null;
}

export function parseHlsMediaPlaylist(
  playlistText: string,
  baseUrl: string,
): ParsedHlsPlaylist {
  if (!playlistText) {
    return { isMaster: false, segments: [], keyUris: [] };
  }

  const lines = playlistText.split(/\r?\n/);
  const seenSeg = new Set<string>();
  const seenKey = new Set<string>();
  const segments: string[] = [];
  const keyUris: string[] = [];
  let isMaster = false;
  let expectSegmentUri = false;

  const pushUnique = (rawUri: string | null, target: string[], seen: Set<string>): void => {
    if (!rawUri) {
      return;
    }
    const resolved = resolveAbsoluteUrl(rawUri, baseUrl);
    if (!resolved || seen.has(resolved)) {
      return;
    }
    seen.add(resolved);
    target.push(resolved);
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }
    if (line.startsWith('#EXT-X-KEY:') || line.startsWith('#EXT-X-SESSION-KEY:')) {
      pushUnique(extractUriAttribute(line), keyUris, seenKey);
      continue;
    }
    if (line.startsWith('#EXT-X-STREAM-INF')) {
      isMaster = true;
      continue;
    }
    if (line.startsWith('#EXT-X-MAP:')) {
      pushUnique(extractUriAttribute(line), segments, seenSeg);
      continue;
    }
    if (line.startsWith('#EXTINF:')) {
      expectSegmentUri = true;
      continue;
    }
    if (line.startsWith('#')) {
      continue;
    }
    if (expectSegmentUri && !isMaster) {
      pushUnique(line, segments, seenSeg);
      expectSegmentUri = false;
    }
  }

  return { isMaster, segments: isMaster ? [] : segments, keyUris };
}
