import type { OriginCacheStats, TabStatsPayload } from '../shared/types.ts';
import { getAllOriginStats, getSettings, isActiveOriginStats } from './storageService.ts';

export async function buildPopupState(
  origin: string | null,
  tabId: number | null,
  tabFrameStats: Map<number, Map<number, OriginCacheStats>>,
): Promise<TabStatsPayload> {
  const settings = await getSettings();
  const allStats = await getAllOriginStats();
  const activeEntries = Object.values(allStats).filter(isActiveOriginStats);
  const totalCachedBytes = activeEntries.reduce((sum, item) => sum + item.cachedBytes, 0);
  const injectable = Boolean(
    origin && (origin.startsWith('http://') || origin.startsWith('https://')),
  );

  let iframeActiveCount = 0;
  let iframeHitCount = 0;
  let iframeMissCount = 0;
  let iframeErrorCount = 0;
  const iframeBytesByOrigin = new Map<string, number>();

  if (tabId !== null) {
    const frames = tabFrameStats.get(tabId);
    if (frames) {
      for (const [frameId, stats] of frames.entries()) {
        if (frameId === 0 || !isActiveOriginStats(stats)) {
          continue;
        }
        iframeActiveCount += 1;
        iframeHitCount += stats.hitCount;
        iframeMissCount += stats.missCount;
        iframeErrorCount += stats.errorCount;
        const prev = iframeBytesByOrigin.get(stats.origin) ?? 0;
        iframeBytesByOrigin.set(stats.origin, Math.max(prev, stats.cachedBytes));
      }
    }
  }
  const iframeCachedBytes = Array.from(iframeBytesByOrigin.values()).reduce((a, b) => a + b, 0);

  return {
    origin: origin ?? '',
    settings,
    originStats: origin ? (allStats[origin] ?? null) : null,
    iframeActiveCount,
    iframeHitCount,
    iframeMissCount,
    iframeCachedBytes,
    iframeErrorCount,
    totalCachedBytes,
    totalSites: activeEntries.length,
    injectable,
  };
}
