// =============================================================================
// src/pages/DebatePage.tsx — Dedicated Debate Hub & Full Topic Library
// Locale-aware topic catalog (GET /api/topics?locale=...), sliding `layoutId`
// category & difficulty filter chips, and card-to-page spatial morphs into
// /debates/:id (and Back morphs cleanly back to the originating topic card!).
// =============================================================================

import { AlertTriangle, ArrowRight, RotateCcw, Search, X } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  DebateStatus,
  TopicCategory,
  TopicDifficulty,
} from '../../shared/types/domain.js';
import { useSpatialNav } from '../components/SpatialMotion.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { apiClient, apiSwrCache, isAbortError } from '../lib/api/client.js';
import type {
  DebateSummaryItem,
  PublicTopicResponse,
} from '../lib/api/types.js';
import { PILL_TRANSITION, SPATIAL_DURATIONS } from '../lib/spatialNav.js';

const ACTIVE_STATUSES = new Set<DebateStatus>([
  'INTRO',
  'ROUND_1',
  'SWITCH',
  'ROUND_2',
  'STEELMAN',
  'EVALUATING',
]);

const DIFFICULTY_ORDER: Record<string, number> = {
  easy: 1,
  medium: 2,
  hard: 3,
};

function isSameLocalDay(
  iso: string | null | undefined,
  todayStr: string,
): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  return !Number.isNaN(d.getTime()) && d.toDateString() === todayStr;
}

