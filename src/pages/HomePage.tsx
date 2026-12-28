import { AlertTriangle, ArrowRight, Flame, Layers, RotateCcw, Target } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SKILL_DIMENSIONS, type SkillDimension } from '../../shared/types/domain.js';
import { Badge, Button, Card } from '../components/ui/primitives.js';
import { apiClient, apiSwrCache, isAbortError } from '../lib/api/client.js';
import type { MeResponse, PublicTopicResponse } from '../lib/api/types.js';

export const HomePage: React.FC = () => {
  const navigate = useNavigate();

  const cachedTopic = apiSwrCache.peek<{ topic: PublicTopicResponse }>('daily_topic');
  const cachedMe = apiSwrCache.peek<MeResponse>('me');

  const [topic, setTopic] = useState<PublicTopicResponse | null>(
    () => cachedTopic?.data.topic ?? null,
  );
  const [me, setMe] = useState<MeResponse | null>(() => cachedMe?.data ?? null);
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
        const [topicRes, meRes] = await Promise.all([
          apiClient.getDailyTopic({
            signal: options?.signal,
            forceRefresh: options?.forceRefresh,
          }),
          apiClient.getMe({
            signal: options?.signal,
            forceRefresh: options?.forceRefresh,
          }),
        ]);
        if (options?.signal?.aborted || loadRunRef.current !== runId) return;
        setTopic(topicRes.topic);
        setMe(meRes);
      } catch (err) {
        if (isAbortError(err) || options?.signal?.aborted || loadRunRef.current !== runId) {
          return;
        }
        setError(err instanceof Error ? err.message : 'Failed to load Today.');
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

  const handleStart = async () => {
    if (!topic) return;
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

  // Identify 1 weak-skill teaser from observed averages (if available)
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono-code text-xs tracking-[0.2em] text-[#e879f9] uppercase">
            Today&apos;s Thought
          </p>
          <h1 className="font-display mt-1 text-4xl font-semibold text-white sm:text-5xl">
            Step into the arena.
          </h1>
        </div>
        <p className="text-sm text-[#9589bd]">
          Intellectual integrity over engagement.
        </p>
      </div>

      {error && topic && (
        <div className="rounded-xl border border-[#fb7185]/40 bg-[#ef233c]/18 px-4 py-3 text-sm text-rose-100">
          {error}
        </div>
      )}

      {/* Curated Daily Topic Hero Card */}
      <Card className="relative overflow-hidden p-6 sm:p-8">
        {loading && !topic ? (
          <div className="animate-pulse space-y-5 py-2" aria-label="Loading today's proposition">
            <div className="flex gap-2">
              <div className="h-5 w-20 rounded-full bg-white/10" />
              <div className="h-5 w-16 rounded-full bg-white/10" />
            </div>
            <div className="space-y-2.5">
              <div className="h-8 w-11/12 rounded-lg bg-white/12" />
              <div className="h-8 w-7/12 rounded-lg bg-white/10" />
            </div>
            <div className="space-y-2 pt-1">
              <div className="h-3.5 w-full max-w-2xl rounded bg-white/8" />
              <div className="h-3.5 w-10/12 max-w-xl rounded bg-white/8" />
              <div className="h-3.5 w-8/12 max-w-lg rounded bg-white/8" />
            </div>
            <div className="flex items-center justify-between border-t border-[#c4b5fd]/14 pt-6">
              <div className="flex gap-2">
                <div className="h-6 w-24 rounded-md bg-white/8" />
                <div className="h-6 w-20 rounded-md bg-white/8" />
              </div>
              <div className="h-10 w-36 rounded-xl bg-white/15" />
            </div>
          </div>
        ) : topic ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="steelman" className="capitalize">
                {topic.category}
              </Badge>
              <Badge tone="for" className="capitalize">
                {topic.difficulty}
              </Badge>
            </div>

            <h2 className="font-display mt-4 text-3xl leading-tight font-semibold text-white sm:text-4xl">
              {topic.question}
            </h2>

            <p className="mt-4 max-w-2xl text-sm leading-relaxed text-[#cdc5e8]">
              {topic.neutral_context}
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[#c4b5fd]/14 pt-6">
              <div className="flex flex-wrap gap-2">
                {topic.key_concepts_json.slice(0, 4).map((concept) => (
                  <span
                    key={concept}
                    className="rounded-md border border-[#c4b5fd]/12 bg-[#0f0430]/45 px-2.5 py-1 text-xs text-[#cdc5e8]"
                  >
                    {concept}
                  </span>
                ))}
              </div>

              <Button size="lg" onClick={handleStart} disabled={starting}>
                {starting ? 'Preparing Arena…' : 'Start Session'}
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center py-10 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full border border-[#fb7185]/40 bg-[#ef233c]/18 text-[#fb7185]">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h2 className="font-display mt-3 text-2xl font-semibold text-white">
              Unable to load today&apos;s proposition
            </h2>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-[#cdc5e8]">
              {error ?? 'Could not reach the arena service.'}
            </p>
            <Button
              variant="secondary"
              className="mt-5"
              onClick={() => void loadHome({ forceRefresh: true })}
              disabled={loading}
            >
              <RotateCcw className="h-4 w-4" />
              Retry
            </Button>
          </div>
        )}
      </Card>

      {/* Training Rhythm + Level + Weak-Skill Teaser */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card subtle>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium tracking-wider text-[#9589bd] uppercase">
              Training Rhythm
            </span>
            <Flame className="h-4 w-4 text-[#fb7185]" />
          </div>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="font-mono-code text-2xl font-semibold text-white">
              {weeklyDone}/{weeklyGoal}
            </span>
            <span className="text-xs text-[#9589bd]">this week</span>
          </div>
          <div className="mt-3 flex gap-1.5">
            {Array.from({ length: weeklyGoal }, (_, idx) => (
              <div
                key={idx}
                className={`h-1.5 flex-1 rounded-full ${
                  idx < weeklyDone
                    ? 'bg-gradient-to-r from-[#2f7bff] via-[#a855f7] to-[#ef233c]'
                    : 'bg-white/12'
                }`}
              />
            ))}
          </div>
          <p className="mt-2.5 text-xs text-[#9589bd]">
            {rhythmWeeks} week{rhythmWeeks === 1 ? '' : 's'} in rhythm
          </p>
        </Card>

        <Card subtle>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium tracking-wider text-[#9589bd] uppercase">
              Practice Depth
            </span>
            <Layers className="h-4 w-4 text-[#e879f9]" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono-code text-2xl font-semibold text-white">
              Lv. {me?.thinking_profile?.level ?? 1}
            </span>
            <span className="font-mono-code text-xs text-[#e879f9]">
              {me?.thinking_profile?.total_xp ?? 0} XP
            </span>
          </div>
          <p className="mt-2.5 text-xs text-[#9589bd]">
            {me?.thinking_profile?.completed_debates_count ?? 0} completed
            debates analyzed
          </p>
        </Card>

        <Card subtle>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium tracking-wider text-[#9589bd] uppercase">
              Next Focus
            </span>
            <Target className="h-4 w-4 text-[#60a5fa]" />
          </div>
          {weakSkill ? (
            <>
              <div className="mt-3 text-lg font-semibold capitalize text-white">
                {weakSkill[0]}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#9589bd]">
                Currently averaging{' '}
                <span className="font-mono-code text-[#cdc5e8]">
                  {weakSkill[1].toFixed(1)}/4
                </span>
                . Sharpen this in today&apos;s session.
              </p>
            </>
          ) : (
            <p className="mt-3 text-xs leading-relaxed text-[#9589bd]">
              Complete your first debate to surface your highest-leverage
              reasoning focus.
            </p>
          )}
        </Card>
      </div>
    </div>
  );
};
