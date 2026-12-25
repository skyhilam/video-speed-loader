import type { OriginCacheStats, RuntimeMessage } from '../shared/types.ts';
import { buildPopupState } from './popupStateBuilder.ts';
import { fetchRangeViaBackground } from './rangeFetcher.ts';
import { failRangeResult } from './rangeHelpers.ts';
import { isOriginEnabled } from '../shared/constants.ts';
import { classifyMediaRequest } from '../shared/mediaClassifier.ts';
import {
  ackOriginCleared,
  getClearState,
  getSettings,
  isActiveOriginStats,
  markClearAll,
  markOriginCleared,
  reportOriginStats,
  toggleOriginEnabled,
  updateSettings,
} from './storageService.ts';

const MAX_STAT_COUNT = 10_000_000;
const MAX_STAT_BYTES = 16 * 1024 * 1024 * 1024;

function clampStat(value: unknown, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.min(max, Math.round(value))
    : 0;
}

export function clearTabFramesByOrigin(
  tabFrameStats: Map<number, Map<number, OriginCacheStats>>,
  origin: string,
): void {
  for (const [tabId, frames] of tabFrameStats.entries()) {
    for (const [frameId, stats] of frames.entries()) {
      if (stats.origin === origin) {
        frames.delete(frameId);
      }
    }
    if (frames.size === 0) {
      tabFrameStats.delete(tabId);
    }
  }
}

export function isPopupSender(sender: chrome.runtime.MessageSender): boolean {
  if (typeof sender.url !== 'string') {
    return !sender.tab;
  }
  const popupPrefix =
    typeof chrome !== 'undefined' && chrome.runtime?.getURL
      ? chrome.runtime.getURL('popup/')
      : sender.id ? `chrome-extension://${sender.id}/popup/` : null;
  if (popupPrefix !== null) {
    return sender.url.startsWith(popupPrefix);
  }
  return !sender.tab;
}

export async function routeRuntimeMessage(
  message: RuntimeMessage,
  sender: chrome.runtime.MessageSender,
  senderOrigin: string | null,
  tabFrameStats: Map<number, Map<number, OriginCacheStats>>,
): Promise<unknown> {
  const isPopup = isPopupSender(sender);
  switch (message.type) {
    case 'GET_INIT_STATE': {
      const settings = await getSettings();
      if (!senderOrigin) {
        return { settings, clearState: { clearAllTimestamp: 0, originClearTimestamp: 0 } };
      }
      return { settings, clearState: await getClearState(senderOrigin) };
    }
    case 'ACK_ORIGIN_CLEARED':
      if (senderOrigin && Number.isFinite(message.clearTimestamp)) {
        await ackOriginCleared(senderOrigin, message.clearTimestamp);
      }
      return { ok: true };
    case 'STATS_REPORT': {
      if (!senderOrigin) {
        return { ok: false };
      }
      const raw = message.stats;
      const verified: OriginCacheStats = {
        origin: senderOrigin,
        cachedBytes: clampStat(raw.cachedBytes, MAX_STAT_BYTES),
        entryCount: clampStat(raw.entryCount, MAX_STAT_COUNT),
        hitCount: clampStat(raw.hitCount, MAX_STAT_COUNT),
        missCount: clampStat(raw.missCount, MAX_STAT_COUNT),
        prefetchedCount: clampStat(raw.prefetchedCount, MAX_STAT_COUNT),
        activeKinds: Array.isArray(raw.activeKinds) ? raw.activeKinds.slice(0, 8) : [],
        errorCount: clampStat(raw.errorCount, MAX_STAT_COUNT),
        lastError: typeof raw.lastError === 'string' ? raw.lastError.slice(0, 140) : null,
        updatedAt: Date.now(),
      };
      if (sender.tab?.id !== undefined && sender.frameId !== undefined) {
        const frames = tabFrameStats.get(sender.tab.id) ?? new Map<number, OriginCacheStats>();
        if (isActiveOriginStats(verified)) {
          frames.set(sender.frameId, verified);
          tabFrameStats.set(sender.tab.id, frames);
        } else {
          frames.delete(sender.frameId);
        }
      }
      await reportOriginStats(verified);
      return { ok: true };
    }
    case 'BG_RANGE_FETCH': {
      if (!sender.tab || !senderOrigin) {
        return failRangeResult('unauthorized');
      }
      if (!isOriginEnabled(await getSettings(), senderOrigin)) {
        return failRangeResult('disabled');
      }
      if (classifyMediaRequest(message.url, 'GET') !== 'direct_video') {
        return failRangeResult('not_video');
      }
      return fetchRangeViaBackground(message.url, message.rangeHeader, senderOrigin);
    }
    case 'GET_POPUP_STATE':
      return isPopup ? buildPopupState(message.origin, message.tabId, tabFrameStats) : null;
    case 'UPDATE_SETTINGS':
      return isPopup ? { settings: await updateSettings(message.patch) } : null;
    case 'TOGGLE_ORIGIN':
      return isPopup
        ? { settings: await toggleOriginEnabled(message.origin, message.enabled) }
        : null;
    case 'CLEAR_ORIGIN_CACHE':
      if (!isPopup) {
        return null;
      }
      clearTabFramesByOrigin(tabFrameStats, message.origin);
      await markOriginCleared(message.origin);
      return { ok: true };
    case 'CLEAR_ALL_CACHE':
      if (!isPopup) {
        return null;
      }
      tabFrameStats.clear();
      return { ok: true, settings: await markClearAll() };
    default:
      return null;
  }
}
