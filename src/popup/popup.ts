import type { ExtensionSettings, TabStatsPayload } from '../shared/types.ts';
import { extractOrigin, queryLiveTabStats, sendBgMessage } from './popupState.ts';
import { getPopupElements, renderPopupView } from './popupView.ts';

const ui = getPopupElements();
let currentOrigin: string | null = null;
let statusTimer: number | null = null;
let confirmAllTimer: number | null = null;
let lastSavedSettings: ExtensionSettings | null = null;
let confirmingClearAll = false;

function showStatus(text: string, tone: 'ok' | 'warn' | 'err' = 'ok'): void {
  ui.statusMsg.textContent = text;
  ui.statusMsg.className = tone === 'ok' ? 'status-msg' : `status-msg ${tone}`;
  if (statusTimer !== null) {
    window.clearTimeout(statusTimer);
  }
  if (tone === 'ok') {
    statusTimer = window.setTimeout(() => {
      ui.statusMsg.textContent = '';
      statusTimer = null;
    }, 2_600);
  }
}

function resetClearAllConfirm(): void {
  confirmingClearAll = false;
  ui.clearAllBtn.textContent = '清除全部快取';
  ui.clearAllBtn.classList.remove('confirming');
  if (confirmAllTimer !== null) {
    window.clearTimeout(confirmAllTimer);
    confirmAllTimer = null;
  }
}

async function refresh(): Promise<void> {
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentOrigin = extractOrigin(activeTab?.url);
  const tabId = activeTab?.id ?? null;
  const state = await sendBgMessage<TabStatsPayload>({
    type: 'GET_POPUP_STATE',
    origin: currentOrigin,
    tabId,
  });
  if (!state) {
    showStatus('無法讀取設定狀態', 'err');
    return;
  }
  const liveStats = state.injectable && tabId !== null ? await queryLiveTabStats(tabId) : null;
  lastSavedSettings = state.settings;
  renderPopupView(ui, currentOrigin, state, liveStats);
}

function restoreControlsFromLast(): void {
  const s = lastSavedSettings;
  if (!s) { return; }
  ui.globalToggle.checked = s.enabled;
  ui.maxCacheSelect.value = String(s.maxCacheMb);
  ui.concurrencyInput.value = ui.concurrencyValue.textContent = String(s.concurrency);
  ui.lookaheadInput.value = ui.lookaheadValue.textContent = String(s.lookaheadSegments);
}
async function savePatch(patch: Partial<ExtensionSettings>, okMsg: string): Promise<void> {
  const res = await sendBgMessage<{ settings: ExtensionSettings }>({
    type: 'UPDATE_SETTINGS',
    patch,
  });
  if (!res) { restoreControlsFromLast(); showStatus('更新設定失敗', 'err'); return; }
  await refresh();
  showStatus(okMsg, patch.enabled === false ? 'warn' : 'ok');
}

function bindEvents(): void {
  ui.globalToggle.addEventListener('change', () => {
    const okMsg = ui.globalToggle.checked ? '已啟用全域加速' : '已暫停全域加速';
    void savePatch({ enabled: ui.globalToggle.checked }, okMsg);
  });
  ui.maxCacheSelect.addEventListener('change', () => {
    void savePatch({ maxCacheMb: Number(ui.maxCacheSelect.value) }, '已更新單站容量上限');
  });
  ui.siteToggle.addEventListener('change', async () => {
    if (!currentOrigin) { return; }
    const enabled = ui.siteToggle.checked;
    const res = await sendBgMessage<{ settings: ExtensionSettings }>({
      type: 'TOGGLE_ORIGIN', origin: currentOrigin, enabled,
    });
    if (!res) { ui.siteToggle.checked = !enabled; showStatus('更新網站設定失敗', 'err'); return; }
    await refresh();
    showStatus(enabled ? '已啟用本站加速' : '已停用本站加速', enabled ? 'ok' : 'warn');
  });

  const bindRange = (
    el: HTMLInputElement,
    label: HTMLSpanElement,
    key: 'concurrency' | 'lookaheadSegments',
    msg: string,
  ) => {
    el.addEventListener('input', () => { label.textContent = el.value; });
    el.addEventListener('change', () => { void savePatch({ [key]: Number(el.value) }, msg); });
  };
  bindRange(ui.concurrencyInput, ui.concurrencyValue, 'concurrency', '已更新並發數');
  bindRange(ui.lookaheadInput, ui.lookaheadValue, 'lookaheadSegments', '已更新預載段數');

  ui.clearSiteBtn.addEventListener('click', async () => {
    if (!currentOrigin) {
      return;
    }
    ui.clearSiteBtn.disabled = true;
    const res = await sendBgMessage<{ ok: boolean }>({
      type: 'CLEAR_ORIGIN_CACHE',
      origin: currentOrigin,
    });
    if (!res?.ok) {
      ui.clearSiteBtn.disabled = false;
    }
    await refresh();
    showStatus(res?.ok ? '已清除本站快取' : '清除本站快取失敗', res?.ok ? 'ok' : 'err');
  });

  ui.clearAllBtn.addEventListener('click', async () => {
    if (!confirmingClearAll) {
      confirmingClearAll = true;
      ui.clearAllBtn.textContent = '再按確認清除全部';
      ui.clearAllBtn.classList.add('confirming');
      showStatus('將清除所有網站快取，5 秒內再按確認', 'warn');
      confirmAllTimer = window.setTimeout(resetClearAllConfirm, 5_000);
      return;
    }
    resetClearAllConfirm();
    ui.clearAllBtn.disabled = true;
    ui.clearSiteBtn.disabled = true;
    const res = await sendBgMessage<{ ok: boolean }>({ type: 'CLEAR_ALL_CACHE' });
    if (!res?.ok) {
      ui.clearAllBtn.disabled = false;
      ui.clearSiteBtn.disabled = !currentOrigin;
    }
    await refresh();
    showStatus(res?.ok ? '已清除全部快取' : '清除全部快取失敗', res?.ok ? 'ok' : 'err');
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && confirmingClearAll) {
      resetClearAllConfirm();
      showStatus('已取消清除全部快取', 'ok');
    }
  });
}

bindEvents();
void refresh();
