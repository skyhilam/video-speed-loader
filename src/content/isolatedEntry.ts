import {
  BRIDGE_CHANNEL,
  STORAGE_KEY_PENDING_CLEARS,
  STORAGE_KEY_SETTINGS,
} from '../shared/constants.ts';
import type {
  BridgeToMainMessage,
  ClearState,
  ExtensionSettings,
  OriginCacheStats,
  RuntimeMessage,
} from '../shared/types.ts';
import {
  buildMainRuntimeConfig,
  createRequestWaiter,
  readOriginClearMarker,
  sendRuntime,
} from './isolatedHelpers.ts';
import { initiatePortTransfer, setupPortHandshake } from './isolatedPort.ts';

const ISOLATED_GUARD = Symbol.for('video_speed_loader_isolated_v1');

interface InitStateResponse {
  settings: ExtensionSettings;
  clearState: ClearState;
}

function bootstrapIsolatedWorld(): void {
  const globalFlags = window as unknown as Record<symbol, boolean | undefined>;
  const origin = window.location.origin;
  if (globalFlags[ISOLATED_GUARD] || origin === 'null') {
    return;
  }
  globalFlags[ISOLATED_GUARD] = true;

  const pendingStats = new Map<string, (stats: OriginCacheStats | null) => void>();
  const pendingClears = new Map<string, (ok: boolean) => void>();
  const channel = new MessageChannel();
  const mainPort = channel.port1;
  let latestSettings: ExtensionSettings | null = null;
  let mainReady = false;

  const postToMain = (message: BridgeToMainMessage): void => {
    mainPort.postMessage(message);
  };

  const pushConfig = (settings: ExtensionSettings): void => {
    if (mainReady) {
      postToMain({
        channel: BRIDGE_CHANNEL,
        direction: 'to-main',
        type: 'SETTINGS_UPDATE',
        config: buildMainRuntimeConfig(settings, origin),
      });
    }
  };
  let inFlightClearTs = 0;
  const triggerMainClear = async (clearTimestamp: number): Promise<boolean> => {
    if (clearTimestamp <= inFlightClearTs) {
      return false;
    }
    inFlightClearTs = clearTimestamp;
    const ok = await createRequestWaiter(pendingClears, 3_500, false, (requestId) => {
      const msg: BridgeToMainMessage = {
        channel: BRIDGE_CHANNEL, direction: 'to-main',
        type: 'CLEAR_CACHE', requestId, clearTimestamp,
      };
      postToMain(msg);
    });
    if (ok) {
      await sendRuntime({ type: 'ACK_ORIGIN_CLEARED', clearTimestamp });
    }
    inFlightClearTs = 0;
    return ok;
  };
  const applyClearIfNeeded = async (clearAllTs: number, originTs: number): Promise<void> => {
    const requiredTs = Math.max(clearAllTs, originTs);
    if (requiredTs > (await readOriginClearMarker(origin))) {
      await triggerMainClear(requiredTs);
    }
  };

  const onPortReady = (): void => {
    mainReady = true;
    if (latestSettings) {
      pushConfig(latestSettings);
    }
  };
  setupPortHandshake(origin, mainPort, onPortReady, pendingStats, pendingClears);
  initiatePortTransfer(origin, channel.port2);

  const acceptSettings = (next: ExtensionSettings): void => {
    if (!latestSettings || next.settingsRevision >= latestSettings.settingsRevision) {
      latestSettings = next; pushConfig(next);
    }
  };
  const syncInitState = async (): Promise<void> => {
    const init = await sendRuntime<InitStateResponse>({ type: 'GET_INIT_STATE', origin });
    if (!init) { return; }
    acceptSettings(init.settings);
    await applyClearIfNeeded(
      init.clearState.clearAllTimestamp,
      init.clearState.originClearTimestamp,
    );
  };

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') {
      return;
    }
    const next = changes[STORAGE_KEY_SETTINGS]?.newValue as ExtensionSettings | undefined;
    if (next) {
      acceptSettings(next);
      void applyClearIfNeeded(next.clearAllTimestamp, 0);
    }
    const pending = changes[STORAGE_KEY_PENDING_CLEARS]?.newValue as
      | Record<string, number>
      | undefined;
    const originTs = pending?.[origin];
    if (originTs) {
      void applyClearIfNeeded(0, originTs);
    }
  });

  chrome.runtime.onMessage.addListener((message: RuntimeMessage, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id) {
      return false;
    }
    if (message.type === 'CLEAR_SITE_CACHE') {
      if (message.targetOrigin !== null && message.targetOrigin !== origin) {
        return false;
      }
      void triggerMainClear(message.clearTimestamp).then((ok) => sendResponse({ ok }));
      return true;
    }
    if (message.type === 'GET_TAB_STATS') {
      void createRequestWaiter(pendingStats, 2_000, null, (requestId) => {
        postToMain({ channel: BRIDGE_CHANNEL, direction: 'to-main', type: 'GET_STATS', requestId });
      }).then((stats) => sendResponse(stats));
      return true;
    }
    return false;
  });

  void syncInitState();
}

bootstrapIsolatedWorld();
