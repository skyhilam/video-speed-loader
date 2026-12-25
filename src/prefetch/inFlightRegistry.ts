export interface InFlightEntry<T> {
  promise: Promise<T>;
  controller?: AbortController;
  waiters: number;
}

export interface InFlightRegistry<T> {
  get: (key: string) => Promise<T> | null;
  has: (key: string) => boolean;
  attachWaiter: (key: string) => (() => void);
  track: (key: string, promise: Promise<T>, controller?: AbortController) => Promise<T>;
  abortUnawaited: (keepKeys: ReadonlySet<string>) => number;
  clear: () => void;
  size: () => number;
}

export function createInFlightRegistry<T>(): InFlightRegistry<T> {
  const entries = new Map<string, InFlightEntry<T>>();

  const get = (key: string): Promise<T> | null => {
    return entries.get(key)?.promise ?? null;
  };

  const has = (key: string): boolean => entries.has(key);

  const attachWaiter = (key: string): (() => void) => {
    const entry = entries.get(key);
    if (!entry) {
      return () => undefined;
    }
    entry.waiters += 1;
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      entry.waiters = Math.max(0, entry.waiters - 1);
    };
  };

  const track = (
    key: string,
    promise: Promise<T>,
    controller?: AbortController,
  ): Promise<T> => {
    const existing = entries.get(key);
    if (existing) {
      return existing.promise;
    }
    const entry: InFlightEntry<T> = { promise, controller, waiters: 0 };
    entries.set(key, entry);
    void promise.finally(() => {
      if (entries.get(key) === entry) {
        entries.delete(key);
      }
    });
    return promise;
  };

  const abortUnawaited = (keepKeys: ReadonlySet<string>): number => {
    let abortedCount = 0;
    for (const [key, entry] of entries.entries()) {
      if (keepKeys.has(key) || entry.waiters > 0) {
        continue;
      }
      if (entry.controller) {
        entry.controller.abort();
        entries.delete(key);
        abortedCount += 1;
      }
    }
    return abortedCount;
  };

  const clear = (): void => {
    for (const entry of entries.values()) {
      if (entry.waiters === 0 && entry.controller) {
        entry.controller.abort();
      }
    }
    entries.clear();
  };

  return {
    get,
    has,
    attachWaiter,
    track,
    abortUnawaited,
    clear,
    size: () => entries.size,
  };
}
