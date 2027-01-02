// =============================================================================
// Project TAFAKKUR — Safe Worker Isolate-Level Static TTL Cache
// STRICT RULE: Stores ONLY public, static, non-user catalog data
// (active topics list, daily public topic DTO, achievements catalog).
// NEVER stores user profiles, debates, turns, tokens, secrets, or PII.
// =============================================================================

export interface TimedCacheEntry<T> {
  readonly value: T;
  readonly expiresAt: number;
}

export class IsolateTtlCache<T> {
  private readonly store = new Map<string, TimedCacheEntry<T>>();

  get(key: string, now = Date.now()): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (now >= entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number, now = Date.now()): void {
    this.store.set(key, {
      value,
      expiresAt: now + ttlMs,
    });
  }

  clear(): void {
    this.store.clear();
  }
}

export const ISOLATE_CACHE_TTLS = {
  DAILY_TOPIC_MS: 5 * 60 * 1000, // 5 minutes
  ACTIVE_TOPICS_MS: 5 * 60 * 1000, // 5 minutes
  ACHIEVEMENT_CATALOG_MS: 10 * 60 * 1000, // 10 minutes
} as const;

export function getUtcDateKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

// Shared per-isolate caches for static seeded catalog data only
export const dailyTopicIsolateCache = new IsolateTtlCache<unknown>();
export const activeTopicsIsolateCache = new IsolateTtlCache<unknown>();
export const topicTranslationsIsolateCache = new IsolateTtlCache<unknown>();
export const achievementCatalogIsolateCache = new IsolateTtlCache<unknown>();

export function clearWorkerIsolateCaches(): void {
  dailyTopicIsolateCache.clear();
  activeTopicsIsolateCache.clear();
  topicTranslationsIsolateCache.clear();
  achievementCatalogIsolateCache.clear();
}
