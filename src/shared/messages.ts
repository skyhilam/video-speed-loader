import type {
  BgRangeFetchResult,
  ExtensionSettings,
  MainRuntimeConfig,
  OriginCacheStats,
} from './types.ts';

export type BridgeToMainMessage =
  | {
    channel: string;
    direction: 'to-main';
    type: 'SETTINGS_UPDATE';
    config: MainRuntimeConfig;
  }
  | {
    channel: string;
    direction: 'to-main';
    type: 'GET_STATS';
    requestId: string;
  }
  | {
    channel: string;
    direction: 'to-main';
    type: 'CLEAR_CACHE';
    requestId: string;
    clearTimestamp: number;
  }
  | {
    channel: string;
    direction: 'to-main';
    type: 'BG_RANGE_FETCH_RESULT';
    requestId: string;
    result: BgRangeFetchResult;
  };

export type BridgeToIsolatedMessage =
  | {
    channel: string;
    direction: 'to-isolated';
    type: 'MAIN_READY';
  }
  | {
    channel: string;
    direction: 'to-isolated';
    type: 'STATS_REPORT';
    stats: OriginCacheStats;
  }
  | {
    channel: string;
    direction: 'to-isolated';
    type: 'STATS_RESPONSE';
    requestId: string;
    stats: OriginCacheStats;
  }
  | {
    channel: string;
    direction: 'to-isolated';
    type: 'CLEAR_CACHE_DONE';
    requestId: string;
    ok: boolean;
  }
  | {
    channel: string;
    direction: 'to-isolated';
    type: 'BG_RANGE_FETCH';
    requestId: string;
    url: string;
    rangeHeader: string;
  };

export type RuntimeMessage =
  | { type: 'GET_INIT_STATE'; origin: string }
  | { type: 'STATS_REPORT'; stats: OriginCacheStats }
  | { type: 'ACK_ORIGIN_CLEARED'; clearTimestamp: number }
  | { type: 'BG_RANGE_FETCH'; url: string; rangeHeader: string }
  | { type: 'GET_POPUP_STATE'; origin: string | null; tabId: number | null }
  | { type: 'UPDATE_SETTINGS'; patch: Partial<ExtensionSettings> }
  | { type: 'TOGGLE_ORIGIN'; origin: string; enabled: boolean }
  | { type: 'CLEAR_ORIGIN_CACHE'; origin: string }
  | { type: 'CLEAR_ALL_CACHE' }
  | { type: 'CLEAR_SITE_CACHE'; targetOrigin: string | null; clearTimestamp: number }
  | { type: 'GET_TAB_STATS' };
