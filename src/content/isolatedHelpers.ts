import {
  BRIDGE_CHANNEL,
  isOriginEnabled,
  STORAGE_KEY_ORIGIN_CLEARED,
} from '../shared/constants.ts';
import type {
  BridgeToIsolatedMessage,
  ExtensionSettings,
  MainRuntimeConfig,
  RuntimeMessage,
} from '../shared/types.ts';

export function isBridgeToIsolatedMessage(data: unknown): data is BridgeToIsolatedMessage {
  if (!data || typeof data !== 'object') {
    return false;
  }
  const msg = data as Partial<BridgeToIsolatedMessage>;
  return msg.channel === BRIDGE_CHANNEL && msg.direction === 'to-isolated';
}

export function buildMainRuntimeConfig(
  settings: ExtensionSettings,
  origin: string,
): MainRuntimeConfig {
  return {
    enabled: isOriginEnabled(settings, origin),
    maxCacheMb: settings.maxCacheMb,
    concurrency: settings.concurrency,
    lookaheadSegments: settings.lookaheadSegments,
    revision: settings.settingsRevision,
  };
}

export async function readOriginClearMarker(origin: string): Promise<number> {
  try {
    const res = await chrome.storage.local.get(STORAGE_KEY_ORIGIN_CLEARED);
    const map = res[STORAGE_KEY_ORIGIN_CLEARED] as Record<string, number> | undefined;
    const value = map?.[origin];
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}

export async function writeOriginClearMarker(origin: string, ts: number): Promise<void> {
  try {
    const res = await chrome.storage.local.get(STORAGE_KEY_ORIGIN_CLEARED);
    const map = (res[STORAGE_KEY_ORIGIN_CLEARED] as Record<string, number> | undefined) ?? {};
    if (ts > (map[origin] ?? 0)) {
      map[origin] = ts;
      await chrome.storage.local.set({ [STORAGE_KEY_ORIGIN_CLEARED]: map });
    }
  } catch {
    // 擴充功能重載期間略過
  }
}

export function sendRuntime<T>(message: RuntimeMessage): Promise<T | null> {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(message, (response: T | undefined) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(response ?? null);
      });
    } catch {
      resolve(null);
    }
  });
}

export function createRequestWaiter<T>(
  pending: Map<string, (value: T) => void>,
  timeoutMs: number,
  fallback: T,
  send: (requestId: string) => void,
): Promise<T> {
  const requestId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      if (pending.delete(requestId)) {
        resolve(fallback);
      }
    }, timeoutMs);
    pending.set(requestId, (value) => {
      window.clearTimeout(timer);
      resolve(value);
    });
    send(requestId);
  });
}

export const UNREACHABLE_BG_RESULT = {
  ok: false,
  status: 0,
  contentType: '',
  contentRange: null,
  totalSize: null,
  base64: '',
  error: 'background_unreachable',
};
