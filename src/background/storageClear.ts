import {
  DEFAULT_SETTINGS,
  MAX_STORED_ORIGINS,
  STORAGE_KEY_ORIGIN_CLEARED,
  STORAGE_KEY_ORIGINS,
  STORAGE_KEY_PENDING_CLEARS,
  STORAGE_KEY_SETTINGS,
} from '../shared/constants.ts';
import type { ExtensionSettings, OriginCacheStats } from '../shared/types.ts';
import { notifyTabsToClear, withoutKey } from './clearNotifier.ts';

export type OriginStatsMap = Record<string, OriginCacheStats>;
export type TimestampMap = Record<string, number>;

let storageChain: Promise<unknown> = Promise.resolve();
let lastClearTs = 0;

export function enqueueStorage<T>(fn: () => Promise<T>): Promise<T> {
  const run = storageChain.then(fn, fn);
  storageChain = run.catch(() => undefined);
  return run;
}

export function nextClearTs(): number {
  lastClearTs = Math.max(lastClearTs + 1, Date.now());
  return lastClearTs;
}

export async function readLocal<T>(key: string, fallback: T): Promise<T> {
  const result = await chrome.storage.local.get(key);
  return (result[key] as T | undefined) ?? fallback;
}

export function pruneMapBySize<T>(
  map: Record<string, T>,
  rank: (v: T) => number,
): Record<string, T> {
  const entries = Object.entries(map);
  if (entries.length <= MAX_STORED_ORIGINS) {
    return map;
  }
  entries.sort((a, b) => rank(b[1]) - rank(a[1]));
  return Object.fromEntries(entries.slice(0, MAX_STORED_ORIGINS));
}

export function ackOriginCleared(origin: string, ts: number): Promise<void> {
  return enqueueStorage(async () => {
    const map = await readLocal<TimestampMap>(STORAGE_KEY_ORIGIN_CLEARED, {});
    if (ts > (map[origin] ?? 0)) {
      const pruned = pruneMapBySize({ ...map, [origin]: ts }, (v) => v);
      await chrome.storage.local.set({ [STORAGE_KEY_ORIGIN_CLEARED]: pruned });
    }
  });
}

export async function markOriginCleared(origin: string): Promise<void> {
  const clearTs = await enqueueStorage(async () => {
    const ts = nextClearTs();
    const pending = await readLocal<TimestampMap>(STORAGE_KEY_PENDING_CLEARS, {});
    const map = await readLocal<OriginStatsMap>(STORAGE_KEY_ORIGINS, {});
    await chrome.storage.local.set({
      [STORAGE_KEY_PENDING_CLEARS]: pruneMapBySize({ ...pending, [origin]: ts }, (v) => v),
      [STORAGE_KEY_ORIGINS]: withoutKey(map, origin),
    });
    return ts;
  });
  await notifyTabsToClear(origin, clearTs);
}

export async function markClearAll(
  getSettings: () => Promise<ExtensionSettings>,
): Promise<ExtensionSettings> {
  const { next, clearTs } = await enqueueStorage(async () => {
    const cur = (await getSettings()) ?? DEFAULT_SETTINGS;
    const ts = nextClearTs();
    const updated: ExtensionSettings = {
      ...cur,
      clearAllTimestamp: ts,
      settingsRevision: cur.settingsRevision + 1,
    };
    await chrome.storage.local.set({
      [STORAGE_KEY_SETTINGS]: updated,
      [STORAGE_KEY_ORIGINS]: {},
      [STORAGE_KEY_PENDING_CLEARS]: {},
      [STORAGE_KEY_ORIGIN_CLEARED]: {},
    });
    return { next: updated, clearTs: ts };
  });
  await notifyTabsToClear(null, clearTs);
  return next;
}
