// =============================================================================
// src/lib/api/client.ts — Typed HTTP Client for Cloudflare Workers + Hono API
// Attaches Supabase JWT automatically. Never calls LLMs or Supabase tables directly.
// Dev mock adapter is strictly gated behind `import.meta.env.DEV && VITE_USE_MOCK_API === 'true'`.
// =============================================================================

import { getAccessToken, IS_DEV_MOCK_MODE } from '../auth.js';
import { createDevMockApiClient } from './mockAdapter.js';
import {
  ApiClientError,
  type ClientDebateView,
  type DebateSummaryItem,
  type EvaluateDebateResponse,
  type FinishRoundResponse,
  type MeResponse,
  type PublicTopicResponse,
  type SubmitTurnResponse,
  type TafakkurApiClient,
} from './types.js';
import type {
  DebateStatus,
  ThinkingReportDTO,
  TurnViewDTO,
} from '../../../shared/types/domain.js';

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '')
  .trim()
  .replace(/\/+$/, '');

async function requestJson<T>(
  path: string,
  init?: RequestInit & { skipAuth?: boolean },
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init?.headers as Record<string, string> | undefined),
  };

  if (!init?.skipAuth) {
    const token = await getAccessToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });

  const payload = (await res.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string };
    savedUserTurn?: TurnViewDTO;
  };

  if (!res.ok) {
    throw new ApiClientError(
      res.status,
      payload.error?.code ?? `HTTP_${res.status}`,
      payload.error?.message ?? 'Request failed.',
      payload.savedUserTurn,
    );
  }

  return payload as T;
}

function createLiveApiClient(): TafakkurApiClient {
  return {
    getHealth: () => requestJson('/api/health', { skipAuth: true }),
    getMe: () => requestJson<MeResponse>('/api/me'),
    updatePreferences: (patch) =>
      requestJson('/api/me/preferences', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    exportMyData: () => requestJson('/api/me/export'),
    deleteAccount: () => requestJson('/api/me', { method: 'DELETE' }),

    getDailyTopic: () =>
      requestJson<{ topic: PublicTopicResponse }>('/api/topics/daily'),
    createDebate: (topicId) =>
      requestJson<{ debate: ClientDebateView }>('/api/debates', {
        method: 'POST',
        body: JSON.stringify({ topic_id: topicId }),
      }),
    listDebates: (limit = 20, offset = 0) =>
      requestJson<{ debates: readonly DebateSummaryItem[] }>(
        `/api/debates?limit=${limit}&offset=${offset}`,
      ),
    getDebate: (debateId) =>
      requestJson<{ debate: ClientDebateView }>(
        `/api/debates/${encodeURIComponent(debateId)}`,
      ),
    deleteDebate: (debateId) =>
      requestJson(`/api/debates/${encodeURIComponent(debateId)}`, {
        method: 'DELETE',
      }),
    startDebate: (debateId) =>
      requestJson<{ status: DebateStatus }>(
        `/api/debates/${encodeURIComponent(debateId)}/start`,
        { method: 'POST' },
      ),
    submitTurn: (debateId, content) =>
      requestJson<SubmitTurnResponse>(
        `/api/debates/${encodeURIComponent(debateId)}/turns`,
        { method: 'POST', body: JSON.stringify({ content }) },
      ),
    finishRound: (debateId, forceEarly) =>
      requestJson<FinishRoundResponse>(
        `/api/debates/${encodeURIComponent(debateId)}/finish-round`,
        { method: 'POST', body: JSON.stringify({ forceEarly }) },
      ),
    abandonDebate: (debateId) =>
      requestJson(
        `/api/debates/${encodeURIComponent(debateId)}/abandon`,
        { method: 'POST' },
      ),
    resumeDebate: (debateId) =>
      requestJson(
        `/api/debates/${encodeURIComponent(debateId)}/resume`,
        { method: 'POST' },
      ),
    evaluateDebate: (debateId) =>
      requestJson<EvaluateDebateResponse>(
        `/api/debates/${encodeURIComponent(debateId)}/evaluate`,
        { method: 'POST' },
      ),
    getReport: (debateId) =>
      requestJson<{ report: ThinkingReportDTO }>(
        `/api/debates/${encodeURIComponent(debateId)}/report`,
      ),
    completeDebate: (debateId) =>
      requestJson(
        `/api/debates/${encodeURIComponent(debateId)}/complete`,
        { method: 'POST' },
      ),
  };
}

export const apiClient: TafakkurApiClient = IS_DEV_MOCK_MODE
  ? createDevMockApiClient()
  : createLiveApiClient();
