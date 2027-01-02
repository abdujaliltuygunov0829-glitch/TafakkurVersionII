// =============================================================================
// src/lib/api/cache.ts — Lightweight In-Memory SWR Cache & Request Deduplicator
// Zero external dependencies. Keeps in-flight GET fetches deduplicated so
// React 19 StrictMode double-mounts and parallel components share one network
// call without aborting each other.
// =============================================================================

export interface CacheEntry<T> {
  readonly data: T;
  readonly updatedAt: number;
  readonly ttlMs: number;
}

export interface SwrFetchOptions {
  readonly signal?: AbortSignal;
  readonly forceRefresh?: boolean;
}

export const CACHE_TTLS = {
  ME: 30_000,
  DAILY_TOPIC: 300_000,
  TOPICS: 300_000,
  DEBATES: 20_000,
  REPORT: 600_000,
} as const;

function makeAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted.', 'AbortError');
  }
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

export function isAbortError(err: unknown): boolean {
  return (
    (typeof DOMException !== 'undefined' &&
      err instanceof DOMException &&
      err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

/**
 * Awaits a shared promise while letting an individual caller cancel its wait
 * via `signal` without aborting the underlying shared network request.
 */
export function awaitWithSignal<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(makeAbortError());

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(makeAbortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

export class ApiSwrCache {
  private readonly entries = new Map<string, CacheEntry<unknown>>();
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private generation = 0;

  peek<T>(key: string): { readonly data: T; readonly isFresh: boolean } | null {
    const entry = this.entries.get(key) as CacheEntry<T> | undefined;
    if (!entry) return null;
    const isFresh = Date.now() - entry.updatedAt < entry.ttlMs;
    return { data: entry.data, isFresh };
  }

  set<T>(key: string, data: T, ttlMs: number): void {
    this.entries.set(key, {
      data,
      updatedAt: Date.now(),
      ttlMs,
    });
  }

  /**
   * Deduplicates concurrent in-flight fetches for the same key and caches
   * resolved values. If fresh data exists (and `forceRefresh` is false),
   * returns immediately without hitting the network.
   */
  getOrFetch<T>(
    key: string,
    ttlMs: number,
    fetcher: () => Promise<T>,
    options?: SwrFetchOptions,
  ): Promise<T> {
    if (options?.signal?.aborted) {
      return Promise.reject(makeAbortError());
    }

    if (!options?.forceRefresh) {
      const cached = this.peek<T>(key);
      if (cached?.isFresh) {
        return Promise.resolve(cached.data);
      }
    }

    let shared = this.inFlight.get(key) as Promise<T> | undefined;
    if (!shared) {
      const startGen = this.generation;
      shared = fetcher()
        .then((data) => {
          // Only write to cache if cache wasn't cleared while request was in flight
          if (this.generation === startGen) {
            this.set(key, data, ttlMs);
          }
          return data;
        })
        .finally(() => {
          if (this.inFlight.get(key) === shared) {
            this.inFlight.delete(key);
          }
        });
      this.inFlight.set(key, shared);
    }

    return awaitWithSignal(shared, options?.signal);
  }

  /**
   * Invalidates cache entries whose key equals or starts with any prefix.
   */
  invalidate(prefixes: readonly string[]): void {
    for (const key of [...this.entries.keys()]) {
      if (prefixes.some((p) => key === p || key.startsWith(p))) {
        this.entries.delete(key);
      }
    }
  }

  /**
   * Clears all cached entries and bumps generation so in-flight requests from a
   * previous user session never repopulate the cache after sign-out.
   */
  clear(): void {
    this.generation += 1;
    this.entries.clear();
    this.inFlight.clear();
  }
}

export const apiSwrCache = new ApiSwrCache();
