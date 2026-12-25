import { isOriginEnabled, MB } from '../shared/constants.ts';
import type { OriginCacheStats, TabStatsPayload } from '../shared/types.ts';
import { formatBytes, formatHitRate, formatMbLimit, formatMediaKinds } from './popupState.ts';

function getEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`找不到元素：${id}`);
  }
  return el as T;
}

export interface PopupElements {
  stateBadge: HTMLSpanElement;
  siteLabel: HTMLParagraphElement;
  notice: HTMLParagraphElement;
  siteCard: HTMLElement;
  globalToggle: HTMLInputElement;
  siteToggle: HTMLInputElement;
  hitRateValue: HTMLSpanElement;
  hitMissValue: HTMLSpanElement;
  prefetchValue: HTMLSpanElement;
  kindsValue: HTMLSpanElement;
  iframeRow: HTMLParagraphElement;
  diagRow: HTMLParagraphElement;
  storageText: HTMLSpanElement;
  storageTrack: HTMLDivElement;
  storageBar: HTMLDivElement;
  entryText: HTMLSpanElement;
  globalStorageText: HTMLSpanElement;
  maxCacheSelect: HTMLSelectElement;
  concurrencyInput: HTMLInputElement;
  concurrencyValue: HTMLSpanElement;
  lookaheadInput: HTMLInputElement;
  lookaheadValue: HTMLSpanElement;
  clearSiteBtn: HTMLButtonElement;
  clearAllBtn: HTMLButtonElement;
  statusMsg: HTMLParagraphElement;
}

export function getPopupElements(): PopupElements {
  return {
    stateBadge: getEl('stateBadge'), siteLabel: getEl('siteLabel'), notice: getEl('notice'),
    siteCard: getEl('siteCard'), globalToggle: getEl('globalToggle'),
    siteToggle: getEl('siteToggle'), hitRateValue: getEl('hitRateValue'),
    hitMissValue: getEl('hitMissValue'), prefetchValue: getEl('prefetchValue'),
    kindsValue: getEl('kindsValue'), iframeRow: getEl('iframeRow'), diagRow: getEl('diagRow'),
    storageText: getEl('storageText'), storageTrack: getEl('storageTrack'),
    storageBar: getEl('storageBar'), entryText: getEl('entryText'),
    globalStorageText: getEl('globalStorageText'), maxCacheSelect: getEl('maxCacheSelect'),
    concurrencyInput: getEl('concurrencyInput'), concurrencyValue: getEl('concurrencyValue'),
    lookaheadInput: getEl('lookaheadInput'), lookaheadValue: getEl('lookaheadValue'),
    clearSiteBtn: getEl('clearSiteBtn'), clearAllBtn: getEl('clearAllBtn'),
    statusMsg: getEl('statusMsg'),
  };
}

export function renderPopupView(
  ui: PopupElements,
  currentOrigin: string | null,
  state: TabStatsPayload,
  liveStats: OriginCacheStats | null,
): void {
  const originBytes = state.originStats?.cachedBytes ?? 0;
  const stats = liveStats && liveStats.cachedBytes >= originBytes
    ? liveStats
    : (state.originStats ?? liveStats);
  const { settings } = state;
  const siteEnabled = Boolean(currentOrigin && isOriginEnabled(settings, currentOrigin));

  ui.globalToggle.checked = settings.enabled;
  ui.maxCacheSelect.value = String(settings.maxCacheMb);
  ui.concurrencyInput.value = String(settings.concurrency);
  ui.concurrencyValue.textContent = String(settings.concurrency);
  ui.lookaheadInput.value = String(settings.lookaheadSegments);
  ui.lookaheadValue.textContent = String(settings.lookaheadSegments);

  if (!state.injectable || !currentOrigin) {
    ui.stateBadge.textContent = '不支援';
    ui.stateBadge.className = 'state-badge unsupported';
    ui.siteLabel.textContent = '此頁面不支援快取加速';
    ui.siteLabel.title = '';
    ui.notice.textContent = '請切換至一般 HTTP / HTTPS 影片網站使用。';
    ui.notice.classList.remove('hidden');
    ui.siteCard.classList.add('dimmed');
    ui.siteToggle.disabled = true;
    ui.siteToggle.checked = false;
    ui.clearSiteBtn.disabled = true;
  } else {
    ui.siteLabel.textContent = currentOrigin;
    ui.siteLabel.title = currentOrigin;
    ui.notice.classList.add('hidden');
    ui.notice.textContent = '';
    ui.siteToggle.disabled = !settings.enabled;
    ui.siteToggle.checked = settings.enabled ? siteEnabled : false;
    ui.siteCard.classList.toggle('dimmed', !siteEnabled);
    ui.clearSiteBtn.disabled = (stats?.entryCount ?? 0) === 0;
    ui.stateBadge.textContent = !settings.enabled ? '已暫停' : siteEnabled ? '加速中' : '本站停用';
    ui.stateBadge.className = siteEnabled ? 'state-badge' : 'state-badge paused';
  }

  const hits = stats?.hitCount ?? 0;
  const misses = stats?.missCount ?? 0;
  const prefetched = stats?.prefetchedCount ?? 0;
  ui.hitRateValue.textContent = formatHitRate(stats);
  ui.hitMissValue.textContent = `${hits} / ${misses}`;
  ui.prefetchValue.textContent = String(prefetched);
  ui.hitRateValue.classList.toggle('muted', !siteEnabled || hits === 0);
  ui.hitMissValue.classList.toggle('muted', !siteEnabled || hits === 0);
  ui.prefetchValue.classList.toggle('muted', !siteEnabled || prefetched === 0);
  ui.kindsValue.textContent = formatMediaKinds(stats);
  ui.kindsValue.classList.toggle('muted', !siteEnabled || ui.kindsValue.textContent === '暫無');

  if (state.iframeActiveCount > 0) {
    const size = formatBytes(state.iframeCachedBytes);
    const counts = `${state.iframeHitCount}/${state.iframeMissCount}`;
    ui.iframeRow.textContent = `iframe（${state.iframeActiveCount}）：${counts}（${size}）`;
    ui.iframeRow.classList.remove('hidden');
  } else {
    ui.iframeRow.textContent = '';
    ui.iframeRow.classList.add('hidden');
  }
  const totalErrors = (stats?.errorCount ?? 0) + state.iframeErrorCount;
  if (totalErrors > 0) {
    ui.diagRow.textContent = `診斷警示：${totalErrors} 次（${stats?.lastError ?? 'iframe 錯誤'}）`;
    ui.diagRow.classList.remove('hidden');
  } else {
    ui.diagRow.textContent = '';
    ui.diagRow.classList.add('hidden');
  }

  const siteBytes = stats?.cachedBytes ?? 0;
  const ratio = Math.min(100, Math.round((siteBytes / (settings.maxCacheMb * MB)) * 100));
  ui.storageText.textContent = `${formatBytes(siteBytes)} / ${formatMbLimit(settings.maxCacheMb)}`;
  ui.storageBar.style.width = siteBytes > 0 && ratio === 0 ? '3px' : `${ratio}%`;
  ui.storageTrack.setAttribute('aria-valuenow', String(ratio));
  ui.entryText.textContent = `${stats?.entryCount ?? 0} 個分片`;
  const totalBytes = Math.max(siteBytes, state.totalCachedBytes);
  ui.globalStorageText.textContent = `全域 ${formatBytes(totalBytes)}（${state.totalSites} 網站）`;
  ui.clearAllBtn.disabled = state.totalSites === 0 && totalBytes === 0;
}
