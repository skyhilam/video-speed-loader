import type { ExtensionSettings } from './types.ts';

export const DB_NAME = 'video_speed_loader_cache_v1';
export const DB_VERSION = 1;
export const SEGMENTS_STORE = 'segments';
export const META_STORE = 'meta';
export const INDEX_LAST_ACCESSED = 'by_lastAccessedAt';

export const MB = 1024 * 1024;
export const MIN_CACHE_MB = 100;
export const MAX_CACHE_MB = 4096;
export const MAX_SINGLE_SEGMENT_BYTES = 50 * MB;
export const MAX_SINGLE_SEGMENT_RATIO = 0.25;
export const MAX_PLAYLIST_BYTES = 2 * MB;
export const LRU_TARGET_RATIO = 0.9;

export const DIRECT_MP4_CHUNK_BYTES = 2 * MB;
export const BG_RANGE_CHUNK_BYTES = 1 * MB;
export const MAX_DIRECT_MP4_BYTES = 150 * MB;
export const MAX_DIRECT_MP4_RATIO = 0.4;

export const ACCESS_TIME_UPDATE_INTERVAL_MS = 60_000;
export const STATS_REPORT_THROTTLE_MS = 2_000;
export const PREFETCH_BACKOFF_MS = 30_000;
export const IDB_RETRY_BACKOFF_MS = 15_000;
export const MP4_RETRY_BACKOFF_MS = 60_000;
export const RANGE_REQUEST_TIMEOUT_MS = 25_000;
export const MAX_STORED_ORIGINS = 50;
export const MAX_PENDING_BG_FETCHES = 8;

export const BRIDGE_CHANNEL = 'vsl-bridge-v2';
export const BRIDGE_INIT_EVENT = 'vsl-port-init-v2';
export const STORAGE_KEY_SETTINGS = 'vsl_settings_v1';
export const STORAGE_KEY_ORIGINS = 'vsl_origins_v1';
export const STORAGE_KEY_PENDING_CLEARS = 'vsl_pending_clears_v1';
export const STORAGE_KEY_ORIGIN_CLEARED = 'vsl_origin_cleared_v1';

export const DEFAULT_SETTINGS: ExtensionSettings = {
  enabled: true,
  maxCacheMb: 500,
  concurrency: 3,
  lookaheadSegments: 5,
  disabledOrigins: [],
  clearAllTimestamp: 0,
  settingsRevision: 1,
};

export function isOriginEnabled(settings: ExtensionSettings, origin: string): boolean {
  if (!settings.enabled) {
    return false;
  }
  return !settings.disabledOrigins.includes(origin);
}

export function clampInteger(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, Math.round(value)));
}
