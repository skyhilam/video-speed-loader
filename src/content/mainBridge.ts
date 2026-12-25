import { BRIDGE_CHANNEL, BRIDGE_INIT_EVENT } from '../shared/constants.ts';
import type { BgRangeFetchResult, BridgeToIsolatedMessage } from '../shared/types.ts';
import {
  createPendingFetchRequester,
  EMPTY_BRIDGE_RESULT,
  isBridgeToMainMessage,
  STATS_REPORT_THROTTLE_MS,
  type MainBridge,
  type MainBridgeHandlers,
} from './mainBridgeHelpers.ts';

export { EMPTY_BRIDGE_RESULT, type MainBridge, type MainBridgeHandlers };

export function createMainBridge(handlers: MainBridgeHandlers): MainBridge {
  const pendingFetches = new Map<string, (result: BgRangeFetchResult) => void>();
  let port: MessagePort | null = null;
  let reportTimer: number | null = null;

  const post = (message: BridgeToIsolatedMessage): void => {
    port?.postMessage(message);
  };

  const handlePortMessage = (event: MessageEvent<unknown>): void => {
    if (!isBridgeToMainMessage(event.data)) {
      return;
    }
    const msg = event.data;
    if (msg.type === 'SETTINGS_UPDATE') {
      handlers.onConfigUpdate(msg.config);
    } else if (msg.type === 'GET_STATS') {
      void handlers.getStats().then((stats) => {
        post({
          channel: BRIDGE_CHANNEL,
          direction: 'to-isolated',
          type: 'STATS_RESPONSE',
          requestId: msg.requestId,
          stats,
        });
      });
    } else if (msg.type === 'CLEAR_CACHE') {
      if (reportTimer !== null) {
        window.clearTimeout(reportTimer);
        reportTimer = null;
      }
      void handlers.onClearCache().then((ok) => {
        post({
          channel: BRIDGE_CHANNEL,
          direction: 'to-isolated',
          type: 'CLEAR_CACHE_DONE',
          requestId: msg.requestId,
          ok,
        });
      });
    } else if (msg.type === 'BG_RANGE_FETCH_RESULT') {
      const resolver = pendingFetches.get(msg.requestId);
      if (resolver) {
        pendingFetches.delete(msg.requestId);
        resolver(msg.result);
      }
    }
  };

  const onIsoPing = (): void => {
    if (!port) {
      window.dispatchEvent(new CustomEvent(`${BRIDGE_INIT_EVENT}-alive`));
    }
  };

  const onPortTransfer = (event: MessageEvent<unknown>): void => {
    if (port || event.source !== window || event.origin !== window.location.origin) {
      return;
    }
    const data = event.data as { channel?: string; type?: string } | null;
    const transferred = event.ports[0];
    if (!data || data.channel !== BRIDGE_CHANNEL || data.type !== 'PORT_INIT' || !transferred) {
      return;
    }
    port = transferred;
    window.removeEventListener('message', onPortTransfer);
    window.removeEventListener(`${BRIDGE_INIT_EVENT}-ping`, onIsoPing);
    port.onmessage = handlePortMessage;
    port.start();
    post({ channel: BRIDGE_CHANNEL, direction: 'to-isolated', type: 'MAIN_READY' });
  };

  if (window.location.origin !== 'null') {
    window.addEventListener('message', onPortTransfer);
    window.addEventListener(`${BRIDGE_INIT_EVENT}-ping`, onIsoPing);
    window.dispatchEvent(new CustomEvent(`${BRIDGE_INIT_EVENT}-alive`));
  }

  return {
    requestBgRangeFetch: createPendingFetchRequester(() => port, pendingFetches),
    scheduleStatsReport: () => {
      if (!port || reportTimer !== null) {
        return;
      }
      reportTimer = window.setTimeout(() => {
        reportTimer = null;
        void handlers.getStats().then((stats) => {
          post({ channel: BRIDGE_CHANNEL, direction: 'to-isolated', type: 'STATS_REPORT', stats });
        });
      }, STATS_REPORT_THROTTLE_MS);
    },
  };
}
