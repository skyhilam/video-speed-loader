// 不剝離 key / t / e 等具語意參數，避免混淆授權或版本化媒體鍵
const VOLATILE_QUERY_PARAMS = new Set([
  'token',
  'sign',
  'signature',
  'sig',
  'expire',
  'expires',
  'exp',
  'ts',
  'timestamp',
  'auth',
  'hdnts',
  'hdnea',
  'policy',
  'key-pair-id',
  'x-amz-signature',
  'x-amz-credential',
  'x-amz-date',
  'x-amz-expires',
  'x-amz-security-token',
  'deadline',
  'trid',
  'rn',
  'rbuf',
  'cver',
  'ei',
  'srfvp',
  'nbs',
  'oi',
  'os',
  'wssecret',
  'wstime',
  'hmac',
  'md5',
  '_',
]);

const BILI_VOLATILE_PARAMS = new Set([...VOLATILE_QUERY_PARAMS, 'e', 't', 'os', 'uipk', 'oi']);
const BILIBILI_HOSTS = ['bilivideo.com', 'bilivideo.cn', 'hdslb.com', 'bstarstatic.com'];

export function isBilibiliHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return BILIBILI_HOSTS.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

export function normalizeRangeHeader(rangeHeader?: string | null): string | null {
  if (!rangeHeader) {
    return null;
  }
  const trimmed = rangeHeader.trim().toLowerCase();
  const match = /^bytes=(\d*)-(\d*)$/.exec(trimmed);
  if (!match || (!match[1] && !match[2])) {
    return null;
  }
  return `${match[1] ?? ''}-${match[2] ?? ''}`;
}

export function parseTotalSizeFromRange(contentRange: string | null): number | null {
  if (!contentRange) {
    return null;
  }
  const match = /bytes\s+\d+-\d+\/(\d+)/i.exec(contentRange.trim());
  if (!match || !match[1]) {
    return null;
  }
  const total = Number.parseInt(match[1], 10);
  return Number.isFinite(total) && total > 0 ? total : null;
}

function normalizeYoutubeUrl(url: URL, range: string | null): string | null {
  const host = url.hostname.toLowerCase();
  if (!host.endsWith('.googlevideo.com') || !url.pathname.includes('/videoplayback')) {
    return null;
  }
  const id = url.searchParams.get('id');
  const itag = url.searchParams.get('itag');
  const segmentToken = url.searchParams.get('range') ?? (url.searchParams.get('sq')
    ? `sq${url.searchParams.get('sq')}`
    : range);
  if (!id || !itag || !segmentToken) {
    return null;
  }
  const xtags = url.searchParams.get('xtags') ?? '';
  const lmt = url.searchParams.get('lmt') ?? '';
  return xtags || lmt
    ? `yt:${id}:${itag}:${xtags}:${lmt}:${segmentToken}`
    : `yt:${id}:${itag}:${segmentToken}`;
}

function buildStableQueryString(
  searchParams: URLSearchParams,
  ignored: ReadonlySet<string>,
): string {
  const entries: Array<[string, string]> = [];
  for (const [rawKey, value] of searchParams.entries()) {
    if (!ignored.has(rawKey.toLowerCase())) {
      entries.push([rawKey, value]);
    }
  }
  if (entries.length === 0) {
    return '';
  }
  entries.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  const sorted = new URLSearchParams();
  for (const [key, value] of entries) {
    sorted.append(key, value);
  }
  return `?${sorted.toString()}`;
}

export function normalizeMediaUrl(rawUrl: string, rangeHeader?: string | null): string {
  const range = normalizeRangeHeader(rangeHeader);
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return `${rawUrl}|r=${range ?? 'full'}`;
  }
  const youtubeKey = normalizeYoutubeUrl(url, range);
  if (youtubeKey) {
    return youtubeKey;
  }
  const lowerPath = url.pathname.toLowerCase();
  const isBiliPath = lowerPath.endsWith('.m4s') || lowerPath.includes('/upgcxcode/');
  if (isBilibiliHost(url.hostname) && isBiliPath) {
    const query = buildStableQueryString(url.searchParams, BILI_VOLATILE_PARAMS);
    return `bili:${url.pathname}${query}|r=${range ?? 'full'}`;
  }
  const stableQuery = buildStableQueryString(url.searchParams, VOLATILE_QUERY_PARAMS);
  return `${url.origin}${url.pathname}${stableQuery}|r=${range ?? 'full'}`;
}
