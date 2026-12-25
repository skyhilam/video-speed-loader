import { BRIDGE_CHANNEL, BRIDGE_INIT_EVENT } from '../shared/constants.ts';
import type { BridgeToMainMessage, OriginCacheStats } from '../shared/types.ts';
import {
  isBridgeToIsolatedMessage,
  sendRuntime,
  UNREACHABLE_BG_RESULT,
} from './isolatedHelpers.ts';

export function setupPortHandshake(
  origin: string,
  port: MessagePort,
  onReady: () => void,
  pendingStats: Map<string, (stats: OriginCacheStats | null) => void>,
  pendingClears: Map<string, (ok: boolean) => void>,
): void {
  port.onmessage = (event: MessageEvent<unknown>) => {
    if (!isBridgeToIsolatedMessage(event.data)) {
      return;
    }
    const msg = event.data;
    if (msg.type === 'MAIN_READY') {
      onReady();
    } else if (msg.type === 'STATS_REPORT') {
      void sendRuntime({ type: 'STATS_REPORT', stats: { ...msg.stats, origin } });
    } else if (msg.type === 'STATS_RESPONSE') {
      pendingStats.get(msg.requestId)?.(msg.stats);
      pendingStats.delete(msg.requestId);
    } else if (msg.type === 'CLEAR_CACHE_DONE') {
      pendingClears.get(msg.requestId)?.(msg.ok);
      pendingClears.delete(msg.requestId);
    } else if (msg.type === 'BG_RANGE_FETCH') {
      void sendRuntime<typeof UNREACHABLE_BG_RESULT>({
        type: 'BG_RANGE_FETCH',
        url: msg.url,
        rangeHeader: msg.rangeHeader,
      }).then((result) => {
        const reply: BridgeToMainMessage = {
          channel: BRIDGE_CHANNEL,
          direction: 'to-main',
          type: 'BG_RANGE_FETCH_RESULT',
          requestId: msg.requestId,
          result: result ?? UNREACHABLE_BG_RESULT,
        };
        port.postMessage(reply);
      });
    }
  };
  port.start();
}

export function initiatePortTransfer(origin: string, port2: MessagePort): void {
  let transferred = false;
  const transferOnce = (): void => {
    if (transferred) {
      return;
    }
    transferred = true;
    window.removeEventListener(`${BRIDGE_INIT_EVENT}-alive`, transferOnce);
    window.postMessage({ channel: BRIDGE_CHANNEL, type: 'PORT_INIT' }, origin, [port2]);
  };
  window.addEventListener(`${BRIDGE_INIT_EVENT}-alive`, transferOnce);
  window.dispatchEvent(new CustomEvent(`${BRIDGE_INIT_EVENT}-ping`));
  window.setTimeout(transferOnce, 20);
}
