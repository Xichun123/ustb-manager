export interface CacheLoadOptions {
  force?: boolean;
  signal?: AbortSignal;
}

export interface SessionCache {
  get<T>(key: string): T | undefined;
  set<T>(key: string, value: T, ttlMs: number): void;
  getOrLoad<T>(
    key: string,
    ttlMs: number,
    loader: () => Promise<T>,
    options?: CacheLoadOptions
  ): Promise<T>;
  invalidate(prefix?: string): void;
  clearAll(): void;
  size(): number;
}

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

interface InflightEntry {
  token: symbol;
  promise: Promise<unknown>;
}

function createAbortError(): Error {
  if (typeof DOMException !== "undefined") {
    return new DOMException("The operation was aborted.", "AbortError");
  }
  const err = new Error("The operation was aborted.");
  err.name = "AbortError";
  return err;
}

function raceWithSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(createAbortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(createAbortError());
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      }
    );
  });
}

export function createSessionCache(now: () => number = () => Date.now()): SessionCache {
  const entries = new Map<string, CacheEntry>();
  const inflight = new Map<string, InflightEntry>();

  function get<T>(key: string): T | undefined {
    const hit = entries.get(key);
    if (!hit) return undefined;
    if (hit.expiresAt <= now()) {
      entries.delete(key);
      return undefined;
    }
    return hit.value as T;
  }

  function set<T>(key: string, value: T, ttlMs: number): void {
    if (ttlMs <= 0) {
      entries.delete(key);
      return;
    }
    entries.set(key, { value, expiresAt: now() + ttlMs });
  }

  function clearAll(): void {
    entries.clear();
    inflight.clear();
  }

  function invalidate(prefix?: string): void {
    if (!prefix) {
      clearAll();
      return;
    }
    for (const key of entries.keys()) {
      if (key.startsWith(prefix)) entries.delete(key);
    }
    for (const key of inflight.keys()) {
      if (key.startsWith(prefix)) inflight.delete(key);
    }
  }

  function getOrLoad<T>(
    key: string,
    ttlMs: number,
    loader: () => Promise<T>,
    options?: CacheLoadOptions
  ): Promise<T> {
    if (options?.signal?.aborted) {
      return Promise.reject(createAbortError());
    }

    if (!options?.force) {
      const cached = get<T>(key);
      if (cached !== undefined) {
        return Promise.resolve(cached);
      }
      const existing = inflight.get(key);
      if (existing) {
        return raceWithSignal(existing.promise as Promise<T>, options?.signal);
      }
    }

    const token = Symbol(key);
    let rawPromise: Promise<T>;
    try {
      rawPromise = Promise.resolve(loader());
    } catch (err) {
      rawPromise = Promise.reject(err);
    }
    const pending = rawPromise.then(
      (value) => {
        if (inflight.get(key)?.token === token) {
          inflight.delete(key);
          if (ttlMs > 0) {
            entries.set(key, { value, expiresAt: now() + ttlMs });
          }
        }
        return value;
      },
      (err) => {
        if (inflight.get(key)?.token === token) {
          inflight.delete(key);
        }
        throw err;
      }
    );

    inflight.set(key, { token, promise: pending });
    return raceWithSignal(pending, options?.signal);
  }

  function size(): number {
    const current = now();
    for (const [key, entry] of entries.entries()) {
      if (entry.expiresAt <= current) entries.delete(key);
    }
    return entries.size;
  }

  return { get, set, getOrLoad, invalidate, clearAll, size };
}

export const sessionCache = createSessionCache();

export function getOrLoad<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>,
  options?: CacheLoadOptions
): Promise<T> {
  return sessionCache.getOrLoad(key, ttlMs, loader, options);
}

export function invalidateCache(prefix?: string): void {
  sessionCache.invalidate(prefix);
}

export function clearSessionCache(): void {
  sessionCache.clearAll();
}
