// =============================================================================
// src/pages/ProfilePage.tsx — Editorial Thinking Profile (/profile)
// - Flipped hero hierarchy: `@handle` in Cormorant Garamond as hero
// - 3 motivating stat cards (exact XP curve from `shared/config/scoring_config_v1`)
// - Cohesive uppercase editorial section headers across all 4 sections
// - Crisp scannable "How you think" rows, clean 0–4 Observed Dimensions with
//   tier pills + 4-segment meter + integer-clean scores, upgraded Achievement
//   cards with rarity pills, and scaled-up Career Move Distribution badges.
// =============================================================================

import {
  AlertTriangle,
  ArrowRight,
  Award,
  RotateCcw,
  Settings as Gear,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { xpRequiredForLevel } from '../../shared/config/scoring_config_v1.js';
import {
  ARGUMENT_QUALIFICATIONS,
  SKILL_DIMENSIONS,
  type SkillBand,
  type SkillDimension,
} from '../../shared/types/domain.js';
import { OriginMenu, useSpatialNav } from '../components/SpatialMotion.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { apiClient, apiSwrCache, isAbortError } from '../lib/api/client.js';
import type {
  MeResponse,
  ThinkingProfileView,
  UnlockedAchievementItem,
} from '../lib/api/types.js';
import {
  ACHIEVEMENT_RARITY_PILL_CLASSES,
  formatDimensionScore,
  SKILL_BAND_PILL_CLASSES,
} from '../lib/formatScore.js';
import {
  QUALIFICATION_BAR_COLORS,
  QualificationBadge,
} from '../visuals/QualificationBadge.js';

const TOTAL_ACHIEVEMENTS_CATALOG = 9;

interface InsightRow {
  readonly kind: 'strength' | 'consistent' | 'focus';
  readonly tag: string;
  readonly text: string;
}

const SectionHeader: React.FC<{
  title: string;
  right?: React.ReactNode;
}> = ({ title, right }) => (
  <div className="flex items-baseline justify-between gap-4 border-b border-[#f3eee6]/14 pb-2.5">
    <h2 className="text-[11px] font-medium tracking-[0.14em] text-[#f3eee6]/75 uppercase">
      {title}
    </h2>
    {right && <div className="shrink-0 text-xs text-[#9e93c4]">{right}</div>}
  </div>
);

export const ProfilePage: React.FC = () => {
  const { t, formatRelativeDate } = useI18n();
  const { navigateFromCard } = useSpatialNav();
  const cachedMe = apiSwrCache.peek<MeResponse>('me');

  const [me, setMe] = useState<MeResponse | null>(() => cachedMe?.data ?? null);
  const [loading, setLoading] = useState<boolean>(() => !cachedMe?.data);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeAchievement, setActiveAchievement] =
    useState<UnlockedAchievementItem | null>(null);
  const achAnchorRef = useRef<HTMLButtonElement | null>(null);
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
          err instanceof Error ? err.message : t.profile.loadErrorFallback,
        );
      } finally {
        if (!options?.signal?.aborted && loadRunRef.current === runId) {
          setLoading(false);
        }
      }
    },
    [t.profile.loadErrorFallback],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadData({ signal: controller.signal });
    return () => controller.abort();
  }, [loadData]);

  const deriveObservedTendencies = (
    tp: ThinkingProfileView | null,
  ): InsightRow[] => {
    if (!tp || tp.completed_debates_count === 0) return [];
    const scored: Array<[SkillDimension, number]> = [];
    for (const dim of SKILL_DIMENSIONS) {
      const val = tp[`${dim}_avg`];
      if (typeof val === 'number') scored.push([dim, val]);
    }
    if (scored.length === 0) return [];

    scored.sort((a, b) => b[1] - a[1]);
    const rows: InsightRow[] = [];
    const strongest = scored[0]!;
    rows.push({
      kind: 'strength',
      tag: t.profile.insightTagStrength,
      text: t.skillDimensions[strongest[0]].strong,
    });

    if (scored.length >= 2 && scored[1]![1] >= 2.2) {
      rows.push({
        kind: 'consistent',
        tag: t.profile.insightTagConsistent,
        text: t.skillDimensions[scored[1]![0]].strong,
      });
    }

    const weakest = scored[scored.length - 1]!;
    if (weakest[0] !== strongest[0]) {
      rows.push({
        kind: 'focus',
        tag: t.profile.insightTagFocus,
        text: t.skillDimensions[weakest[0]].growth,
      });
    }
    return rows;
  };

  const tp = me?.thinking_profile ?? null;
  const tendencies = deriveObservedTendencies(tp);
  const dimensionRows = SKILL_DIMENSIONS.map((dim) => {
    const raw = tp?.[`${dim}_avg`] ?? null;
    const band =
      raw !== null
        ? (Math.max(0, Math.min(4, Math.round(raw))) as SkillBand)
        : null;
    return {
      key: dim,
      label: t.skillDimensions[dim].label,
      raw,
      band,
      bandLabel:
        band !== null ? t.skillBands[band] : t.profile.notYetObserved,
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
  const totalCareerMoves = nonZeroQualifications.reduce(
    (sum, q) => sum + (tp?.qualification_counts_json?.[q] ?? 0),
    0,
  );

  // Exact backend XP curve from shared/config/scoring_config_v1.ts
  const currentLevel = tp?.level ?? 1;
  const totalXp = tp?.total_xp ?? 0;
  const completedCount = tp?.completed_debates_count ?? 0;
  const weeklyDone = tp?.weekly_sessions_completed ?? 0;
  const weeklyGoal = me?.profile.weekly_goal ?? 3;

  const currentLevelFloorXp = xpRequiredForLevel(currentLevel);
  const nextLevelThresholdXp = xpRequiredForLevel(currentLevel + 1);
  const levelSpanXp = Math.max(1, nextLevelThresholdXp - currentLevelFloorXp);
  const inLevelXp = Math.max(0, totalXp - currentLevelFloorXp);
  const levelProgressPct = Math.max(
    0,
    Math.min(100, Math.round((inLevelXp / levelSpanXp) * 100)),
  );
  const xpToNext = Math.max(0, nextLevelThresholdXp - totalXp);

  const heroIdentity = me?.profile.handle
    ? `@${me.profile.handle}`
    : me?.profile.display_name || t.profile.title;

  if (loading && !me) {
    return (
      <div
        className="mx-auto max-w-[1080px] animate-pulse space-y-8 px-6 py-8 sm:px-10"
        aria-label={t.profile.loadingAria}
      >
        <div className="h-12 w-52 rounded bg-[#f3eee6]/14" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="h-28 rounded-[16px] bg-[#f3eee6]/10" />
          <div className="h-28 rounded-[16px] bg-[#f3eee6]/10" />
          <div className="h-28 rounded-[16px] bg-[#f3eee6]/10" />
        </div>
        <div className="grid gap-12 lg:grid-cols-2">
          <div className="space-y-4">
            <div className="h-6 w-full rounded bg-[#f3eee6]/12" />
            <div className="h-6 w-4/5 rounded bg-[#f3eee6]/10" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="h-28 rounded-[12px] bg-[#f3eee6]/10" />
            <div className="h-28 rounded-[12px] bg-[#f3eee6]/10" />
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
          {t.profile.loadErrorTitle}
        </h2>
        <p className="mt-2 text-sm text-[#cdc5e8]">{loadError}</p>
        <button
          type="button"
          onClick={() => void loadData({ forceRefresh: true })}
          className="btn-ivory mt-6 h-11 px-6 text-sm"
        >
          <RotateCcw className="h-4 w-4" />
          {t.profile.retry}
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1080px] px-6 py-7 sm:px-10 lg:py-12">
      {/* 1. Flipped Hero Hierarchy (`@handle` is the hero) */}
      <header className="flex items-end justify-between gap-4 pb-8">
        <div className="min-w-0">
          <p className="text-[11px] font-medium tracking-[0.16em] text-[#9e93c4] uppercase">
            {t.profile.title}
          </p>
          <h1 className="font-display mt-1 truncate text-[clamp(36px,5.5vw,52px)] leading-[1.06] font-normal tracking-[-0.025em] text-[#f3eee6]">
            {heroIdentity}
          </h1>
        </div>
        <button
          type="button"
          data-spatial-id="profile-settings-trigger"
          aria-label={t.profile.settingsAria}
          onClick={(e) =>
            navigateFromCard('/settings', {
              spatialId: 'profile-settings-trigger',
              element: e.currentTarget,
              title: t.settings.title,
            })
          }
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[#f3eee6]/14 text-[#f3eee6] transition hover:border-[#f3eee6]/35 hover:bg-[#f3eee6]/8 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3eee6]"
        >
          <Gear size={20} strokeWidth={1.6} />
        </button>
      </header>

      {loadError && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#fb7185]/45 bg-[#ef233c]/16 px-4 py-3 text-xs text-rose-100">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadData({ forceRefresh: true })}
            className="underline underline-offset-4 hover:text-white cursor-pointer"
          >
            {t.profile.retry}
          </button>
        </div>
      )}

      {/* 2. Promoted 3 Motivating Stat Cards (real XP curve + real session metrics) */}
      <section className="mb-10 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {/* Level Card with exact XP progress track */}
        <div className="rounded-[16px] border border-[#f3eee6]/14 bg-[#f3eee6]/[0.035] p-5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] font-medium tracking-[0.12em] text-[#9e93c4] uppercase">
              {t.profile.level}
            </span>
            <span className="font-mono-code text-[11px] tabular-nums text-[#cdc5e8]">
              {levelProgressPct}%
            </span>
          </div>
          <div className="font-mono-code mt-2 text-3xl font-semibold tabular-nums text-[#f3eee6]">
            {currentLevel}
          </div>
          <div
            className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#f3eee6]/12"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={levelProgressPct}
            aria-label={t.profile.xpToNextLevel(xpToNext, currentLevel + 1)}
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#2f7bff] via-[#a855f7] to-[#e879f9] transition-all duration-500"
              style={{ width: `${Math.max(4, levelProgressPct)}%` }}
            />
          </div>
          <p className="mt-2 font-mono-code text-[11px] tabular-nums text-[#9e93c4]">
            {t.profile.xpToNextLevel(xpToNext, currentLevel + 1)}
          </p>
        </div>

        {/* Total XP Card */}
        <div className="rounded-[16px] border border-[#f3eee6]/14 bg-[#f3eee6]/[0.035] p-5">
          <div className="text-[11px] font-medium tracking-[0.12em] text-[#9e93c4] uppercase">
            {t.profile.totalXp}
          </div>
          <div className="font-mono-code mt-2 text-3xl font-semibold tabular-nums text-[#e879f9]">
            {totalXp}
          </div>
          <p className="mt-4 text-xs text-[#9e93c4]">
            {t.profile.earnedAcrossSessions(completedCount)}
          </p>
        </div>

        {/* Debates Card */}
        <div className="rounded-[16px] border border-[#f3eee6]/14 bg-[#f3eee6]/[0.035] p-5">
          <div className="text-[11px] font-medium tracking-[0.12em] text-[#9e93c4] uppercase">
            {t.profile.debates}
          </div>
          <div className="font-mono-code mt-2 text-3xl font-semibold tabular-nums text-[#60a5fa]">
            {completedCount}
          </div>
          <p className="mt-4 font-mono-code text-xs tabular-nums text-[#9e93c4]">
            {t.profile.weeklyProgressShort(weeklyDone, weeklyGoal)}
          </p>
        </div>
      </section>

      {/* Asymmetric 2-Column Editorial Layout */}
      <div className="grid gap-12 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-16">
        {/* Left Column: Calm "How you think" + Sleek "Observed dimensions" */}
        <section className="space-y-10 lg:self-start">
          {/* How You Think */}
          <div>
            <SectionHeader
              title={t.profile.howYouThink}
              right={
                completedCount > 0
                  ? t.profile.basedOnSessions(completedCount)
                  : undefined
              }
            />

            {tendencies.length > 0 ? (
              <ul className="mt-1 divide-y divide-[#f3eee6]/12">
                {tendencies.map((item) => {
                  const dotColor =
                    item.kind === 'focus'
                      ? 'bg-[#e879f9]'
                      : item.kind === 'strength'
                        ? 'bg-[#60a5fa]'
                        : 'bg-[#f3eee6]/70';
                  return (
                    <li
                      key={`${item.kind}-${item.text}`}
                      className="flex flex-col gap-1.5 py-4 sm:flex-row sm:items-baseline sm:gap-4"
                    >
                      <span className="inline-flex w-28 shrink-0 items-center gap-2 text-[11px] font-medium tracking-[0.08em] text-[#9e93c4] uppercase">
                        <span
                          aria-hidden="true"
                          className={`h-1.5 w-1.5 rounded-full ${dotColor}`}
                        />
                        {item.tag}
                      </span>
                      <p className="text-[16px] leading-snug text-[#f3eee6]">
                        {item.text}
                      </p>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="mt-4">
                <p className="text-[16px] leading-relaxed text-[#cdc5e8]">
                  {t.profile.emptyTendencies}
                </p>
                <Link
                  to="/debate"
                  className="mt-4 inline-flex items-center gap-1.5 text-sm text-[#f3eee6] underline underline-offset-4 hover:opacity-85"
                >
                  {t.profile.startTodaysQuestion}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            )}
          </div>

          {/* Observed Dimensions (no inline descriptions; tier pill + 4-segment meter + clean score) */}
          <div>
            <SectionHeader
              title={t.profile.observedDimensions}
              right={
                <Link
                  to="/settings#scoring-guide"
                  className="inline-flex items-center gap-1 text-[#cdc5e8] transition hover:text-[#f3eee6]"
                >
                  <span>{t.profile.howScoringWorks}</span>
                  <ArrowRight className="h-3 w-3" />
                </Link>
              }
            />
            <ul className="divide-y divide-[#f3eee6]/12">
              {dimensionRows.map((row) => {
                const filledSegments =
                  row.raw !== null
                    ? Math.max(0, Math.min(4, Math.round(row.raw)))
                    : 0;
                const pillStyle =
                  row.band !== null
                    ? SKILL_BAND_PILL_CLASSES[row.band]
                    : SKILL_BAND_PILL_CLASSES[0];

                return (
                  <li
                    key={row.key}
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                  >
                    <span className="text-[15px] font-medium text-[#f3eee6]">
                      {row.label}
                    </span>

                    <div className="flex items-center gap-3">
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium tracking-[0.08em] uppercase ${pillStyle}`}
                      >
                        {row.bandLabel}
                      </span>

                      {/* 4-segment mini hairline meter */}
                      <div
                        className="hidden items-center gap-1 sm:flex"
                        aria-hidden="true"
                      >
                        {[1, 2, 3, 4].map((seg) => (
                          <span
                            key={seg}
                            className={`h-1 w-3 rounded-full transition-colors ${
                              seg <= filledSegments
                                ? 'bg-[#f3eee6]/85'
                                : 'bg-[#f3eee6]/16'
                            }`}
                          />
                        ))}
                      </div>

                      <div className="w-10 text-right font-mono-code tabular-nums">
                        {row.raw !== null ? (
                          <>
                            <span className="text-sm font-semibold text-[#f3eee6]">
                              {formatDimensionScore(row.raw)}
                            </span>
                            <span className="text-xs text-[#f3eee6]/45">
                              /4
                            </span>
                          </>
                        ) : (
                          <span className="text-xs text-[#9e93c4]">—</span>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        {/* Right Column: Achievements + Scaled Career Move Distribution + Journal */}
        <section className="space-y-10">
          {/* Achievements */}
          <div>
            <SectionHeader
              title={t.profile.achievements}
              right={t.profile.unlockedRatio(
                unlockedAchievements.length,
                TOTAL_ACHIEVEMENTS_CATALOG,
              )}
            />

            {unlockedAchievements.length > 0 ? (
              <div className="mt-4 grid grid-cols-1 gap-3">
                {unlockedAchievements.map((ach) => {
                  const localized = t.achievements[ach.code];
                  const rarityPill =
                    ACHIEVEMENT_RARITY_PILL_CLASSES[ach.rarity] ??
                    ACHIEVEMENT_RARITY_PILL_CLASSES.common;
                  return (
                    <button
                      key={ach.code}
                      type="button"
                      onClick={(e) => {
                        achAnchorRef.current = e.currentTarget;
                        setActiveAchievement((curr) =>
                          curr?.code === ach.code ? null : ach,
                        );
                      }}
                      className="group grid content-start gap-2 rounded-[12px] border border-[#f3eee6]/16 bg-[#f3eee6]/[0.025] p-4 text-left transition hover:border-[#e879f9]/50 hover:bg-[#f3eee6]/[0.05] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3eee6]"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <b className="font-display text-2xl leading-tight font-medium text-[#f3eee6]">
                          {localized?.name ?? ach.name}
                        </b>
                        <span
                          className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-1 text-[10.5px] font-semibold tracking-[0.1em] uppercase ${rarityPill}`}
                        >
                          {t.rarities[ach.rarity] ??
                            ach.rarity.replace('_', ' ')}
                        </span>
                      </div>
                      <span className="text-sm leading-relaxed text-[#f3eee6]/75">
                        {localized?.description ?? ach.public_description}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="mt-4 rounded-[12px] border border-dashed border-[#f3eee6]/20 p-5">
                <p className="font-display text-xl text-[#cdc5e8]">
                  {t.profile.noneUnlockedTitle}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#9e93c4]">
                  {t.profile.noneUnlockedDesc}
                </p>
              </div>
            )}

            {hiddenRemaining > 0 && (
              <div className="mt-3 rounded-[10px] border border-dashed border-[#f3eee6]/16 px-4 py-2.5 text-xs text-[#9e93c4]">
                {t.profile.moreToDiscover(hiddenRemaining)}
              </div>
            )}
          </div>

          {/* Scaled-Up Career Move Distribution */}
          {nonZeroQualifications.length > 0 && (
            <div>
              <SectionHeader
                title={t.profile.careerMoves}
                right={t.profile.totalMovesCount(totalCareerMoves)}
              />
              <div className="mt-4 flex flex-wrap gap-3 sm:gap-4">
                {nonZeroQualifications.map((q) => (
                  <QualificationBadge
                    key={q}
                    qualification={q}
                    count={tp?.qualification_counts_json?.[q] ?? 0}
                    size="lg"
                  />
                ))}
              </div>
              {totalCareerMoves > 0 && (
                <div
                  className="mt-4 flex h-1.5 w-full overflow-hidden rounded-full bg-[#f3eee6]/10"
                  aria-hidden="true"
                >
                  {nonZeroQualifications.map((q) => {
                    const count = tp?.qualification_counts_json?.[q] ?? 0;
                    const pct = (count / totalCareerMoves) * 100;
                    return (
                      <div
                        key={q}
                        style={{
                          width: `${pct}%`,
                          backgroundColor: QUALIFICATION_BAR_COLORS[q],
                        }}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Session History */}
          <div className="border-t border-[#f3eee6]/14 pt-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-[#f3eee6]">
                  {t.profile.sessionHistoryTitle}
                </p>
                <p className="mt-0.5 text-xs text-[#9e93c4]">
                  {t.profile.sessionHistoryDesc}
                </p>
              </div>
              <button
                type="button"
                data-spatial-id="profile-journal-trigger"
                onClick={(e) =>
                  navigateFromCard('/journal', {
                    spatialId: 'profile-journal-trigger',
                    element: e.currentTarget,
                    title: t.journal.title,
                  })
                }
                className="btn-editorial-outline shrink-0"
              >
                {t.profile.openJournal}
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Button-Anchored Achievement Detail Popover */}
      <OriginMenu
        open={Boolean(activeAchievement)}
        onClose={() => setActiveAchievement(null)}
        anchorRef={achAnchorRef}
        align="start"
        side="bottom"
        role="dialog"
        widthClass="w-72"
        ariaLabel={
          activeAchievement
            ? (t.achievements[activeAchievement.code]?.name ??
              activeAchievement.name)
            : t.profile.achievements
        }
        className="p-4"
      >
        {activeAchievement && (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs text-[#e879f9]">
              <Award className="h-4 w-4 shrink-0" />
              <span>
                {t.rarities[activeAchievement.rarity] ??
                  activeAchievement.rarity}
              </span>
              {activeAchievement.unlocked_at && (
                <>
                  <span className="text-[#f3eee6]/25">·</span>
                  <span className="text-[#9e93c4]">
                    {formatRelativeDate(activeAchievement.unlocked_at)}
                  </span>
                </>
              )}
            </div>
            <div className="font-display text-2xl leading-tight text-[#f3eee6]">
              {t.achievements[activeAchievement.code]?.name ??
                activeAchievement.name}
            </div>
            <p className="text-xs leading-relaxed text-[#cdc5e8]">
              {t.achievements[activeAchievement.code]?.description ??
                activeAchievement.public_description}
            </p>
          </div>
        )}
      </OriginMenu>
    </div>
  );
};
