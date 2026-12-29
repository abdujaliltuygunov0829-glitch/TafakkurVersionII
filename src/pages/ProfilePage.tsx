// =============================================================================
// src/pages/ProfilePage.tsx — Editorial Thinking Profile (/profile)
// Displays observed reasoning tendencies (never personality types), 6-axis
// SkillConstellation, career qualification distribution, 2-column Achievements
// grid with hidden count, and gear-icon navigation to /settings.
// =============================================================================

import {
  AlertTriangle,
  ArrowRight,
  RotateCcw,
  Settings as Gear,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ARGUMENT_QUALIFICATIONS,
  getSkillBandLabel,
  SKILL_DIMENSIONS,
  type SkillBand,
  type SkillDimension,
} from '../../shared/types/domain.js';
import { apiClient, apiSwrCache, isAbortError } from '../lib/api/client.js';
import type { MeResponse, ThinkingProfileView } from '../lib/api/types.js';
import { QualificationBadge } from '../visuals/QualificationBadge.js';
import { SkillConstellation } from '../visuals/SkillConstellation.js';

const TOTAL_ACHIEVEMENTS_CATALOG = 9;

const STRONG_COPY: Record<SkillDimension, string> = {
  clarity: 'Your opening structure and claim phrasing stay crisp.',
  evidence: 'You ground arguments in concrete mechanisms and examples.',
  logic: 'Your causal links hold together cleanly under pressure.',
  pushback: 'You answer direct challenges rather than talking past them.',
  steelman: 'You represent the opposing case with genuine charity.',
  consistency: 'Your reasoning stays balanced even after switching sides.',
};

const GROWTH_COPY: Record<SkillDimension, string> = {
  clarity: 'Tightening your central thesis is your next thing to practice.',
  evidence: 'Backing claims with concrete mechanisms is your next thing to practice.',
  logic: 'Spotting hidden assumptions is your next thing to practice.',
  pushback: 'Engaging the hardest objection directly is your next thing to practice.',
  steelman: 'Strengthening the opposing view is your next thing to practice.',
  consistency: 'Holding equal standards across both sides is your next thing to practice.',
};

function deriveObservedTendencies(tp: ThinkingProfileView | null): string[] {
  if (!tp || tp.completed_debates_count === 0) {
    return [];
  }
  const scored: Array<[SkillDimension, number]> = [];
  for (const dim of SKILL_DIMENSIONS) {
    const val = tp[`${dim}_avg`];
    if (typeof val === 'number') scored.push([dim, val]);
  }
  if (scored.length === 0) return [];

  scored.sort((a, b) => b[1] - a[1]);
  const lines: string[] = [];
  const strongest = scored[0]!;
  lines.push(STRONG_COPY[strongest[0]]);

  if (scored.length >= 2 && scored[1]![1] >= 2.2) {
    lines.push(STRONG_COPY[scored[1]![0]]);
  }

  const weakest = scored[scored.length - 1]!;
  if (weakest[0] !== strongest[0]) {
    lines.push(GROWTH_COPY[weakest[0]]);
  }
  return lines;
}

