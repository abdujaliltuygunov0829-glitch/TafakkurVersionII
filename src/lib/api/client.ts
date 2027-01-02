// =============================================================================
// src/lib/api/client.ts — Typed HTTP Client for Cloudflare Workers + Hono API
// Features:
//   - Automatic Supabase JWT hydration & single-flight 401 session refresh
//   - Automatic single retry with jittered backoff for transient idempotent GETs
//   - Silent AbortError support + structured HTTP/code error context
//   - Lightweight in-memory SWR cache & concurrent GET deduplication
// Never calls LLMs or Supabase tables directly.
// =============================================================================

import {
  getAccessToken,
  IS_DEV_MOCK_MODE,
  refreshAccessToken,
} from '../auth.js';
import {
  ApiSwrCache,
  apiSwrCache,
  CACHE_TTLS,
  isAbortError,
} from './cache.js';
import { createDevMockApiClient } from './mockAdapter.js';
import {
  ApiClientError,
  type ClientDebateView,
  type DebateSummaryItem,
  type EvaluateDebateResponse,
  type EvaluationJobSnapshot,
  type FinishRoundResponse,
  type MeResponse,
  type PublicTopicResponse,
  type SubmitTurnResponse,
  type TafakkurApiClient,
} from './types.js';
import type {
  DebateStatus,
  Locale,
  ThinkingReportDTO,
  TurnViewDTO,
} from '../../../shared/types/domain.js';
import { readStoredLocale } from '../../i18n/I18nProvider.js';

export { apiSwrCache, isAbortError };

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '')
  .trim()
  .replace(/\/+$/, '');

const TRANSIENT_GET_STATUSES = new Set([502, 503, 504]);

let authExpiredHandler: (() => void) | null = null;

export function setAuthExpiredHandler(handler: (() => void) | null): void {
  authExpiredHandler = handler;
}

export function clearApiCache(): void {
  apiSwrCache.clear();
}

export function parseRetryAfterMs(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  if (!trimmed) return undefined;
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const secs = Number(trimmed);
    return Number.isFinite(secs) && secs >= 0 ? Math.round(secs * 1000) : undefined;
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isNaN(dateMs)) return undefined;
  return Math.max(0, dateMs - Date.now());
}

function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(
        typeof DOMException !== 'undefined'
          ? new DOMException('The operation was aborted.', 'AbortError')
          : Object.assign(new Error('Aborted'), { name: 'AbortError' }),
      );
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(
        typeof DOMException !== 'undefined'
          ? new DOMException('The operation was aborted.', 'AbortError')
          : Object.assign(new Error('Aborted'), { name: 'AbortError' }),
      );
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface LiveClientDeps {
  readonly apiBase?: string;
  readonly fetchImpl?: typeof fetch;
  readonly getToken?: () => Promise<string | null>;
  readonly refreshToken?: () => Promise<string | null>;
  readonly onAuthExpired?: () => void;
  readonly cache?: ApiSwrCache;
  readonly retryDelayMs?: number;
}