export const DebatePage: React.FC = () => {
  const { locale, t } = useI18n();
  const { navigateFromCard } = useSpatialNav();
  const prefersReduced = useReducedMotion();

  const cachedCatalog = apiSwrCache.peek<{
    topics: readonly PublicTopicResponse[];
    daily_topic_id: string | null;
  }>(`topics_catalog:${locale}`);
  const cachedDaily = apiSwrCache.peek<{ topic: PublicTopicResponse }>(
    `daily_topic:${locale}`,
  );
  const cachedDebates = apiSwrCache.peek<{
    debates: readonly DebateSummaryItem[];
  }>(`debates:50:0:${locale}`);

  const [topics, setTopics] = useState<readonly PublicTopicResponse[]>(
    () => cachedCatalog?.data.topics ?? [],
  );
  const [dailyTopicId, setDailyTopicId] = useState<string | null>(
    () =>
      cachedCatalog?.data.daily_topic_id ?? cachedDaily?.data.topic.id ?? null,
  );
  const [dailyTopicFallback, setDailyTopicFallback] =
    useState<PublicTopicResponse | null>(() => cachedDaily?.data.topic ?? null);
  const [debates, setDebates] = useState<readonly DebateSummaryItem[]>(
    () => cachedDebates?.data.debates ?? [],
  );
  const [loading, setLoading] = useState<boolean>(
    () =>
      !(cachedCatalog?.data.topics && cachedCatalog.data.topics.length > 0),
  );
  const [error, setError] = useState<string | null>(null);
  const [startingTopicId, setStartingTopicId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>('all');
  const loadRunRef = useRef(0);

  const loadDebateHub = useCallback(
    async (options?: { signal?: AbortSignal; forceRefresh?: boolean }) => {
      const runId = ++loadRunRef.current;
      const hasCached = Boolean(
        apiSwrCache.peek<{ topics: readonly PublicTopicResponse[] }>(
          `topics_catalog:${locale}`,
        )?.data.topics.length,
      );
      if (!hasCached || options?.forceRefresh) {
        setLoading(true);
      }
      setError(null);

      try {
        const [catalogRes, debatesRes, dailyRes] = await Promise.all([
          apiClient.listTopics({
            signal: options?.signal,
            forceRefresh: options?.forceRefresh,
            locale,
          }),
          apiClient
            .listDebates(50, 0, {
              signal: options?.signal,
              forceRefresh: options?.forceRefresh,
              locale,
            })
            .catch(() => ({ debates: [] as readonly DebateSummaryItem[] })),
          apiClient
            .getDailyTopic({
              signal: options?.signal,
              forceRefresh: options?.forceRefresh,
              locale,
            })
            .catch(() => null),
        ]);
        if (options?.signal?.aborted || loadRunRef.current !== runId) return;
        setTopics(catalogRes.topics);
        setDailyTopicId(
          catalogRes.daily_topic_id ?? dailyRes?.topic.id ?? null,
        );
        if (dailyRes?.topic) {
          setDailyTopicFallback(dailyRes.topic);
        }
        setDebates(debatesRes.debates);
      } catch (err) {
        if (
          isAbortError(err) ||
          options?.signal?.aborted ||
          loadRunRef.current !== runId
        ) {
          return;
        }
        setError(
          err instanceof Error ? err.message : t.debate.loadErrorFallback,
        );
      } finally {
        if (!options?.signal?.aborted && loadRunRef.current === runId) {
          setLoading(false);
        }
      }
    },
    [locale, t.debate.loadErrorFallback],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadDebateHub({ signal: controller.signal });
    return () => controller.abort();
  }, [loadDebateHub]);

  const { activeByTopicId, completedByTopicId, activeSessions } =
    useMemo(() => {
      const activeMap = new Map<string, DebateSummaryItem>();
      const completedMap = new Map<string, DebateSummaryItem>();
      const activeList: DebateSummaryItem[] = [];

      for (const d of debates) {
        if (ACTIVE_STATUSES.has(d.status)) {
          activeList.push(d);
          if (!activeMap.has(d.topic_id)) {
            activeMap.set(d.topic_id, d);
          }
        } else if (d.status === 'COMPLETE' || d.status === 'REFLECTION') {
          if (!completedMap.has(d.topic_id)) {
            completedMap.set(d.topic_id, d);
          }
        }
      }
      return {
        activeByTopicId: activeMap,
        completedByTopicId: completedMap,
        activeSessions: activeList,
      };
    }, [debates]);

  const dailyTopic = useMemo(() => {
    if (dailyTopicId) {
      const found = topics.find((item) => item.id === dailyTopicId);
      if (found) return found;
    }
    return dailyTopicFallback ?? topics[0] ?? null;
  }, [topics, dailyTopicId, dailyTopicFallback]);

  const todayLocalStr = new Date().toDateString();
  const activeDailyDebate = dailyTopic
    ? (activeByTopicId.get(dailyTopic.id) ?? null)
    : null;
  const completedDailyToday = dailyTopic
    ? (debates.find(
        (d) =>
          d.topic_id === dailyTopic.id &&
          (d.status === 'COMPLETE' || d.status === 'REFLECTION') &&
          isSameLocalDay(
            d.completed_at ?? d.updated_at ?? d.created_at,
            todayLocalStr,
          ),
      ) ?? null)
    : null;

  const categories = useMemo(() => {
    const set = new Set<TopicCategory>();
    for (const item of topics) {
      if (item.category) set.add(item.category);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [topics]);

  const difficulties = useMemo(() => {
    const set = new Set<TopicDifficulty>();
    for (const item of topics) {
      if (item.difficulty) set.add(item.difficulty);
    }
    return [...set].sort(
      (a, b) =>
        (DIFFICULTY_ORDER[a] ?? 99) - (DIFFICULTY_ORDER[b] ?? 99) ||
        a.localeCompare(b),
    );
  }, [topics]);

  const filteredTopics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return topics.filter((item) => {
      if (selectedCategory !== 'all' && item.category !== selectedCategory) {
        return false;
      }
      if (
        selectedDifficulty !== 'all' &&
        item.difficulty !== selectedDifficulty
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.neutral_context.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (t.categories[item.category] ?? '').toLowerCase().includes(q) ||
        item.key_concepts_json.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [topics, searchQuery, selectedCategory, selectedDifficulty, t.categories]);

  const handleOpenTopic = async (
    topic: PublicTopicResponse,
    options?: {
      forceNew?: boolean;
      spatialId?: string;
      element?: HTMLElement | null;
    },
  ) => {
    if (startingTopicId) return;
    const spatialId = options?.spatialId ?? `topic-card-${topic.id}`;
    if (!options?.forceNew) {
      const existingActive = activeByTopicId.get(topic.id);
      if (existingActive) {
        navigateFromCard(`/debates/${existingActive.id}`, {
          spatialId,
          element: options?.element,
          title: topic.question,
        });
        return;
      }
    }
    setStartingTopicId(topic.id);
    setError(null);
    try {
      const { debate } = await apiClient.createDebate(topic.id, locale);
      navigateFromCard(`/debates/${debate.id}`, {
        spatialId,
        element: options?.element,
        title: topic.question,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t.debate.startErrorFallback,
      );
      setStartingTopicId(null);
    }
  };

  const pillTransition = prefersReduced
    ? { duration: SPATIAL_DURATIONS.reducedSec }
    : PILL_TRANSITION;

  return (
    <div className="mx-auto max-w-[1080px] px-6 py-7 sm:px-10 lg:py-12">
      {/* Header */}
      <header className="flex items-center justify-between gap-4 pb-8 lg:pb-12">
        <span className="font-mono-code text-xs tracking-[0.2em] text-[#9e93c4] uppercase">
          {t.debate.eyebrow}
        </span>
        {topics.length > 0 && (
          <span className="font-mono-code text-xs text-[#9e93c4]">
            {t.debate.propositionsCount(topics.length)}
          </span>
        )}
      </header>

      {/* Inline error banner when cached data exists */}
      {error && topics.length > 0 && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded border border-[#fb7185]/45 bg-[#ef233c]/16 px-4 py-3 text-xs text-rose-100">
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#fb7185]" />
            {error}
          </span>
          <button
            type="button"
            onClick={() => void loadDebateHub({ forceRefresh: true })}
            className="underline underline-offset-4 hover:text-white cursor-pointer"
          >
            {t.debate.retry}
          </button>
        </div>
      )}

      {loading && topics.length === 0 ? (
        <div
          className="animate-pulse space-y-6"
          aria-label={t.debate.loadingAria}
        >
          <div className="h-4 w-36 rounded bg-[#f3eee6]/12" />
          <div className="h-14 w-3/4 rounded bg-[#f3eee6]/14" />
          <div className="h-12 w-64 rounded bg-[#f3eee6]/16" />
          <div className="mt-10 space-y-3 border-t border-[#f3eee6]/14 pt-6">
            <div className="h-12 rounded bg-[#f3eee6]/8" />
            <div className="h-12 rounded bg-[#f3eee6]/8" />
            <div className="h-12 rounded bg-[#f3eee6]/8" />
          </div>
        </div>
      ) : error && topics.length === 0 ? (
        <div className="rounded-[16px] border border-[#fb7185]/40 bg-[#ef233c]/14 p-6">
          <div className="flex items-center gap-2 text-sm font-medium text-[#fb7185]">
            <AlertTriangle className="h-4 w-4" />
            {t.debate.loadErrorTitle}
          </div>
          <p className="mt-2 text-sm text-[#cdc5e8]">{error}</p>
          <button
            type="button"
            onClick={() => void loadDebateHub({ forceRefresh: true })}
            className="btn-ivory mt-5 h-11 px-5 text-sm"
          >
            <RotateCcw className="h-4 w-4" />
            {t.debate.retry}
          </button>
        </div>
      ) : (
        <div className="space-y-12">
          {/* 1. Today's Featured Question */}
          {dailyTopic && (
            <section
              data-spatial-id={`topic-featured-${dailyTopic.id}`}
              className="rounded-[16px] border border-[#f3eee6]/14 bg-[#f3eee6]/[0.025] p-6 sm:p-7"
            >
              <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#cdc5e8]">
                <span className="font-mono-code tracking-[0.18em] text-[#e879f9] uppercase">
                  {t.debate.todaysQuestion}
                </span>
                <span className="text-[#f3eee6]/25">·</span>
                <span className="text-[#9e93c4]">
                  {t.categories[dailyTopic.category] ?? dailyTopic.category}
                </span>
                <span className="text-[#f3eee6]/25">·</span>
                <span className="text-[#9e93c4]">
                  {t.difficulties[dailyTopic.difficulty] ??
                    dailyTopic.difficulty}
                </span>
                <span className="text-[#f3eee6]/25">·</span>
                <span
                  className={
                    activeDailyDebate
                      ? 'text-[#60a5fa]'
                      : completedDailyToday
                        ? 'text-emerald-300'
                        : 'text-[#9e93c4]'
                  }
                >
                  {activeDailyDebate
                    ? t.debate.statusInProgress
                    : completedDailyToday
                      ? t.debate.statusCompletedToday
                      : t.debate.statusNotStarted}
                </span>
              </div>

              <h1 className="font-display mt-3 max-w-3xl text-[clamp(2.15rem,5vw,3.75rem)] leading-[1.08] font-normal tracking-[-0.025em] text-[#f3eee6]">
                {dailyTopic.question}
              </h1>

              {dailyTopic.neutral_context && (
                <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#cdc5e8]">
                  {dailyTopic.neutral_context}
                </p>
              )}

              <div className="mt-7 flex flex-wrap items-center gap-4">
                {completedDailyToday && !activeDailyDebate ? (
                  <>
                    <button
                      type="button"
                      onClick={(e) =>
                        navigateFromCard(
                          `/debates/${completedDailyToday.id}/report`,
                          {
                            spatialId: `topic-featured-${dailyTopic.id}`,
                            element: e.currentTarget.closest('section'),
                            title: dailyTopic.question,
                          },
                        )
                      }
                      className="btn-ivory sm:min-w-[240px]"
                    >
                      <span>{t.debate.openThinkingReport}</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={startingTopicId !== null}
                      onClick={(e) =>
                        void handleOpenTopic(dailyTopic, {
                          forceNew: true,
                          spatialId: `topic-featured-${dailyTopic.id}`,
                          element: e.currentTarget.closest('section'),
                        })
                      }
                      className="text-sm text-[#cdc5e8] underline underline-offset-4 transition hover:text-[#f3eee6] cursor-pointer disabled:opacity-45"
                    >
                      {startingTopicId === dailyTopic.id
                        ? t.debate.starting
                        : t.debate.startAnotherSession}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={startingTopicId !== null}
                    onClick={(e) =>
                      void handleOpenTopic(dailyTopic, {
                        spatialId: `topic-featured-${dailyTopic.id}`,
                        element: e.currentTarget.closest('section'),
                      })
                    }
                    className="btn-ivory sm:min-w-[240px]"
                  >
                    <span>
                      {startingTopicId === dailyTopic.id
                        ? t.debate.preparingArena
                        : activeDailyDebate
                          ? t.debate.continueSession
                          : t.debate.startDebate}
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )}
              </div>
            </section>
          )}

          {/* 2. Resumable In-Progress Sessions */}
          {activeSessions.length > 0 && (
            <section className="border-t border-[#f3eee6]/16 pt-6">
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono-code text-xs tracking-[0.16em] text-[#60a5fa] uppercase">
                  {t.debate.inProgressHeading(activeSessions.length)}
                </p>
                <Link
                  to="/journal"
                  className="text-xs text-[#cdc5e8] underline underline-offset-4 hover:text-[#f3eee6]"
                >
                  {t.debate.allInJournal}
                </Link>
              </div>
              <ul className="mt-3 divide-y divide-[#f3eee6]/12 border-y border-[#f3eee6]/12">
                {activeSessions.slice(0, 4).map((session) => (
                  <li key={session.id}>
                    <button
                      type="button"
                      data-spatial-id={`debate-active-${session.id}`}
                      onClick={(e) =>
                        navigateFromCard(`/debates/${session.id}`, {
                          spatialId: `debate-active-${session.id}`,
                          element: e.currentTarget,
                          title: session.topic_title ?? undefined,
                        })
                      }
                      className="group flex w-full flex-wrap items-center justify-between gap-3 py-3.5 text-left transition hover:opacity-95 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-[15px] font-medium text-[#f3eee6] group-hover:underline group-hover:underline-offset-4">
                          {session.topic_title ?? t.debate.curatedProposition}
                        </div>
                        <div className="mt-0.5 text-xs text-[#9e93c4]">
                          {t.debate.stageLabels[session.status] ??
                            session.status}
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#60a5fa]">
                        {t.debate.resume}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* 3. Full Topic Catalog (All 45 Active Topics) */}
          <section className="border-t border-[#f3eee6]/16 pt-7">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-mono-code text-xs tracking-[0.18em] text-[#9e93c4] uppercase">
                  {t.debate.allPropositions}
                </p>
                <h2 className="font-display mt-1 text-3xl font-normal text-[#f3eee6]">
                  {t.debate.chooseAnyQuestion}
                </h2>
              </div>

              {/* Search Input */}
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#9e93c4]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t.debate.searchPlaceholder}
                  aria-label={t.debate.searchAria}
                  className="h-10 w-full rounded-[8px] border border-[#f3eee6]/20 bg-[#f3eee6]/[0.04] pr-8 pl-9 text-sm text-[#f3eee6] placeholder:text-[#9e93c4]/70 focus:border-[#f3eee6]/55 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label={t.debate.clearSearchAria}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#9e93c4] hover:text-[#f3eee6] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Dynamic Category & Difficulty Filter Chips with sliding `layoutId` pills */}
            <div className="mt-5 space-y-3">
              {categories.length > 1 && (
                <div
                  className="flex flex-wrap items-center gap-1.5"
                  role="group"
                  aria-label={t.debate.filterCategoryAria}
                >
                  {(
                    [
                      ['all', t.debate.allCategories],
                      ...categories.map((cat) => [
                        cat,
                        t.categories[cat] ?? cat,
                      ]),
                    ] as const
                  ).map(([catId, label]) => {
                    const active = selectedCategory === catId;
                    return (
                      <button
                        key={catId}
                        type="button"
                        onClick={() => setSelectedCategory(catId)}
                        className={`relative rounded-[6px] border px-2.5 py-1 text-xs transition-colors cursor-pointer ${
                          active
                            ? 'border-[#f3eee6] font-medium text-[#1d0857]'
                            : 'border-[#f3eee6]/20 text-[#cdc5e8] hover:border-[#f3eee6]/45 hover:text-[#f3eee6]'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="debate-category-pill"
                            transition={pillTransition}
                            className="absolute inset-0 rounded-[5px] bg-[#f3eee6]"
                            aria-hidden="true"
                          />
                        )}
                        <span className="relative z-10">{label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {difficulties.length > 1 && (
                <div
                  className="flex flex-wrap items-center gap-1.5"
                  role="group"
                  aria-label={t.debate.filterDifficultyAria}
                >
                  {(
                    [
                      ['all', t.debate.anyDifficulty],
                      ...difficulties.map((diff) => [
                        diff,
                        t.difficulties[diff] ?? diff,
                      ]),
                    ] as const
                  ).map(([diffId, label]) => {
                    const active = selectedDifficulty === diffId;
                    return (
                      <button
                        key={diffId}
                        type="button"
                        onClick={() => setSelectedDifficulty(diffId)}
                        className={`relative rounded-[6px] border px-2.5 py-1 text-xs transition-colors cursor-pointer ${
                          active
                            ? 'border-[#a855f7]/70 font-medium text-[#f3eee6]'
                            : 'border-[#f3eee6]/16 text-[#9e93c4] hover:border-[#f3eee6]/40 hover:text-[#cdc5e8]'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="debate-difficulty-pill"
                            transition={pillTransition}
                            className="absolute inset-0 rounded-[5px] bg-[#9333ea]/30"
                            aria-hidden="true"
                          />
                        )}
                        <span className="relative z-10">{label}</span>
                      </button>
                    );
                  })}
                  <span className="ml-auto font-mono-code text-xs text-[#9e93c4]">
                    {t.debate.showingCount(
                      filteredTopics.length,
                      topics.length,
                    )}
                  </span>
                </div>
              )}
            </div>

            {/* Editorial Hairline Topic List */}
            {filteredTopics.length === 0 ? (
              <div className="mt-6 border-y border-[#f3eee6]/14 py-10 text-center">
                <p className="text-sm text-[#cdc5e8]">{t.debate.noMatches}</p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategory('all');
                    setSelectedDifficulty('all');
                  }}
                  className="mt-3 text-xs text-[#f3eee6] underline underline-offset-4 cursor-pointer"
                >
                  {t.debate.resetFilters}
                </button>
              </div>
            ) : (
              <ul className="mt-5 divide-y divide-[#f3eee6]/14 border-y border-[#f3eee6]/14">
                {filteredTopics.map((topic) => {
                  const active = activeByTopicId.get(topic.id) ?? null;
                  const completed = completedByTopicId.get(topic.id) ?? null;
                  const isToday = topic.id === dailyTopic?.id;
                  const isStartingThis = startingTopicId === topic.id;

                  const statusLabel = active
                    ? t.debate.statusInProgress
                    : completed
                      ? t.debate.statusCompleted
                      : t.debate.statusNotStarted;

                  const statusClass = active
                    ? 'border-[#2f7bff]/45 bg-[#2f7bff]/15 text-[#93c5fd]'
                    : completed
                      ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200'
                      : 'border-[#f3eee6]/16 text-[#9e93c4]';

                  return (
                    <li key={topic.id}>
                      <button
                        type="button"
                        data-spatial-id={`topic-card-${topic.id}`}
                        disabled={startingTopicId !== null}
                        onClick={(e) =>
                          void handleOpenTopic(topic, {
                            spatialId: `topic-card-${topic.id}`,
                            element: e.currentTarget,
                          })
                        }
                        className="group flex w-full flex-col gap-2 py-4 text-left transition hover:bg-[#f3eee6]/[0.03] sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-2 cursor-pointer disabled:opacity-55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3eee6]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#9e93c4]">
                            <span>
                              {t.categories[topic.category] ?? topic.category}
                            </span>
                            <span className="text-[#f3eee6]/25">·</span>
                            <span>
                              {t.difficulties[topic.difficulty] ??
                                topic.difficulty}
                            </span>
                            {isToday && (
                              <>
                                <span className="text-[#f3eee6]/25">·</span>
                                <span className="font-mono-code text-[11px] text-[#e879f9]">
                                  {t.debate.todaysPick}
                                </span>
                              </>
                            )}
                          </div>
                          <div className="font-display mt-1 text-[22px] leading-snug font-normal text-[#f3eee6] group-hover:underline group-hover:underline-offset-4">
                            {topic.question}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-3">
                          <span
                            className={`rounded border px-2 py-0.5 text-[11px] ${statusClass}`}
                          >
                            {statusLabel}
                          </span>
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#f3eee6]">
                            {isStartingThis
                              ? t.debate.starting
                              : active
                                ? t.debate.continueBtn
                                : t.debate.startBtn}
                            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                          </span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
