import {
  BRIDGE_CHANNEL,
  MAX_PENDING_BG_FETCHES,
  STATS_REPORT_THROTTLE_MS,
} from '../shared/constants.ts';
import type {
  BgRangeFetchResult,
  BridgeToIsolatedMessage,
  BridgeToMainMessage,
  MainRuntimeConfig,
  OriginCacheStats,
} from '../shared/types.ts';

export const EMPTY_BRIDGE_RESULT: BgRangeFetchResult = {
  ok: false,
  status: 0,
  contentType: '',
  contentRange: null,
  totalSize: null,
  base64: '',
  error: 'bridge_unavailable',
};

export interface MainBridgeHandlers {
  onConfigUpdate: (config: MainRuntimeConfig) => void;
  getStats: () => Promise<OriginCacheStats>;
  onClearCache: () => Promise<boolean>;
}

export interface MainBridge {
  requestBgRangeFetch: (url: string, rangeHeader: string) => Promise<BgRangeFetchResult>;
  scheduleStatsReport: () => void;
}

export function isBridgeToMainMessage(data: unknown): data is BridgeToMainMessage {
  if (!data || typeof data !== 'object') {
    return false;
  }
  const msg = data as Partial<BridgeToMainMessage>;
  return msg.channel === BRIDGE_CHANNEL && msg.direction === 'to-main';
}

export function createBridgeRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createPendingFetchRequester(
  getPort: () => MessagePort | null,
  pendingFetches: Map<string, (result: BgRangeFetchResult) => void>,
): (url: string, rangeHeader: string) => Promise<BgRangeFetchResult> {
  return (url, rangeHeader) => {
    const port = getPort();
    if (!port || pendingFetches.size >= MAX_PENDING_BG_FETCHES) {
      return Promise.resolve({ ...EMPTY_BRIDGE_RESULT, error: 'too_many_or_disconnected' });
    }
    const requestId = createBridgeRequestId();
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        if (pendingFetches.delete(requestId)) {
          resolve({ ...EMPTY_BRIDGE_RESULT, error: 'timeout' });
        }
      }, 24_000);
      pendingFetches.set(requestId, (result) => {
        window.clearTimeout(timer);
        resolve(result);
      });
      const msg: BridgeToIsolatedMessage = {
        channel: BRIDGE_CHANNEL,
        direction: 'to-isolated',
        type: 'BG_RANGE_FETCH',
        requestId,
        url,
        rangeHeader,
      };
      port.postMessage(msg);
    });
  };
}

export { STATS_REPORT_THROTTLE_MS };
