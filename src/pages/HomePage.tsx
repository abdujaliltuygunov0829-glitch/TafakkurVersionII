// =============================================================================
// src/pages/HomePage.tsx — Editorial Asymmetric Home
// Giant Cormorant Garamond daily proposition + warm-ivory CTA on the left;
// observed reasoning focus, recent debates, and J.S. Mill quote on the right.
// All state derived honestly from GET /api/topics/daily, GET /api/me, and
// GET /api/debates with SWR caching and StrictMode-safe AbortController.
// =============================================================================

import { AlertTriangle, ArrowRight, RotateCcw } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  SKILL_DIMENSIONS,
  type DebateStatus,
  type SkillDimension,
} from '../../shared/types/domain.js';
import { apiClient, apiSwrCache, isAbortError } from '../lib/api/client.js';
import type {
  DebateSummaryItem,
  MeResponse,
  PublicTopicResponse,
} from '../lib/api/types.js';
import { TafakkurLogo } from '../visuals/TafakkurLogo.js';

const ACTIVE_STATUSES = new Set<DebateStatus>([
  'INTRO',
  'ROUND_1',
  'SWITCH',
  'ROUND_2',
  'STEELMAN',
  'EVALUATING',
]);

const STAGE_NOTE: Partial<Record<DebateStatus, string>> = {
  INTRO: 'You’ve opened today’s question. Ready for Round 1.',
  ROUND_1: 'You’re in Round 1.',
  SWITCH: 'Round 1 is done. Time to switch sides.',
  ROUND_2: 'You’re in Round 2.',
  STEELMAN: 'One step left — build the Steelman.',
  EVALUATING: 'Your Thinking Report is being prepared.',
};

const FOCUS_LABEL: Record<SkillDimension, string> = {
  clarity: 'Sharpening claim clarity and structure',
  evidence: 'Backing claims with concrete evidence',
  logic: 'Testing logical links and hidden assumptions',
  pushback: 'Addressing counterarguments directly',
  steelman: 'Building the strongest opposing case',
  consistency: 'Keeping equal standards across both sides',
};

