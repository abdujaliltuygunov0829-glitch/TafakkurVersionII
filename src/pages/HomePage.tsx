import { ArrowRight, Flame, Layers, Target } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SKILL_DIMENSIONS, type SkillDimension } from '../../shared/types/domain.js';
import { Badge, Button, Card } from '../components/ui/primitives.js';
import { apiClient } from '../lib/api/client.js';
import type { MeResponse, PublicTopicResponse } from '../lib/api/types.js';

export const HomePage: React.FC = () => {
  const navigate = useNavigate();
  const [topic, setTopic] = useState<PublicTopicResponse | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([apiClient.getDailyTopic(), apiClient.getMe()])
      .then(([topicRes, meRes]) => {
        if (!active) return;
        setTopic(topicRes.topic);
        setMe(meRes);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load Today.');
      });
    return () => {
      active = false;
    };
  }, []);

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
          <p className="font-mono-code text-xs tracking-[0.2em] text-amber-300/85 uppercase">
            Today&apos;s Thought
          </p>
          <h1 className="font-display mt-1 text-4xl font-semibold text-[#f3efe6] sm:text-5xl">
            Step into the arena.
          </h1>
        </div>
        <p className="text-sm text-[#878279]">
          Intellectual integrity over engagement.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      {/* Curated Daily Topic Hero Card */}
      <Card className="relative overflow-hidden p-6 sm:p-8">
        {topic ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="violet" className="capitalize">
                {topic.category}
              </Badge>
              <Badge tone="gold" className="capitalize">
                {topic.difficulty}
              </Badge>
            </div>

            <h2 className="font-display mt-4 text-3xl leading-tight font-semibold text-[#f3efe6] sm:text-4xl">
              {topic.question}
            </h2>

            <p className="mt-4 max-w-2xl text-sm leading-relaxed text-[#c6c0b4]">
              {topic.neutral_context}
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.08] pt-6">
              <div className="flex flex-wrap gap-2">
                {topic.key_concepts_json.slice(0, 4).map((concept) => (
                  <span
                    key={concept}
                    className="rounded-md bg-white/[0.04] px-2.5 py-1 text-xs text-[#878279]"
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
          <div className="py-12 text-center text-sm text-[#878279]">
            Loading today&apos;s curated proposition…
          </div>
        )}
      </Card>

      {/* Training Rhythm + Level + Weak-Skill Teaser */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card subtle>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium tracking-wider text-[#878279] uppercase">
              Training Rhythm
            </span>
            <Flame className="h-4 w-4 text-amber-300" />
          </div>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="font-mono-code text-2xl font-semibold text-[#f3efe6]">
              {weeklyDone}/{weeklyGoal}
            </span>
            <span className="text-xs text-[#878279]">this week</span>
          </div>
          <div className="mt-3 flex gap-1.5">
            {Array.from({ length: weeklyGoal }, (_, idx) => (
              <div
                key={idx}
                className={`h-1.5 flex-1 rounded-full ${
                  idx < weeklyDone ? 'bg-amber-300' : 'bg-white/10'
                }`}
              />
            ))}
          </div>
          <p className="mt-2.5 text-xs text-[#878279]">
            {rhythmWeeks} week{rhythmWeeks === 1 ? '' : 's'} in rhythm
          </p>
        </Card>

        <Card subtle>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium tracking-wider text-[#878279] uppercase">
              Practice Depth
            </span>
            <Layers className="h-4 w-4 text-violet-300" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono-code text-2xl font-semibold text-[#f3efe6]">
              Lv. {me?.thinking_profile?.level ?? 1}
            </span>
            <span className="font-mono-code text-xs text-violet-300">
              {me?.thinking_profile?.total_xp ?? 0} XP
            </span>
          </div>
          <p className="mt-2.5 text-xs text-[#878279]">
            {me?.thinking_profile?.completed_debates_count ?? 0} completed
            debates analyzed
          </p>
        </Card>

        <Card subtle>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium tracking-wider text-[#878279] uppercase">
              Next Focus
            </span>
            <Target className="h-4 w-4 text-cyan-300" />
          </div>
          {weakSkill ? (
            <>
              <div className="mt-3 text-lg font-semibold capitalize text-[#f3efe6]">
                {weakSkill[0]}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#878279]">
                Currently averaging{' '}
                <span className="font-mono-code text-[#c6c0b4]">
                  {weakSkill[1].toFixed(1)}/4
                </span>
                . Sharpen this in today&apos;s session.
              </p>
            </>
          ) : (
            <p className="mt-3 text-xs leading-relaxed text-[#878279]">
              Complete your first debate to surface your highest-leverage
              reasoning focus.
            </p>
          )}
        </Card>
      </div>
    </div>
  );
};
