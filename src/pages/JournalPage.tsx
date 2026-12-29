// =============================================================================
// src/pages/JournalPage.tsx — Dedicated Editorial Journal (/journal)
// Displays completed Thinking Reports, active in-progress sessions, and paused
// debates from GET /api/debates using real `topic_title` (never raw UUIDs).
// =============================================================================

import { AlertTriangle, ArrowRight, Play, RotateCcw } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { DebateStatus } from '../../shared/types/domain.js';
import { apiClient, apiSwrCache, isAbortError } from '../lib/api/client.js';
import type { DebateSummaryItem } from '../lib/api/types.js';

type FilterTab = 'all' | 'active' | 'completed' | 'paused';

const ACTIVE_STATUSES = new Set<DebateStatus>([
  'INTRO',
  'ROUND_1',
  'SWITCH',
  'ROUND_2',
  'STEELMAN',
  'EVALUATING',
]);

function formatJournalDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffDays = Math.floor((Date.now() - date.getTime()) / 86_400_000);
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays} days ago`;
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function summarizeEntry(d: DebateSummaryItem): string {
  if (d.status === 'COMPLETE' || d.status === 'REFLECTION') {
    const order =
      d.assigned_round1_position === 'POSITION_A'
        ? 'Argued FOR, then AGAINST'
        : 'Argued AGAINST, then FOR';
    return d.status === 'REFLECTION'
      ? `${order} · Thinking Report ready`
      : `${order} · Completed`;
  }
  if (d.status === 'ABANDONED') {
    return 'Paused session — resume whenever you are ready.';
  }
  if (d.status === 'EVALUATING') {
    return 'Evaluation in progress — open to finish your Thinking Report.';
  }
  return `In progress · ${d.status.replace('_', ' ')}`;
}

export const JournalPage: React.FC = () => {
  const navigate = useNavigate();
  const cached = apiSwrCache.peek<{ debates: readonly DebateSummaryItem[] }>(
    'debates:50:0',
  );

  const [debates, setDebates] = useState<readonly DebateSummaryItem[]>(
    () => cached?.data.debates ?? [],
  );
  const [filter, setFilter] = useState<FilterTab>('all');
  const [loading, setLoading] = useState<boolean>(() => !cached?.data);
  const [resumingId, setResumingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadRunRef = useRef(0);

  const loadJournal = useCallback(
    async (options?: { signal?: AbortSignal; forceRefresh?: boolean }) => {
      const runId = ++loadRunRef.current;
      const hasCached = Boolean(
        apiSwrCache.peek<{ debates: readonly DebateSummaryItem[] }>('debates:50:0')
          ?.data,
      );
      if (!hasCached || options?.forceRefresh) {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await apiClient.listDebates(50, 0, {
          signal: options?.signal,
          forceRefresh: options?.forceRefresh,
        });
        if (options?.signal?.aborted || loadRunRef.current !== runId) return;
        setDebates(res.debates);
      } catch (err) {
        if (
          isAbortError(err) ||
          options?.signal?.aborted ||
          loadRunRef.current !== runId
        ) {
          return;
        }
        setError(
          err instanceof Error ? err.message : 'Could not load your Journal.',
        );
      } finally {
        if (!options?.signal?.aborted && loadRunRef.current === runId) {
          setLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadJournal({ signal: controller.signal });
    return () => controller.abort();
  }, [loadJournal]);

  const handleOpen = async (d: DebateSummaryItem) => {
    if (d.status === 'COMPLETE' || d.status === 'REFLECTION') {
      navigate(`/debates/${d.id}/report`);
      return;
    }
    if (d.status === 'ABANDONED') {
      setResumingId(d.id);
      setError(null);
      try {
        await apiClient.resumeDebate(d.id);
        navigate(`/debates/${d.id}`);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Unable to resume this session.',
        );
      } finally {
        setResumingId(null);
      }
      return;
    }
    navigate(`/debates/${d.id}`);
  };

  const filtered = debates.filter((d) => {
    if (filter === 'active') return ACTIVE_STATUSES.has(d.status);
    if (filter === 'completed') {
      return d.status === 'COMPLETE' || d.status === 'REFLECTION';
    }
    if (filter === 'paused') return d.status === 'ABANDONED';
    return true;
  });

  const counts = {
    all: debates.length,
    active: debates.filter((d) => ACTIVE_STATUSES.has(d.status)).length,
    completed: debates.filter(
      (d) => d.status === 'COMPLETE' || d.status === 'REFLECTION',
    ).length,
    paused: debates.filter((d) => d.status === 'ABANDONED').length,
  };

  return (
    <div className="mx-auto max-w-[1080px] px-6 py-7 sm:px-10 lg:py-12">
      <header className="pb-8 lg:pb-12">
        <h1 className="font-display text-4xl font-normal tracking-[-0.02em] text-[#f3eee6] sm:text-5xl">
          Journal
        </h1>
      </header>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.35fr)] lg:gap-20">
        {/* Sticky Editorial Intro & Filter Column */}
        <aside className="lg:sticky lg:top-12 lg:self-start">
          <p className="text-[15px] leading-relaxed text-[#cdc5e8]">
            Come back to any question later and see how your reasoning shifted
            across both sides.
          </p>

          <div
            role="tablist"
            aria-label="Filter journal entries"
            className="mt-6 flex flex-wrap gap-2"
          >
            {(
              [
                ['all', `All (${counts.all})`],
                ['active', `In progress (${counts.active})`],
                ['completed', `Completed (${counts.completed})`],
                ['paused', `Paused (${counts.paused})`],
              ] as const
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={filter === tabId}
                onClick={() => setFilter(tabId)}
                className={`rounded-full border px-3.5 py-1.5 text-xs transition cursor-pointer ${
                  filter === tabId
                    ? 'border-[#f3eee6] bg-[#f3eee6] font-medium text-[#1d0857]'
                    : 'border-[#f3eee6]/20 text-[#cdc5e8] hover:border-[#f3eee6]/45 hover:text-[#f3eee6]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </aside>

        {/* Entries List */}
        <section>
          {error && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded border border-[#fb7185]/45 bg-[#ef233c]/16 px-4 py-3 text-xs text-rose-100">
              <span className="inline-flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#fb7185]" />
                {error}
              </span>
              <button
                type="button"
                onClick={() => void loadJournal({ forceRefresh: true })}
                className="inline-flex items-center gap-1 underline underline-offset-4 hover:text-white cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Retry
              </button>
            </div>
          )}

          {loading && debates.length === 0 ? (
            <div className="animate-pulse space-y-6" aria-label="Loading Journal">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="border-t border-[#f3eee6]/14 pt-5 space-y-2.5"
                >
                  <div className="h-3.5 w-24 rounded bg-[#f3eee6]/12" />
                  <div className="h-7 w-4/5 rounded bg-[#f3eee6]/16" />
                  <div className="h-4 w-1/2 rounded bg-[#f3eee6]/10" />
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="border-t border-[#f3eee6]/16 pt-8">
              <p className="font-display text-2xl text-[#f3eee6]">
                {debates.length === 0
                  ? 'No sessions in your Journal yet.'
                  : 'No sessions match this filter.'}
              </p>
              <p className="mt-2 text-sm text-[#9e93c4]">
                {debates.length === 0
                  ? 'Start today’s question to record your first two-sided debate.'
                  : 'Try switching back to All to see your full history.'}
              </p>
              {debates.length === 0 && (
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="btn-ivory mt-6 h-11 px-6 text-sm"
                >
                  Go to Today’s question
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-[#f3eee6]/16 border-t border-[#f3eee6]/16">
              {filtered.map((d) => {
                const isFinished =
                  d.status === 'COMPLETE' || d.status === 'REFLECTION';
                const isResuming = resumingId === d.id;
                return (
                  <li key={d.id} className="py-5">
                    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                      <div className="min-w-0 flex-1">
                        <div className="text-xs text-[#9e93c4]">
                          {formatJournalDate(d.completed_at ?? d.created_at)}
                        </div>
                        <h2 className="font-display mt-1 text-[26px] leading-[1.18] font-normal text-[#f3eee6]">
                          {d.topic_title ?? 'Curated proposition'}
                        </h2>
                        <p className="mt-1.5 text-sm text-[#cdc5e8]">
                          {summarizeEntry(d)}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={isResuming}
                        onClick={() => void handleOpen(d)}
                        className="btn-editorial-outline shrink-0 self-start sm:self-center"
                      >
                        {isFinished ? (
                          <>
                            <span>Open Report</span>
                            <ArrowRight className="h-4 w-4" />
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5" />
                            <span>{isResuming ? 'Resuming…' : 'Continue'}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