function formatRelativeDate(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const diffDays = Math.floor((Date.now() - then) / 86_400_000);
  if (diffDays <= 0) return 'today';
  if (diffDays === 1) return 'yesterday';
  if (diffDays < 7) return `${diffDays} days ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

function describeDebateNote(d: DebateSummaryItem): string {
  if (d.status === 'COMPLETE' || d.status === 'REFLECTION') {
    return d.assigned_round1_position === 'POSITION_A'
      ? 'Argued FOR, then AGAINST'
      : 'Argued AGAINST, then FOR';
  }
  if (d.status === 'ABANDONED') return 'Paused';
  if (d.status === 'EVALUATING') return 'Evaluating report';
  return `In progress · ${d.status.replace('_', ' ')}`;
}

export const HomePage: React.FC = () => {
  const navigate = useNavigate();

  const cachedTopic = apiSwrCache.peek<{ topic: PublicTopicResponse }>('daily_topic');
  const cachedMe = apiSwrCache.peek<MeResponse>('me');
  const cachedDebates = apiSwrCache.peek<{ debates: readonly DebateSummaryItem[] }>(
    'debates:20:0',
  );

  const [topic, setTopic] = useState<PublicTopicResponse | null>(
    () => cachedTopic?.data.topic ?? null,
  );
  const [me, setMe] = useState<MeResponse | null>(() => cachedMe?.data ?? null);
  const [debates, setDebates] = useState<readonly DebateSummaryItem[]>(
    () => cachedDebates?.data.debates ?? [],
  );
  const [loading, setLoading] = useState<boolean>(
    () => !(cachedTopic?.data.topic && cachedMe?.data),
  );
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadRunRef = useRef(0);

  const loadHome = useCallback(
    async (options?: { signal?: AbortSignal; forceRefresh?: boolean }) => {
      const runId = ++loadRunRef.current;
      const hasCached =
        Boolean(apiSwrCache.peek<{ topic: PublicTopicResponse }>('daily_topic')?.data.topic) &&
        Boolean(apiSwrCache.peek<MeResponse>('me')?.data);

      if (!hasCached || options?.forceRefresh) {
        setLoading(true);
      }
      setError(null);
      try {
        const [topicRes, meRes, debatesRes] = await Promise.all([
          apiClient.getDailyTopic({
            signal: options?.signal,
            forceRefresh: options?.forceRefresh,
          }),
          apiClient.getMe({
            signal: options?.signal,
            forceRefresh: options?.forceRefresh,
          }),
          apiClient
            .listDebates(20, 0, {
              signal: options?.signal,
              forceRefresh: options?.forceRefresh,
            })
            .catch(() => ({ debates: [] as readonly DebateSummaryItem[] })),
        ]);
        if (options?.signal?.aborted || loadRunRef.current !== runId) return;
        setTopic(topicRes.topic);
        setMe(meRes);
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
          err instanceof Error ? err.message : 'Failed to load today’s question.',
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
    void loadHome({ signal: controller.signal });
    return () => controller.abort();
  }, [loadHome]);

  const handleStartNew = async () => {
    if (!topic || starting) return;
    setStarting(true);
    setError(null);
    try {
      const { debate } = await apiClient.createDebate(topic.id);
      navigate(`/debates/${debate.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start debate.');
      setStarting(false);
    }
  };

  // Derive honest today status from real debates list (checking calendar day for completed debates
  // so a topic completed weeks ago doesn't falsely show "Done for today" if rotated back)
  const todayLocalStr = new Date().toDateString();
  const isSameLocalDay = (iso: string | null | undefined): boolean => {
    if (!iso) return false;
    const d = new Date(iso);
    return !Number.isNaN(d.getTime()) && d.toDateString() === todayLocalStr;
  };

  const activeTodayDebate = topic
    ? debates.find(
        (d) => d.topic_id === topic.id && ACTIVE_STATUSES.has(d.status),
      ) ?? null
    : null;

  const completedTodayDebate = topic
    ? debates.find(
        (d) =>
          d.topic_id === topic.id &&
          (d.status === 'COMPLETE' || d.status === 'REFLECTION') &&
          isSameLocalDay(d.completed_at ?? d.updated_at ?? d.created_at),
      ) ?? null
    : null;

  const todayStatus: 'new' | 'progress' | 'done' = activeTodayDebate
    ? 'progress'
    : completedTodayDebate
      ? 'done'
      : 'new';

  // Identify lowest observed reasoning dimension
  const weakSkill = (() => {
    const tp = me?.thinking_profile;
    if (!tp) return null;
    const pairs: Array<[SkillDimension, number]> = [];
    for (const dim of SKILL_DIMENSIONS) {
      const val = tp[`${dim}_avg`];
      if (typeof val === 'number') pairs.push([dim, val]);
    }
    if (pairs.length === 0) return null;
    pairs.sort((a, b) => a[1] - b[1]);
    return pairs[0]!;
  })();

  const weeklyGoal = me?.profile.weekly_goal ?? 3;
  const weeklyDone = me?.thinking_profile?.weekly_sessions_completed ?? 0;
  const rhythmWeeks = me?.thinking_profile?.current_rhythm_weeks ?? 0;
  const recentDebates = debates.slice(0, 4);

  return (
    <div className="mx-auto max-w-[1080px] px-6 py-7 sm:px-10 lg:py-12">
      {/* Editorial Top Header */}
      <header className="flex items-center justify-between gap-4 pb-8 lg:pb-14">
        <div className="min-[900px]:hidden">
          <TafakkurLogo mode="idle" size="sm" />
        </div>
        <span className="hidden min-[900px]:inline text-xs tracking-[0.2em] text-[#9e93c4] uppercase">
          Daily Cognitive Arena
        </span>
        <span className="text-sm text-[#cdc5e8]">
          {weeklyDone} of {weeklyGoal} this week
          {rhythmWeeks > 0 ? ` · ${rhythmWeeks}w rhythm` : ''}
        </span>
      </header>

      {/* Non-blocking inline error banner when cached topic exists */}
      {error && topic && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded border border-[#fb7185]/45 bg-[#ef233c]/16 px-4 py-3 text-xs text-rose-100">
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#fb7185]" />
            {error}
          </span>
          <button
            type="button"
            onClick={() => void loadHome({ forceRefresh: true })}
            className="underline underline-offset-4 hover:text-white cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Asymmetric 2-Column Editorial Grid */}
      <div className="grid gap-12 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)] lg:gap-20">
        {/* Left Column: Today's Question */}
        <section>
          {loading && !topic ? (
            <div className="animate-pulse space-y-5" aria-label="Loading today's question">
              <div className="h-4 w-32 rounded bg-[#f3eee6]/12" />
              <div className="h-14 w-full rounded bg-[#f3eee6]/14" />
              <div className="h-14 w-4/5 rounded bg-[#f3eee6]/10" />
              <div className="h-4 w-64 rounded bg-[#f3eee6]/10" />
              <div className="mt-8 h-14 w-full max-w-sm rounded bg-[#f3eee6]/18" />
            </div>
          ) : error && !topic ? (
            <div className="rounded border border-[#fb7185]/40 bg-[#ef233c]/14 p-6">
              <div className="flex items-center gap-2 text-sm font-medium text-[#fb7185]">
                <AlertTriangle className="h-4 w-4" />
                Could not load today’s question
              </div>
              <p className="mt-2 text-sm text-[#cdc5e8]">{error}</p>
              <button
                type="button"
                onClick={() => void loadHome({ forceRefresh: true })}
                className="btn-ivory mt-5 h-11 px-5 text-sm"
              >
                <RotateCcw className="h-4 w-4" />
                Retry
              </button>
            </div>
          ) : topic ? (
            <>
              {todayStatus === 'done' && completedTodayDebate ? (
                <div>
                  <p className="text-sm text-[#cdc5e8]">Done for today</p>
                  <h1 className="font-display mt-3 text-[clamp(2.4rem,5.2vw,4rem)] leading-[1.08] font-normal tracking-[-0.025em] text-[#f3eee6]">
                    Nice work. Tomorrow’s question will be here.
                  </h1>
                  <p className="mt-4 text-[15px] leading-relaxed text-[#cdc5e8]">
                    Your Thinking Report for{' '}
                    <span className="text-[#f3eee6]">“{topic.question}”</span> is
                    saved in your Journal.
                  </p>

                  <div className="mt-8 flex flex-col gap-3 sm:max-w-sm">
                    <button
                      type="button"
                      onClick={() =>
                        navigate(`/debates/${completedTodayDebate.id}/report`)
                      }
                      className="btn-ivory w-full"
                    >
                      <span>Open Thinking Report</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleStartNew()}
                      disabled={starting}
                      className="py-2 text-center text-sm text-[#cdc5e8] underline underline-offset-4 transition hover:text-[#f3eee6] cursor-pointer disabled:opacity-45"
                    >
                      {starting ? 'Starting session…' : 'Argue today’s question again'}
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="flex flex-wrap items-center gap-2.5 text-sm text-[#cdc5e8]">
                    <span>Today’s question</span>
                    <span className="text-[#f3eee6]/25">·</span>
                    <span className="capitalize text-[#9e93c4]">
                      {topic.category}
                    </span>
                    <span className="text-[#f3eee6]/25">·</span>
                    <span className="capitalize text-[#9e93c4]">
                      {topic.difficulty}
                    </span>
                  </div>

                  <h1 className="font-display mt-3.5 text-[clamp(2.45rem,5.5vw,4.35rem)] leading-[1.07] font-normal tracking-[-0.025em] text-[#f3eee6]">
                    {topic.question}
                  </h1>

                  <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-[#cdc5e8]">
                    {todayStatus === 'progress' && activeTodayDebate
                      ? (STAGE_NOTE[activeTodayDebate.status] ??
                        'You’ve already started today’s question.')
                      : 'About 10 minutes. You’ll defend one side, switch to the opposite, and build a Steelman.'}
                  </p>

                  {topic.neutral_context && todayStatus === 'new' && (
                    <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#9e93c4]">
                      {topic.neutral_context}
                    </p>
                  )}

                  <div className="mt-8 sm:max-w-sm">
                    <button
                      type="button"
                      disabled={starting}
                      onClick={() => {
                        if (activeTodayDebate) {
                          navigate(`/debates/${activeTodayDebate.id}`);
                        } else {
                          void handleStartNew();
                        }
                      }}
                      className="btn-ivory w-full"
                    >
                      <span>
                        {starting
                          ? 'Preparing arena…'
                          : activeTodayDebate
                            ? 'Continue session'
                            : 'Start today’s question'}
                      </span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* Subtle Editorial Epigraph */}
              <figure className="mt-12 border-t border-[#f3eee6]/14 pt-6 max-w-lg">
                <blockquote className="font-display text-[22px] leading-[1.35] italic text-[#f3eee6]/90">
                  “He who knows only his own side of the case, knows little of
                  that.”
                </blockquote>
                <figcaption className="mt-2 text-xs text-[#9e93c4]">
                  John Stuart Mill, <cite>On Liberty</cite>
                </figcaption>
              </figure>
            </>
          ) : null}
        </section>

        {/* Right Column: Focus + Recent Sessions */}
        <aside className="space-y-10">
          <section className="border-t border-[#f3eee6]/16 pt-5 lg:border-t-0 lg:pt-0">
            <p className="text-sm text-[#9e93c4]">Your focus right now</p>
            <p className="font-display mt-2 text-[28px] leading-[1.2] font-normal text-[#f3eee6]">
              {weakSkill
                ? FOCUS_LABEL[weakSkill[0]]
                : 'Complete your first debate to reveal your reasoning focus.'}
            </p>
            {weakSkill && (
              <p className="mt-2 text-xs text-[#9e93c4]">
                Observed average on{' '}
                <span className="capitalize text-[#cdc5e8]">{weakSkill[0]}</span>
                : {weakSkill[1].toFixed(1)}/4
              </p>
            )}
          </section>

          <section className="border-t border-[#f3eee6]/16 pt-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm text-[#9e93c4]">Recent</p>
              {debates.length > 0 && (
                <Link
                  to="/journal"
                  className="text-xs text-[#cdc5e8] underline underline-offset-4 hover:text-[#f3eee6]"
                >
                  Open Journal
                </Link>
              )}
            </div>

            {recentDebates.length > 0 ? (
              <ul className="mt-4 space-y-4">
                {recentDebates.map((d) => {
                  const isFinished =
                    d.status === 'COMPLETE' || d.status === 'REFLECTION';
                  const dest = isFinished
                    ? `/debates/${d.id}/report`
                    : `/debates/${d.id}`;
                  return (
                    <li key={d.id}>
                      <Link
                        to={dest}
                        className="group block rounded py-1 transition hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f3eee6]"
                      >
                        <div className="text-[15px] font-medium leading-snug text-[#f3eee6] group-hover:underline group-hover:underline-offset-4">
                          {d.topic_title ?? 'Curated proposition'}
                        </div>
                        <div className="mt-0.5 text-xs text-[#9e93c4]">
                          {describeDebateNote(d)}
                          {d.created_at ? `, ${formatRelativeDate(d.created_at)}` : ''}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-[#9e93c4]">
                Your completed and in-progress sessions will appear here.
              </p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
};
