// =============================================================================
// src/pages/HomePage.tsx — Calm Editorial Routing Hub
// Orients the user, shows honest weekly rhythm + single compact "Resume your
// active session" banner, and routes via card-to-page spatial morphs to
// Debate (/debate), Journal (/journal), Profile (/profile), Community (/community).
// =============================================================================

import { ArrowRight } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { DebateStatus } from '../../shared/types/domain.js';
import { useSpatialNav } from '../components/SpatialMotion.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { apiClient, apiSwrCache, isAbortError } from '../lib/api/client.js';
import type { DebateSummaryItem, MeResponse } from '../lib/api/types.js';

const ACTIVE_STATUSES = new Set<DebateStatus>([
  'INTRO',
  'ROUND_1',
  'SWITCH',
  'ROUND_2',
  'STEELMAN',
  'EVALUATING',
]);

export const HomePage: React.FC = () => {
  const { locale, t } = useI18n();
  const { navigateFromCard } = useSpatialNav();

  const cachedMe = apiSwrCache.peek<MeResponse>('me');
  const cachedDebates = apiSwrCache.peek<{ debates: readonly DebateSummaryItem[] }>(
    `debates:20:0:${locale}`,
  );

  const [me, setMe] = useState<MeResponse | null>(() => cachedMe?.data ?? null);
  const [debates, setDebates] = useState<readonly DebateSummaryItem[]>(
    () => cachedDebates?.data.debates ?? [],
  );
  const [error, setError] = useState<string | null>(null);
  const loadRunRef = useRef(0);

  const loadHub = useCallback(
    async (options?: { signal?: AbortSignal; forceRefresh?: boolean }) => {
      const runId = ++loadRunRef.current;
      setError(null);
      try {
        const [meRes, debatesRes] = await Promise.all([
          apiClient.getMe({
            signal: options?.signal,
            forceRefresh: options?.forceRefresh,
          }),
          apiClient
            .listDebates(20, 0, {
              signal: options?.signal,
              forceRefresh: options?.forceRefresh,
              locale,
            })
            .catch(() => ({ debates: [] as readonly DebateSummaryItem[] })),
        ]);
        if (options?.signal?.aborted || loadRunRef.current !== runId) return;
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
        setError(err instanceof Error ? err.message : t.home.loadError);
      }
    },
    [locale, t.home.loadError],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadHub({ signal: controller.signal });
    return () => controller.abort();
  }, [loadHub]);

  const activeSession =
    debates.find((d) => ACTIVE_STATUSES.has(d.status)) ?? null;
  const weeklyGoal = me?.profile.weekly_goal ?? 3;
  const weeklyDone = me?.thinking_profile?.weekly_sessions_completed ?? 0;
  const rhythmWeeks = me?.thinking_profile?.current_rhythm_weeks ?? 0;
  const completedCount = me?.thinking_profile?.completed_debates_count ?? 0;

  const hubRoutes = [
    { to: '/debate', spatialId: 'hub-route-debate', ...t.home.routes.debate },
    { to: '/journal', spatialId: 'hub-route-journal', ...t.home.routes.journal },
    { to: '/profile', spatialId: 'hub-route-profile', ...t.home.routes.profile },
    {
      to: '/community',
      spatialId: 'hub-route-community',
      ...t.home.routes.community,
    },
  ] as const;

  return (
    <div className="mx-auto max-w-[1040px] px-6 py-7 sm:px-10 lg:py-12">
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-4 pb-8 lg:pb-14">
        <span className="font-mono-code text-xs tracking-[0.2em] text-[#9e93c4] uppercase">
          {t.home.eyebrow}
        </span>
        <span className="text-sm text-[#cdc5e8]">
          {t.home.weekProgress(weeklyDone, weeklyGoal)}
          {rhythmWeeks > 0 ? t.home.rhythmSuffix(rhythmWeeks) : ''}
        </span>
      </header>

      {/* Non-blocking error notice if stats refresh fails */}
      {error && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded border border-[#fb7185]/40 bg-[#ef233c]/14 px-4 py-2.5 text-xs text-rose-100">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadHub({ forceRefresh: true })}
            className="underline underline-offset-4 hover:text-white cursor-pointer"
          >
            {t.home.retry}
          </button>
        </div>
      )}

      {/* Editorial Orientation Hero */}
      <section className="max-w-2xl">
        <h1 className="font-display text-[clamp(2.45rem,5.5vw,4.3rem)] leading-[1.05] font-normal tracking-[-0.025em] text-[#f3eee6]">
          {t.home.headline}
        </h1>
        <p className="mt-4 text-[16px] leading-relaxed text-[#cdc5e8]">
          {t.home.subtitle}
        </p>

        {/* Compact Honest Stats Strip (weekly progress already shown in top-right header) */}
        <div className="mt-5 text-xs text-[#9e93c4]">
          <strong className="font-mono-code font-medium text-[#f3eee6]">
            {completedCount}
          </strong>{' '}
          {t.home.completedSessions(completedCount)}
        </div>

        {/* Calm Dark-Tinted Active Session Resume Card (concentric R=16, b=1, p=16 -> 8px CTA) */}
        {activeSession && (
          <div
            data-spatial-id={`home-active-${activeSession.id}`}
            className="mt-7 flex max-w-xl flex-wrap items-center justify-between gap-4 rounded-[16px] border border-[#f3eee6]/14 bg-[#f3eee6]/[0.035] p-4"
          >
            <div className="min-w-0 flex-1">
              <div className="font-mono-code text-[11px] tracking-[0.14em] text-[#9e93c4] uppercase">
                {t.home.stageLabels[activeSession.status] ??
                  activeSession.status}
              </div>
              <div className="mt-1 truncate text-[15px] font-medium text-[#f3eee6]">
                {activeSession.topic_title ?? t.home.resumeActive}
              </div>
            </div>
            <button
              type="button"
              onClick={(e) =>
                navigateFromCard(`/debates/${activeSession.id}`, {
                  spatialId: `home-active-${activeSession.id}`,
                  element: e.currentTarget.closest<HTMLElement>('[data-spatial-id]'),
                  title: activeSession.topic_title ?? undefined,
                })
              }
              className="btn-ivory h-10 shrink-0 px-4 text-xs"
            >
              <span>{t.debate.resume}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </button>
          </div>
        )}
      </section>

      {/* Editorial Routing Directory (Card-to-Page Spatial Morphs) */}
      <section
        className="mt-12 border-t border-[#f3eee6]/16"
        aria-label={t.home.hubAria}
      >
        <ul className="divide-y divide-[#f3eee6]/16 border-b border-[#f3eee6]/16">
          {hubRoutes.map((item) => (
            <li key={item.to}>
              <button
                type="button"
                data-spatial-id={item.spatialId}
                onClick={(e) =>
                  navigateFromCard(item.to, {
                    spatialId: item.spatialId,
                    element: e.currentTarget,
                    title: item.title,
                  })
                }
                className="group flex w-full items-center justify-between gap-6 py-5 text-left transition hover:bg-[#f3eee6]/[0.03] sm:px-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3eee6]"
              >
                <div className="min-w-0">
                  <div className="font-mono-code text-[11px] tracking-[0.16em] text-[#9e93c4] uppercase">
                    {item.eyebrow}
                  </div>
                  <div className="font-display mt-0.5 text-[28px] leading-tight font-normal text-[#f3eee6] group-hover:underline group-hover:underline-offset-4">
                    {item.title}
                  </div>
                  <p className="mt-1 text-sm text-[#cdc5e8]">
                    {item.description}
                  </p>
                </div>
                <ArrowRight className="h-5 w-5 shrink-0 text-[#cdc5e8] transition-transform group-hover:translate-x-1 group-hover:text-[#f3eee6]" />
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* Subtle Editorial Epigraph */}
      <figure className="mt-12 max-w-lg">
        <blockquote className="font-display text-[22px] leading-[1.35] italic text-[#f3eee6]/85">
          {t.home.quoteText}
        </blockquote>
        <figcaption className="mt-2 text-xs text-[#9e93c4]">
          {t.home.quoteAuthor} <cite>{t.home.quoteSource}</cite>
        </figcaption>
      </figure>
    </div>
  );
};