export const ProfilePage: React.FC = () => {
  const navigate = useNavigate();
  const cachedMe = apiSwrCache.peek<MeResponse>('me');

  const [me, setMe] = useState<MeResponse | null>(() => cachedMe?.data ?? null);
  const [loading, setLoading] = useState<boolean>(() => !cachedMe?.data);
  const [loadError, setLoadError] = useState<string | null>(null);
  const loadRunRef = useRef(0);

  const loadData = useCallback(
    async (options?: { signal?: AbortSignal; forceRefresh?: boolean }) => {
      const runId = ++loadRunRef.current;
      const hasCached = Boolean(apiSwrCache.peek<MeResponse>('me')?.data);
      if (!hasCached || options?.forceRefresh) {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const meRes = await apiClient.getMe({
          signal: options?.signal,
          forceRefresh: options?.forceRefresh,
        });
        if (options?.signal?.aborted || loadRunRef.current !== runId) return;
        setMe(meRes);
      } catch (err) {
        if (
          isAbortError(err) ||
          options?.signal?.aborted ||
          loadRunRef.current !== runId
        ) {
          return;
        }
        setLoadError(
          err instanceof Error ? err.message : 'Unable to load your profile.',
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
    void loadData({ signal: controller.signal });
    return () => controller.abort();
  }, [loadData]);

  const tp = me?.thinking_profile ?? null;
  const tendencies = deriveObservedTendencies(tp);
  const axes = SKILL_DIMENSIONS.map((dim) => {
    const raw = tp?.[`${dim}_avg`] ?? 0;
    const rounded = Math.round(raw) as SkillBand;
    return {
      key: dim,
      label: dim.charAt(0).toUpperCase() + dim.slice(1),
      value: raw,
      bandLabel: getSkillBandLabel(rounded),
    };
  });

  const unlockedAchievements = me?.achievements ?? [];
  const hiddenRemaining = Math.max(
    0,
    TOTAL_ACHIEVEMENTS_CATALOG - unlockedAchievements.length,
  );

  const nonZeroQualifications = ARGUMENT_QUALIFICATIONS.filter(
    (q) => (tp?.qualification_counts_json?.[q] ?? 0) > 0,
  );

  if (loading && !me) {
    return (
      <div
        className="mx-auto max-w-[1080px] animate-pulse space-y-8 px-6 py-8 sm:px-10"
        aria-label="Loading Thinking Profile"
      >
        <div className="h-10 w-44 rounded bg-[#f3eee6]/14" />
        <div className="grid gap-12 lg:grid-cols-2">
          <div className="space-y-4">
            <div className="h-7 w-full rounded bg-[#f3eee6]/12" />
            <div className="h-7 w-4/5 rounded bg-[#f3eee6]/10" />
            <div className="h-64 w-64 rounded-full bg-[#f3eee6]/8" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="h-28 rounded bg-[#f3eee6]/10" />
            <div className="h-28 rounded bg-[#f3eee6]/10" />
          </div>
        </div>
      </div>
    );
  }

  if (loadError && !me) {
    return (
      <div className="mx-auto max-w-lg px-6 py-16 text-center">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-[#fb7185]/40 bg-[#ef233c]/16 text-[#fb7185]">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <h2 className="font-display text-3xl font-normal text-[#f3eee6]">
          Could not load profile
        </h2>
        <p className="mt-2 text-sm text-[#cdc5e8]">{loadError}</p>
        <button
          type="button"
          onClick={() => void loadData({ forceRefresh: true })}
          className="btn-ivory mt-6 h-11 px-6 text-sm"
        >
          <RotateCcw className="h-4 w-4" />
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1080px] px-6 py-7 sm:px-10 lg:py-12">
      {/* Header with Settings Gear */}
      <header className="flex items-center justify-between gap-4 pb-8 lg:pb-12">
        <div>
          <h1 className="font-display text-4xl font-normal tracking-[-0.02em] text-[#f3eee6] sm:text-5xl">
            Profile
          </h1>
          {me?.profile.handle && (
            <p className="mt-1 font-mono-code text-xs text-[#9e93c4]">
              @{me.profile.handle}
            </p>
          )}
        </div>
        <button
          type="button"
          aria-label="Settings"
          onClick={() => navigate('/settings')}
          className="grid h-11 w-11 place-items-center rounded-full text-[#f3eee6] transition hover:bg-[#f3eee6]/10 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3eee6]"
        >
          <Gear size={22} strokeWidth={1.6} />
        </button>
      </header>

      {loadError && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded border border-[#fb7185]/45 bg-[#ef233c]/16 px-4 py-3 text-xs text-rose-100">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadData({ forceRefresh: true })}
            className="underline underline-offset-4 hover:text-white cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Asymmetric 2-Column Editorial Layout */}
      <div className="grid gap-12 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-20">
        {/* Left Column: Observed Reasoning Tendencies + Skill Constellation */}
        <section className="space-y-9 lg:sticky lg:top-12 lg:self-start">
          <div>
            <p className="text-sm text-[#9e93c4]">How you think</p>
            {tendencies.length > 0 ? (
              <ul className="mt-4 space-y-4">
                {tendencies.map((line) => (
                  <li
                    key={line}
                    className="font-display text-[26px] leading-[1.2] font-normal text-[#f3eee6] sm:text-[30px]"
                  >
                    {line}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mt-4">
                <p className="font-display text-[26px] leading-[1.22] text-[#f3eee6]">
                  Complete your first two-sided debate to map your reasoning
                  patterns.
                </p>
                <Link
                  to="/"
                  className="mt-4 inline-flex items-center gap-1.5 text-sm text-[#cdc5e8] underline underline-offset-4 hover:text-[#f3eee6]"
                >
                  Start today’s question
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            )}
            <p className="mt-4 text-xs leading-relaxed text-[#9e93c4]">
              {tp && tp.completed_debates_count > 0
                ? `Based on how you argued across ${tp.completed_debates_count} ${
                    tp.completed_debates_count === 1 ? 'session' : 'sessions'
                  }. It describes your reasoning habits, not who you are.`
                : 'Tafakkur tracks observed reasoning behavior only—never personality types or sensitive traits.'}
            </p>
          </div>

          {/* Quiet Key Metrics */}
          <div className="grid grid-cols-3 gap-4 border-y border-[#f3eee6]/14 py-4">
            <div>
              <div className="text-xs text-[#9e93c4]">Level</div>
              <div className="font-mono-code mt-1 text-2xl font-medium text-[#f3eee6]">
                {tp?.level ?? 1}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#9e93c4]">Total XP</div>
              <div className="font-mono-code mt-1 text-2xl font-medium text-[#e879f9]">
                {tp?.total_xp ?? 0}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#9e93c4]">Debates</div>
              <div className="font-mono-code mt-1 text-2xl font-medium text-[#60a5fa]">
                {tp?.completed_debates_count ?? 0}
              </div>
            </div>
          </div>

          {/* Longitudinal Skill Constellation */}
          <div>
            <p className="mb-3 text-sm text-[#9e93c4]">
              Longitudinal constellation
            </p>
            <div className="flex justify-center lg:justify-start">
              <SkillConstellation axes={axes} size={265} />
            </div>
          </div>
        </section>

        {/* Right Column: Achievements Grid + Career Qualifications + Journal Link */}
        <section className="space-y-10">
          <div className="border-t border-[#f3eee6]/16 pt-5 lg:border-t-0 lg:pt-0">
            <p className="text-sm text-[#9e93c4]">Achievements</p>
            {unlockedAchievements.length > 0 ? (
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {unlockedAchievements.map((ach) => (
                  <div
                    key={ach.code}
                    className="grid content-start gap-1.5 rounded border border-[#f3eee6]/18 p-4"
                  >
                    <b className="font-display text-[21px] leading-tight font-medium text-[#f3eee6]">
                      {ach.name}
                    </b>
                    <span className="text-xs capitalize text-[#e879f9]">
                      {ach.rarity.replace('_', ' ')}
                    </span>
                    <span className="text-xs leading-relaxed text-[#cdc5e8]">
                      {ach.public_description}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-4 rounded border border-dashed border-[#f3eee6]/20 p-5">
                <p className="font-display text-xl text-[#cdc5e8]">
                  None unlocked yet
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#9e93c4]">
                  Rare achievements unlock organically as you sustain rigorous,
                  balanced reasoning across sessions.
                </p>
              </div>
            )}

            {hiddenRemaining > 0 && (
              <p className="mt-4 text-xs text-[#9e93c4]">
                {hiddenRemaining} more to discover
              </p>
            )}
          </div>

          {nonZeroQualifications.length > 0 && (
            <div className="border-t border-[#f3eee6]/16 pt-5">
              <p className="text-sm text-[#9e93c4]">Career move distribution</p>
              <div className="mt-3.5 flex flex-wrap gap-2">
                {nonZeroQualifications.map((q) => (
                  <QualificationBadge
                    key={q}
                    qualification={q}
                    count={tp?.qualification_counts_json?.[q] ?? 0}
                    size="sm"
                  />
                ))}
              </div>
            </div>
          )}

          <div className="border-t border-[#f3eee6]/16 pt-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-[#f3eee6]">
                  Session history
                </p>
                <p className="mt-0.5 text-xs text-[#9e93c4]">
                  Review past Thinking Reports or resume paused debates.
                </p>
              </div>
              <Link to="/journal" className="btn-editorial-outline shrink-0">
                Open Journal
              </Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
