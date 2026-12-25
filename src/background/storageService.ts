import {
  clampInteger,
  DEFAULT_SETTINGS,
  MAX_CACHE_MB,
  MIN_CACHE_MB,
  STORAGE_KEY_ORIGINS,
  STORAGE_KEY_PENDING_CLEARS,
  STORAGE_KEY_SETTINGS,
} from '../shared/constants.ts';
import type { ClearState, ExtensionSettings, OriginCacheStats } from '../shared/types.ts';
import {
  ackOriginCleared,
  enqueueStorage,
  markClearAll as markClearAllImpl,
  markOriginCleared,
  pruneMapBySize,
  readLocal,
  type OriginStatsMap,
  type TimestampMap,
} from './storageClear.ts';

export { ackOriginCleared, enqueueStorage, markOriginCleared };

export function isActiveOriginStats(stats: OriginCacheStats): boolean {
  return stats.entryCount > 0 || stats.hitCount > 0;
}

export async function getSettings(): Promise<ExtensionSettings> {
  const saved = await readLocal<Partial<ExtensionSettings>>(STORAGE_KEY_SETTINGS, {});
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    disabledOrigins: Array.isArray(saved.disabledOrigins) ? saved.disabledOrigins : [],
    settingsRevision: typeof saved.settingsRevision === 'number' ? saved.settingsRevision : 1,
  };
}

export function updateSettings(patch: Partial<ExtensionSettings>): Promise<ExtensionSettings> {
  return enqueueStorage(async () => {
    const cur = await getSettings();
    const num = (v: unknown, min: number, max: number, fb: number) =>
      typeof v === 'number' ? clampInteger(v, min, max) : fb;
    const next: ExtensionSettings = {
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : cur.enabled,
      maxCacheMb: num(patch.maxCacheMb, MIN_CACHE_MB, MAX_CACHE_MB, cur.maxCacheMb),
      concurrency: num(patch.concurrency, 1, 6, cur.concurrency),
      lookaheadSegments: num(patch.lookaheadSegments, 1, 12, cur.lookaheadSegments),
      disabledOrigins: Array.isArray(patch.disabledOrigins)
        ? patch.disabledOrigins.filter((i): i is string => typeof i === 'string').slice(0, 200)
        : cur.disabledOrigins,
      clearAllTimestamp: cur.clearAllTimestamp,
      settingsRevision: cur.settingsRevision + 1,
    };
    await chrome.storage.local.set({ [STORAGE_KEY_SETTINGS]: next });
    return next;
  });
}

export function toggleOriginEnabled(origin: string, enabled: boolean): Promise<ExtensionSettings> {
  return enqueueStorage(async () => {
    const cur = await getSettings();
    const disabled = new Set(cur.disabledOrigins);
    if (enabled) {
      disabled.delete(origin);
    } else {
      disabled.add(origin);
    }
    const next: ExtensionSettings = {
      ...cur,
      disabledOrigins: Array.from(disabled),
      settingsRevision: cur.settingsRevision + 1,
    };
    await chrome.storage.local.set({ [STORAGE_KEY_SETTINGS]: next });
    return next;
  });
}

export function reportOriginStats(stats: OriginCacheStats): Promise<void> {
  if (!stats.origin || stats.origin === 'null' || !isActiveOriginStats(stats)) {
    return Promise.resolve();
  }
  return enqueueStorage(async () => {
    const [settings, pending, current] = await Promise.all([
      getSettings(),
      readLocal<TimestampMap>(STORAGE_KEY_PENDING_CLEARS, {}),
      readLocal<OriginStatsMap>(STORAGE_KEY_ORIGINS, {}),
    ]);
    const minTs = Math.max(settings.clearAllTimestamp, pending[stats.origin] ?? 0);
    if (stats.updatedAt < minTs) {
      return;
    }
    const pruned = pruneMapBySize({ ...current, [stats.origin]: stats }, (s) => s.updatedAt);
    await chrome.storage.local.set({ [STORAGE_KEY_ORIGINS]: pruned });
  });
}

export const getAllOriginStats = (): Promise<OriginStatsMap> =>
  readLocal<OriginStatsMap>(STORAGE_KEY_ORIGINS, {});

export async function getClearState(origin: string): Promise<ClearState> {
  const settings = await getSettings();
  const pending = await readLocal<TimestampMap>(STORAGE_KEY_PENDING_CLEARS, {});
  return {
    clearAllTimestamp: settings.clearAllTimestamp,
    originClearTimestamp: pending[origin] ?? 0,
  };
}

export const markClearAll = (): Promise<ExtensionSettings> => markClearAllImpl(getSettings);
