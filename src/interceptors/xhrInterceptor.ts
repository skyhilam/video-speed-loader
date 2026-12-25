import { classifyMediaRequest, isCacheableMediaKind } from '../shared/mediaClassifier.ts';
import type { MediaKind } from '../shared/types.ts';
import { normalizeMediaUrl } from '../shared/urlNormalizer.ts';
import { createInFlightDeferred } from './fetchHelpers.ts';
import type { InterceptorDeps } from './fetchInterceptor.ts';
import {
  attachXhrCachingListener,
  clearXhrShimProps,
  resolveAbsoluteXhrUrl,
  resolveCachedOrInFlight,
  updateXhrHeader,
} from './xhrHelpers.ts';
import { deliverCachedXhrResponse, dispatchSyntheticAbort } from './xhrResponseShim.ts';

interface XhrState {
  method: string;
  url: string;
  isAsync: boolean;
  rangeHeader: string | null;
  hasAuth: boolean;
  aborted: boolean;
  waitingCache: boolean;
  inShim: boolean;
}

export function installXhrInterceptor(deps: InterceptorDeps): void {
  const states = new WeakMap<XMLHttpRequest, XhrState>();
  const origOpen = XMLHttpRequest.prototype.open;
  const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
  const origSend = XMLHttpRequest.prototype.send;
  const origAbort = XMLHttpRequest.prototype.abort;

  XMLHttpRequest.prototype.open = function openPatched(
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    async?: boolean,
    username?: string | null,
    password?: string | null,
  ): void {
    const prev = states.get(this);
    if (prev) {
      prev.aborted = true;
    }
    const isAsync = async === undefined ? true : Boolean(async);
    origOpen.call(this, method, url, isAsync, username ?? null, password ?? null);
    clearXhrShimProps(this);
    states.set(this, {
      method, url: resolveAbsoluteXhrUrl(url), isAsync,
      rangeHeader: null, hasAuth: false, aborted: false, waitingCache: false, inShim: false,
    });
  };

  XMLHttpRequest.prototype.setRequestHeader = function setHeaderPatched(
    this: XMLHttpRequest,
    name: string,
    value: string,
  ): void {
    const state = states.get(this);
    if (state) {
      updateXhrHeader(state, name, value);
    }
    origSetHeader.call(this, name, value);
  };

  XMLHttpRequest.prototype.abort = function abortPatched(this: XMLHttpRequest): void {
    const state = states.get(this);
    if (state) {
      state.aborted = true;
      if (state.waitingCache || state.inShim) {
        state.waitingCache = false; state.inShim = false; dispatchSyntheticAbort(this); return;
      }
    }
    origAbort.call(this);
  };

  const handleAsyncSend = (
    xhr: XMLHttpRequest,
    state: XhrState,
    kind: MediaKind,
    body?: Document | XMLHttpRequestBodyInit | null,
  ): void => {
    const key = normalizeMediaUrl(state.url, state.rangeHeader);
    const playlistKey = normalizeMediaUrl(state.url);
    const epoch = deps.store.getEpoch();
    state.waitingCache = true;
    void resolveCachedOrInFlight(key, deps)
      .catch((error) => {
        deps.diagnostics.record('xhr_cache_read', error);
        return null;
      })
      .then((hit) => {
        if (state.aborted || states.get(xhr) !== state) {
          return;
        }
        state.waitingCache = false;
        if (hit) {
          state.inShim = true;
          xhr.addEventListener('loadend', () => {
            state.inShim = false;
          }, { once: true });
          deps.onHit(kind);
          deps.hlsPrefetcher.onSegmentRequested(playlistKey);
          deliverCachedXhrResponse(
            xhr, hit.record, state.url, hit.cloneBuffer,
            () => state.aborted || states.get(xhr) !== state,
          );
          return;
        }
        const deferred = createInFlightDeferred();
        void deps.inFlight.track(key, deferred.promise);
        deps.onMiss(kind);
        deps.hlsPrefetcher.onSegmentRequested(playlistKey);
        attachXhrCachingListener(xhr, key, state.url, kind, epoch, deps, deferred.resolve);
        try {
          origSend.call(xhr, body);
        } catch (error) {
          deferred.resolve(null);
          deps.diagnostics.record('xhr_orig_send', error);
        }
      });
  };

  XMLHttpRequest.prototype.send = function sendPatched(
    this: XMLHttpRequest,
    body?: Document | XMLHttpRequestBodyInit | null,
  ): void {
    const state = states.get(this);
    const bypass =
      !state || !state.isAsync || !deps.isEnabled() || state.hasAuth ||
      this.responseType === 'document' || deps.blockedKeyUrls.has(state.url);
    if (bypass) {
      origSend.call(this, body);
      return;
    }
    const kind: MediaKind = classifyMediaRequest(state.url, state.method, null, state.rangeHeader);
    if (kind === 'hls_playlist') {
      deps.onPlaylist(kind);
      attachXhrCachingListener(this, '', state.url, kind, deps.store.getEpoch(), deps);
      origSend.call(this, body);
      return;
    }
    if (!isCacheableMediaKind(kind)) {
      origSend.call(this, body);
      return;
    }
    handleAsyncSend(this, state, kind, body);
  };
}
