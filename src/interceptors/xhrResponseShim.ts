import type { CachedSegmentRecord, SegmentPutInput } from '../shared/types.ts';

function convertBody(
  data: ArrayBuffer,
  responseType: XMLHttpRequestResponseType,
  contentType: string,
  cloneBuffer: boolean,
): { response: unknown; responseText: string } {
  const buf = cloneBuffer ? data.slice(0) : data;
  if (responseType === 'arraybuffer') {
    return { response: buf, responseText: '' };
  }
  if (responseType === 'blob') {
    return {
      response: new Blob([buf], { type: contentType || 'application/octet-stream' }),
      responseText: '',
    };
  }
  const text = new TextDecoder().decode(buf);
  if (responseType === 'json') {
    try {
      return { response: JSON.parse(text) as unknown, responseText: '' };
    } catch {
      return { response: null, responseText: '' };
    }
  }
  return { response: text, responseText: text };
}

function defineReadonlyProperty(target: XMLHttpRequest, key: string, value: unknown): void {
  Object.defineProperty(target, key, { configurable: true, enumerable: true, get: () => value });
}

function buildHeaderMap(record: CachedSegmentRecord | SegmentPutInput): Map<string, string> {
  const headers = new Map<string, string>();
  headers.set('content-type', record.contentType || 'application/octet-stream');
  headers.set('content-length', String(record.data.byteLength));
  if (record.contentRange) {
    headers.set('content-range', record.contentRange);
  }
  headers.set('x-vsl-cache', 'hit');
  return headers;
}

export function dispatchSyntheticAbort(xhr: XMLHttpRequest): void {
  defineReadonlyProperty(xhr, 'readyState', 4);
  xhr.dispatchEvent(new Event('readystatechange'));
  xhr.dispatchEvent(new ProgressEvent('abort'));
  xhr.dispatchEvent(new ProgressEvent('loadend'));
  defineReadonlyProperty(xhr, 'readyState', 0);
}

export function deliverCachedXhrResponse(
  xhr: XMLHttpRequest,
  record: CachedSegmentRecord | SegmentPutInput,
  finalUrl: string,
  cloneBuffer: boolean,
  isAborted: () => boolean,
): void {
  const headers = buildHeaderMap(record);
  const rawHeaders = Array.from(headers.entries()).map(([k, v]) => `${k}: ${v}`).join('\r\n');
  const status = record.status === 206 ? 206 : 200;
  const totalBytes = record.data.byteLength;
  const isText = xhr.responseType === '' || xhr.responseType === 'text';

  queueMicrotask(() => {
    if (isAborted()) {
      return;
    }
    xhr.dispatchEvent(new ProgressEvent('loadstart'));
    if (isAborted()) {
      return;
    }
    defineReadonlyProperty(xhr, 'status', status);
    defineReadonlyProperty(xhr, 'statusText', status === 206 ? 'Partial Content' : 'OK');
    defineReadonlyProperty(xhr, 'responseURL', finalUrl);
    defineReadonlyProperty(
      xhr,
      'getResponseHeader',
      (name: string) => headers.get(name.toLowerCase()) ?? null,
    );
    defineReadonlyProperty(xhr, 'getAllResponseHeaders', () => rawHeaders);
    defineReadonlyProperty(xhr, 'readyState', 2);
    xhr.dispatchEvent(new Event('readystatechange'));
    if (isAborted()) {
      return;
    }
    const body = convertBody(record.data, xhr.responseType, record.contentType, cloneBuffer);
    if (isText) {
      defineReadonlyProperty(xhr, 'response', body.response);
      defineReadonlyProperty(xhr, 'responseText', body.responseText);
    }
    defineReadonlyProperty(xhr, 'readyState', 3);
    xhr.dispatchEvent(new Event('readystatechange'));
    if (isAborted()) {
      return;
    }
    xhr.dispatchEvent(
      new ProgressEvent('progress', {
        lengthComputable: true,
        loaded: totalBytes,
        total: totalBytes,
      }),
    );
    if (isAborted()) {
      return;
    }
    if (!isText) {
      defineReadonlyProperty(xhr, 'response', body.response);
    }
    defineReadonlyProperty(xhr, 'readyState', 4);
    xhr.dispatchEvent(new Event('readystatechange'));
    if (isAborted()) {
      return;
    }
    xhr.dispatchEvent(
      new ProgressEvent('load', { lengthComputable: true, loaded: totalBytes, total: totalBytes }),
    );
    if (!isAborted()) {
      xhr.dispatchEvent(
        new ProgressEvent('loadend', {
          lengthComputable: true,
          loaded: totalBytes,
          total: totalBytes,
        }),
      );
    }
  });
}
