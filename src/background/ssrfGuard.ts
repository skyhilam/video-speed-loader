const RANGE_HEADER_RE = /^bytes=(\d+)-(\d*)$/i;
const ALLOWED_MIME_PREFIXES = [
  'video/',
  'audio/',
  'application/octet-stream',
  'binary/octet-stream',
];
const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
]);

function isLoopbackHost(host: string): boolean {
  if (host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || host === '[::]') {
    return true;
  }
  return host.startsWith('127.');
}

function isIpv4PrivateOrMetadata(host: string, allowLoopback: boolean): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) {
    return false;
  }
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number.parseInt(p, 10) : -1));
  if (nums.some((n) => n < 0 || n > 255)) {
    return false;
  }
  const [a = -1, b = -1] = nums;
  if (a === 169 && b === 254) {
    return true;
  }
  if (a === 0 || a === 10 || (a === 100 && b >= 64 && b <= 127)) {
    return true;
  }
  if ((a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) {
    return true;
  }
  return a === 127 ? !allowLoopback : false;
}

function parseIpv4MappedOrNat64(host: string): string | null {
  const isMapped = host.startsWith('[::ffff:') && host.endsWith(']');
  const isNat64 = host.startsWith('[64:ff9b::') && host.endsWith(']');
  if (!isMapped && !isNat64) {
    return null;
  }
  const inner = host.slice(isMapped ? 8 : 10, -1);
  if (inner.includes('.')) {
    return inner;
  }
  const hexParts = inner.split(':');
  if (hexParts.length !== 2) {
    return null;
  }
  const hi = Number.parseInt(hexParts[0] ?? '', 16);
  const lo = Number.parseInt(hexParts[1] ?? '', 16);
  if (!Number.isFinite(hi) || !Number.isFinite(lo)) {
    return null;
  }
  return `${(hi >>> 8) & 0xff}.${hi & 0xff}.${(lo >>> 8) & 0xff}.${lo & 0xff}`;
}

export function isLoopbackOrigin(origin: string): boolean {
  try {
    return isLoopbackHost(new URL(origin).hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function isBlockedPrivateHost(hostname: string, allowLoopback: boolean): boolean {
  const host = hostname.toLowerCase();
  if (!host || BLOCKED_HOSTNAMES.has(host)) {
    return !(host === 'localhost' && allowLoopback);
  }
  if (isLoopbackHost(host)) {
    return !allowLoopback;
  }
  if (/^\[(?:fc|fd|fe[89ab])/i.test(host)) {
    return true;
  }
  const embeddedV4 = parseIpv4MappedOrNat64(host);
  if (embeddedV4) {
    return isIpv4PrivateOrMetadata(embeddedV4, allowLoopback);
  }
  return isIpv4PrivateOrMetadata(host, allowLoopback);
}

export function isSafeFetchUrl(rawUrl: string, senderOrigin: string): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return false;
  }
  return !isBlockedPrivateHost(url.hostname, isLoopbackOrigin(senderOrigin));
}

export function isValidRangeHeader(rangeHeader: string): boolean {
  const match = RANGE_HEADER_RE.exec(rangeHeader.trim());
  if (!match || !match[1]) {
    return false;
  }
  if (!match[2]) {
    return true;
  }
  const start = Number.parseInt(match[1], 10);
  const end = Number.parseInt(match[2], 10);
  return Number.isFinite(start) && Number.isFinite(end) && end >= start;
}

export function isAllowedMediaContentType(contentType: string): boolean {
  const lower = contentType.trim().toLowerCase();
  return Boolean(lower) && ALLOWED_MIME_PREFIXES.some((prefix) => lower.startsWith(prefix));
}
