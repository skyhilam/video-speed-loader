import assert from 'node:assert/strict';
import test from 'node:test';

import { isPopupSender, routeRuntimeMessage } from '../src/background/messageRouter.ts';
import type { OriginCacheStats } from '../src/shared/types.ts';

test('isPopupSender 允許工具列與分頁開啟之 Popup，但封鎖內容腳本', () => {
  const fakeTab = { id: 7 } as chrome.tabs.Tab;
  assert.equal(isPopupSender({ id: 'ext1' }), true);
  assert.equal(
    isPopupSender({ id: 'ext1', tab: fakeTab, url: 'chrome-extension://ext1/popup/popup.html' }),
    true,
  );
  assert.equal(
    isPopupSender({
      id: 'ext1',
      tab: fakeTab,
      url: 'chrome-extension://ext1/popup/popup.html?a=1',
    }),
    true,
  );
  assert.equal(
    isPopupSender({ id: 'ext1', url: 'chrome-extension://ext1/options/index.html' }),
    false,
  );
  assert.equal(
    isPopupSender({ id: 'ext1', tab: fakeTab, url: 'https://video.example.com/watch' }),
    false,
  );
  assert.equal(
    isPopupSender({ id: 'ext1', tab: fakeTab, url: 'chrome-extension://ext1/options/index.html' }),
    false,
  );
  assert.equal(isPopupSender({ id: 'ext1', tab: fakeTab }), false);
});

test('routeRuntimeMessage 拒絕內容腳本呼叫管理與清除訊息', async () => {
  const stats = new Map<number, Map<number, OriginCacheStats>>();
  const contentSender: chrome.runtime.MessageSender = {
    id: 'ext1',
    tab: { id: 3 } as chrome.tabs.Tab,
    url: 'https://evil.example.com/',
  };
  assert.equal(
    await routeRuntimeMessage(
      { type: 'GET_POPUP_STATE', origin: 'https://evil.example.com', tabId: 3 },
      contentSender,
      'https://evil.example.com',
      stats,
    ),
    null,
  );
  assert.equal(
    await routeRuntimeMessage(
      { type: 'CLEAR_ALL_CACHE' },
      contentSender,
      'https://evil.example.com',
      stats,
    ),
    null,
  );
  assert.equal(
    await routeRuntimeMessage(
      { type: 'UPDATE_SETTINGS', patch: { enabled: false } },
      contentSender,
      'https://evil.example.com',
      stats,
    ),
    null,
  );
});
