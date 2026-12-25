import { DEFAULT_SETTINGS, STORAGE_KEY_SETTINGS } from '../shared/constants.ts';
import type { OriginCacheStats, RuntimeMessage } from '../shared/types.ts';
import { routeRuntimeMessage } from './messageRouter.ts';
import { enqueueStorage } from './storageService.ts';

const tabFrameStats = new Map<number, Map<number, OriginCacheStats>>();

function getSenderOrigin(sender: chrome.runtime.MessageSender): string | null {
  const sourceUrl = sender.url ?? sender.origin;
  if (!sourceUrl) {
    return null;
  }
  try {
    const parsed = new URL(sourceUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : null;
  } catch {
    return null;
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void enqueueStorage(async () => {
    const existing = await chrome.storage.local.get(STORAGE_KEY_SETTINGS);
    if (!existing[STORAGE_KEY_SETTINGS]) {
      await chrome.storage.local.set({ [STORAGE_KEY_SETTINGS]: DEFAULT_SETTINGS });
    }
  });
});

chrome.tabs.onRemoved.addListener((tabId) => tabFrameStats.delete(tabId));
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === 'loading') {
    tabFrameStats.delete(tabId);
  }
});

chrome.runtime.onMessage.addListener((message: RuntimeMessage, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) {
    return false;
  }
  if (message.type === 'CLEAR_SITE_CACHE' || message.type === 'GET_TAB_STATS') {
    return false;
  }
  void routeRuntimeMessage(message, sender, getSenderOrigin(sender), tabFrameStats)
    .then(sendResponse)
    .catch(() => sendResponse(null));
  return true;
});