export function createLiveApiClient(deps?: LiveClientDeps): TafakkurApiClient {
  const apiBase = deps?.apiBase ?? API_BASE;
  const fetchFn: typeof fetch = (input, init) =>
    (deps?.fetchImpl ?? globalThis.fetch)(input, init);
  const getTokenFn = deps?.getToken ?? getAccessToken;
  const rawRefreshFn = deps?.refreshToken ?? refreshAccessToken;
  const cache = deps?.cache ?? apiSwrCache;
  const notifyAuthExpired = () => {
    (deps?.onAuthExpired ?? authExpiredHandler)?.();
  };

  // Client-level single-flight refresh guard (protects custom/injected refreshToken too)
  let sharedRefresh: Promise<string | null> | null = null;
  function refreshSingleFlight(): Promise<string | null> {
    if (!sharedRefresh) {
      sharedRefresh = rawRefreshFn()
        .catch(() => null)
        .finally(() => {
          sharedRefresh = null;
        });
    }
    return sharedRefresh;
  }

  async function performFetch(
    path: string,
    init: (RequestInit & { skipAuth?: boolean }) | undefined,
    token: string | null,
  ): Promise<Response> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(init?.headers as Record<string, string> | undefined),
    };

    if (!init?.skipAuth && token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    return fetchFn(`${apiBase}${path}`, {
      ...init,
      headers,
    });
  }

  async function requestJson<T>(
    path: string,
    init?: RequestInit & { skipAuth?: boolean },
  ): Promise<T> {
    const method = (init?.method ?? 'GET').toUpperCase();
    const isIdempotentGet = method === 'GET';
    const signal = init?.signal ?? undefined;

    const executeOnce = async (): Promise<Response> => {
      const initialToken = init?.skipAuth ? null : await getTokenFn();
      let res = await performFetch(path, init, initialToken);

      if (res.status === 401 && !init?.skipAuth) {
        const refreshedToken = await refreshSingleFlight();
        if (refreshedToken) {
          res = await performFetch(path, init, refreshedToken);
        }
        if (res.status === 401) {
          cache.clear();
          notifyAuthExpired();
        }
      }
      return res;
    };

    let res: Response;
    let attempt = 0;
    while (true) {
      try {
        res = await executeOnce();
        if (
          isIdempotentGet &&
          attempt === 0 &&
          TRANSIENT_GET_STATUSES.has(res.status) &&
          !signal?.aborted
        ) {
          attempt += 1;
          const jitter =
            deps?.retryDelayMs ?? Math.round(300 + Math.random() * 150);
          await abortableDelay(jitter, signal);
          continue;
        }
        break;
      } catch (err) {
        if (isAbortError(err) || signal?.aborted) {
          throw err;
        }
        if (isIdempotentGet && attempt === 0) {
          attempt += 1;
          const jitter =
            deps?.retryDelayMs ?? Math.round(300 + Math.random() * 150);
          await abortableDelay(jitter, signal);
          continue;
        }
        const rawMsg = err instanceof Error ? err.message.trim() : '';
        const isGenericFetchFailure =
          !rawMsg ||
          /failed to fetch|load failed|networkerror|fetch failed/i.test(rawMsg);
        throw new ApiClientError(
          0,
          'NETWORK_ERROR',
          isGenericFetchFailure
            ? 'Connection interrupted while reaching the arena service. Please check your connection and try again.'
            : `Network error (${rawMsg}). Check your connection and try again.`,
        );
      }
    }

    const retryAfterMs = parseRetryAfterMs(res.headers.get('Retry-After'));

    const payload = (await res.json().catch(() => ({}))) as {
      error?: { code?: string; message?: string };
      savedUserTurn?: TurnViewDTO;
      retry_after_ms?: number | null;
    };

    if (!res.ok) {
      const code = payload.error?.code ?? `HTTP_${res.status}`;
      const fallbackMessage =
        res.status >= 500
          ? `Arena service temporarily unavailable (HTTP ${res.status} · ${code}). Please retry.`
          : `Request failed (HTTP ${res.status} · ${code}).`;
      throw new ApiClientError(
        res.status,
        code,
        payload.error?.message ?? fallbackMessage,
        payload.savedUserTurn,
        retryAfterMs,
      );
    }

    if (
      res.status === 202 &&
      retryAfterMs !== undefined &&
      payload &&
      typeof payload === 'object' &&
      payload.retry_after_ms == null
    ) {
      return { ...payload, retry_after_ms: retryAfterMs } as T;
    }

    return payload as T;
  }

  return {
    getHealth: (options) =>
      requestJson('/api/health', { skipAuth: true, signal: options?.signal }),

    getMe: (options) =>
      cache.getOrFetch(
        'me',
        CACHE_TTLS.ME,
        () => requestJson<MeResponse>('/api/me'),
        options,
      ),

    updatePreferences: async (patch) => {
      const res = await requestJson<{ profile: MeResponse['profile'] }>(
        '/api/me/preferences',
        {
          method: 'PATCH',
          body: JSON.stringify(patch),
        },
      );
      cache.invalidate(['me']);
      return res;
    },

    exportMyData: () => requestJson('/api/me/export'),

    deleteAccount: async () => {
      const res = await requestJson<{ deleted: boolean }>('/api/me', {
        method: 'DELETE',
      });
      cache.clear();
      return res;
    },

    listTopics: (options) => {
      const locale: Locale = options?.locale ?? readStoredLocale();
      const qs = locale !== 'en' ? `?locale=${encodeURIComponent(locale)}` : '';
      return cache.getOrFetch(
        `topics_catalog:${locale}`,
        CACHE_TTLS.TOPICS,
        () =>
          requestJson<{
            topics: readonly PublicTopicResponse[];
            daily_topic_id: string | null;
            locale?: Locale;
          }>(`/api/topics${qs}`),
        options,
      );
    },

    getDailyTopic: (options) => {
      const locale: Locale = options?.locale ?? readStoredLocale();
      const qs = locale !== 'en' ? `?locale=${encodeURIComponent(locale)}` : '';
      return cache.getOrFetch(
        `daily_topic:${locale}`,
        CACHE_TTLS.DAILY_TOPIC,
        () =>
          requestJson<{ topic: PublicTopicResponse; locale?: Locale }>(
            `/api/topics/daily${qs}`,
          ),
        options,
      );
    },

    createDebate: async (topicId, locale) => {
      const effectiveLocale: Locale = locale ?? readStoredLocale();
      const res = await requestJson<{ debate: ClientDebateView }>(
        '/api/debates',
        {
          method: 'POST',
          body: JSON.stringify({
            topic_id: topicId,
            locale: effectiveLocale,
          }),
        },
      );
      cache.invalidate(['debates:']);
      return res;
    },

    listDebates: (limit = 20, offset = 0, options) => {
      const locale: Locale = options?.locale ?? readStoredLocale();
      const localeParam =
        locale !== 'en' ? `&locale=${encodeURIComponent(locale)}` : '';
      return cache.getOrFetch(
        `debates:${limit}:${offset}:${locale}`,
        CACHE_TTLS.DEBATES,
        () =>
          requestJson<{ debates: readonly DebateSummaryItem[] }>(
            `/api/debates?limit=${limit}&offset=${offset}${localeParam}`,
          ),
        options,
      );
    },

    getDebate: (debateId, options) => {
      const qs = options?.locale
        ? `?locale=${encodeURIComponent(options.locale)}`
        : '';
      return requestJson<{ debate: ClientDebateView }>(
        `/api/debates/${encodeURIComponent(debateId)}${qs}`,
        { signal: options?.signal },
      );
    },

    deleteDebate: async (debateId) => {
      const res = await requestJson<{ deleted: boolean }>(
        `/api/debates/${encodeURIComponent(debateId)}`,
        { method: 'DELETE' },
      );
      cache.invalidate(['debates:', `report:${debateId}`]);
      return res;
    },

    startDebate: async (debateId) => {
      const res = await requestJson<{ status: DebateStatus }>(
        `/api/debates/${encodeURIComponent(debateId)}/start`,
        { method: 'POST' },
      );
      cache.invalidate(['debates:']);
      return res;
    },

    submitTurn: async (debateId, content) => {
      const res = await requestJson<SubmitTurnResponse>(
        `/api/debates/${encodeURIComponent(debateId)}/turns`,
        { method: 'POST', body: JSON.stringify({ content }) },
      );
      cache.invalidate(['debates:']);
      return res;
    },

    finishRound: async (debateId, forceEarly) => {
      const res = await requestJson<FinishRoundResponse>(
        `/api/debates/${encodeURIComponent(debateId)}/finish-round`,
        { method: 'POST', body: JSON.stringify({ forceEarly }) },
      );
      cache.invalidate(['debates:']);
      return res;
    },

    abandonDebate: async (debateId) => {
      const res = await requestJson<{
        status: DebateStatus;
        abandoned_from_status: DebateStatus;
      }>(`/api/debates/${encodeURIComponent(debateId)}/abandon`, {
        method: 'POST',
      });
      cache.invalidate(['debates:']);
      return res;
    },

    resumeDebate: async (debateId) => {
      const res = await requestJson<{ status: DebateStatus }>(
        `/api/debates/${encodeURIComponent(debateId)}/resume`,
        { method: 'POST' },
      );
      cache.invalidate(['debates:']);
      return res;
    },

    evaluateDebate: async (debateId, options) => {
      const res = await requestJson<EvaluateDebateResponse>(
        `/api/debates/${encodeURIComponent(debateId)}/evaluate`,
        { method: 'POST', signal: options?.signal },
      );
      if (res.status === 'completed') {
        cache.invalidate(['me', 'debates:']);
        const report = ('report' in res ? res.report : null) ?? res.evaluation;
        if (report) {
          cache.set(`report:${debateId}`, { report }, CACHE_TTLS.REPORT);
        }
      }
      return res;
    },

    getEvaluationStatus: (debateId, options) =>
      requestJson<EvaluationJobSnapshot>(
        `/api/debates/${encodeURIComponent(debateId)}/evaluate/status`,
        { signal: options?.signal },
      ),

    advanceEvaluation: async (debateId, options) => {
      const res = await requestJson<EvaluateDebateResponse>(
        `/api/debates/${encodeURIComponent(debateId)}/evaluate/advance`,
        { method: 'POST', signal: options?.signal },
      );
      if (res.status === 'completed') {
        cache.invalidate(['me', 'debates:']);
        const report = ('report' in res ? res.report : null) ?? res.evaluation;
        if (report) {
          cache.set(`report:${debateId}`, { report }, CACHE_TTLS.REPORT);
        }
      }
      return res;
    },

    getReport: (debateId, options) =>
      cache.getOrFetch(
        `report:${debateId}`,
        CACHE_TTLS.REPORT,
        () =>
          requestJson<{ report: ThinkingReportDTO }>(
            `/api/debates/${encodeURIComponent(debateId)}/report`,
          ),
        options,
      ),

    completeDebate: async (debateId) => {
      const res = await requestJson<{
        status: DebateStatus;
        completed_at: string;
      }>(`/api/debates/${encodeURIComponent(debateId)}/complete`, {
        method: 'POST',
      });
      cache.invalidate(['me', 'debates:']);
      return res;
    },
  };
}

export const apiClient: TafakkurApiClient = IS_DEV_MOCK_MODE
  ? createDevMockApiClient()
  : createLiveApiClient();

/**
 * Warms `/api/topics/daily` and `/api/me` in the background (e.g., while
 * `<HollowPurpleIntro />` plays after auth settles) using the deduped SWR cache.
 */
export function prefetchHomeData(locale?: Locale): void {
  const effectiveLocale: Locale = locale ?? readStoredLocale();
  void Promise.allSettled([
    apiClient.getMe(),
    apiClient.listTopics({ locale: effectiveLocale }),
    apiClient.listDebates(20, 0, { locale: effectiveLocale }),
  ]);
}
