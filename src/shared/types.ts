export type MediaKind =
  | 'hls_playlist'
  | 'hls_segment'
  | 'dash_segment'
  | 'youtube_segment'
  | 'bilibili_segment'
  | 'direct_video'
  | 'ignored';

export interface ExtensionSettings {
  enabled: boolean;
  maxCacheMb: number;
  concurrency: number;
  lookaheadSegments: number;
  disabledOrigins: string[];
  clearAllTimestamp: number;
  settingsRevision: number;
}

export interface MainRuntimeConfig {
  enabled: boolean;
  maxCacheMb: number;
  concurrency: number;
  lookaheadSegments: number;
  revision: number;
}

export interface CachedSegmentRecord {
  key: string;
  url: string;
  contentType: string;
  status: number;
  contentRange: string | null;
  size: number;
  data: ArrayBuffer;
  createdAt: number;
  lastAccessedAt: number;
}

export interface SegmentPutInput {
  key: string;
  url: string;
  contentType: string;
  status: number;
  contentRange: string | null;
  data: ArrayBuffer;
}

export interface Mp4ManifestRecord {
  id: string;
  normalizedUrl: string;
  totalSize: number;
  chunkSize: number;
  chunkCount: number;
  contentType: string;
  completed: boolean;
  updatedAt: number;
}

export interface OriginCacheStats {
  origin: string;
  cachedBytes: number;
  entryCount: number;
  hitCount: number;
  missCount: number;
  prefetchedCount: number;
  activeKinds: MediaKind[];
  errorCount: number;
  lastError: string | null;
  updatedAt: number;
}

export interface BgRangeFetchResult {
  ok: boolean;
  status: number;
  contentType: string;
  contentRange: string | null;
  totalSize: number | null;
  base64: string;
  error?: string;
}

export interface ClearState {
  clearAllTimestamp: number;
  originClearTimestamp: number;
}

export interface TabStatsPayload {
  origin: string;
  settings: ExtensionSettings;
  originStats: OriginCacheStats | null;
  iframeActiveCount: number;
  iframeHitCount: number;
  iframeMissCount: number;
  iframeCachedBytes: number;
  iframeErrorCount: number;
  totalCachedBytes: number;
  totalSites: number;
  injectable: boolean;
}

export type {
  BridgeToIsolatedMessage,
  BridgeToMainMessage,
  RuntimeMessage,
} from './messages.ts';
