// =============================================================================
// src/pages/SettingsPage.tsx — Editorial Settings & Privacy (/settings)
// Language selector (`English`, `Oʻzbek (lotin)`), spatial Back morph to
// /profile, real backend preferences, protected Writing Desk preferences,
// JSON export, Sign Out, and button-anchored OriginMenu Account Deletion.
// =============================================================================

import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Download,
  LogOut,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  ARGUMENT_QUALIFICATIONS,
  SKILL_DIMENSIONS,
  type SkillBand,
} from '../../shared/types/domain.js';
import { OriginMenu, useSpatialNav } from '../components/SpatialMotion.js';
import { Button } from '../components/ui/primitives.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { PUBLIC_LOCALES } from '../i18n/types.js';
import { apiClient, apiSwrCache, isAbortError } from '../lib/api/client.js';
import type { MeResponse } from '../lib/api/types.js';
import { SKILL_BAND_PILL_CLASSES } from '../lib/formatScore.js';
import { PILL_TRANSITION, SPATIAL_DURATIONS } from '../lib/spatialNav.js';
import { QualificationBadge } from '../visuals/QualificationBadge.js';
import {
  loadComposerPrefs,
  saveComposerMode,
  saveSoundProfile,
  saveSoundVolume,
  type ComposerMode,
  type TypewriterSoundProfile,
} from '../visuals/typewriter/composerPrefs.js';
import { typewriterAudio } from '../visuals/typewriter/typewriterAudio.js';

export interface SettingsPageProps {
  onAccountDeleted: () => void;
  onSignOut: () => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  onAccountDeleted,
  onSignOut,
}) => {
  const { locale, setLocale, t } = useI18n();
  const location = useLocation();
  const { navigateBackToCard } = useSpatialNav();
  const prefersReduced = useReducedMotion();
  const cachedMe = apiSwrCache.peek<MeResponse>('me');

  const [scoringGuideOpen, setScoringGuideOpen] = useState<boolean>(
    () => location.hash === '#scoring-guide',
  );
  const scoringGuideRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (location.hash !== '#scoring-guide') return;
    setScoringGuideOpen(true);
    const raf = window.requestAnimationFrame(() => {
      scoringGuideRef.current?.scrollIntoView({
        behavior: prefersReduced ? 'auto' : 'smooth',
        block: 'start',
      });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [location.hash, prefersReduced]);

  const [handle, setHandle] = useState(() => cachedMe?.data.profile.handle ?? '');
  const [timezone, setTimezone] = useState(
    () => cachedMe?.data.profile.timezone ?? 'UTC',
  );
  const [weeklyGoal, setWeeklyGoal] = useState(
    () => cachedMe?.data.profile.weekly_goal ?? 3,
  );
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefMessage, setPrefMessage] = useState<string | null>(null);
  const [prefError, setPrefError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [composerPrefs, setComposerPrefs] = useState(loadComposerPrefs);
  const deleteBtnRef = useRef<HTMLButtonElement | null>(null);
  const loadRunRef = useRef(0);

  const loadPrefs = useCallback(async (signal?: AbortSignal) => {
    const runId = ++loadRunRef.current;
    try {
      const meRes = await apiClient.getMe({ signal });
      if (signal?.aborted || loadRunRef.current !== runId) return;
      setHandle(meRes.profile.handle ?? '');
      setTimezone(meRes.profile.timezone);
      setWeeklyGoal(meRes.profile.weekly_goal);
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) return;
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadPrefs(controller.signal);
    return () => controller.abort();
  }, [loadPrefs]);

  const handleComposerModePref = (mode: ComposerMode) => {
    saveComposerMode(mode);
    setComposerPrefs((prev) => ({ ...prev, mode }));
  };

  const handleSoundProfilePref = (soundProfile: TypewriterSoundProfile) => {
    saveSoundProfile(soundProfile);
    setComposerPrefs((prev) => ({ ...prev, soundProfile }));
    if (soundProfile !== 'muted') {
      typewriterAudio.playProfilePreview(soundProfile, composerPrefs.volume);
    }
  };

  const handleSoundVolumePref = (volume: number) => {
    saveSoundVolume(volume);
    setComposerPrefs((prev) => ({ ...prev, volume }));
  };

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrefs(true);
    setPrefMessage(null);
    setPrefError(null);
    try {
      const clampedGoal = Math.max(
        1,
        Math.min(7, Math.round(Number.isFinite(weeklyGoal) ? weeklyGoal : 3)),
      );
      setWeeklyGoal(clampedGoal);
      await apiClient.updatePreferences({
        handle: handle.trim() || undefined,
        timezone: timezone.trim() || 'UTC',
        weekly_goal: clampedGoal,
        locale,
      });
      setPrefMessage(t.settings.prefsSaved);
      await apiClient.getMe({ forceRefresh: true });
    } catch (err) {
      setPrefError(
        err instanceof Error ? err.message : t.settings.prefsSaveError,
      );
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    setActionError(null);
    try {
      const data = await apiClient.exportMyData();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tafakkur-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : t.settings.exportError,
      );
    } finally {
      setExporting(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    setActionError(null);
    try {
      await apiClient.deleteAccount();
      setDeleteOpen(false);
      onAccountDeleted();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : t.settings.deleteError,
      );
    } finally {
      setDeleting(false);
    }
  };

  const pillTransition = prefersReduced
    ? { duration: SPATIAL_DURATIONS.reducedSec }
    : PILL_TRANSITION;

  const soundLabels: Record<TypewriterSoundProfile, string> = {
    classic: t.settings.soundClassic,
    soft: t.settings.soundSoft,
    muted: t.settings.soundMuted,
  };

  return (
    <div className="mx-auto max-w-[680px] px-6 py-7 sm:px-10 lg:py-12">
      <header className="pb-4">
        <button
          type="button"
          onClick={() =>
            navigateBackToCard('/profile', {
              spatialId: 'profile-settings-trigger',
              title: t.settings.title,
            })
          }
          className="inline-flex items-center gap-1 py-2 text-sm text-[#cdc5e8] transition hover:text-[#f3eee6] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f3eee6]"
        >
          <ChevronLeft size={20} strokeWidth={1.6} />
          <span>{t.settings.backToProfile}</span>
        </button>
        <h1 className="font-display mt-3 text-4xl font-normal tracking-[-0.02em] text-[#f3eee6] sm:text-5xl">
          {t.settings.title}
        </h1>
      </header>

      {/* Section 0: Language & Script */}
      <section className="mt-8 border-t border-[#f3eee6]/16 pt-6">
        <p className="text-sm text-[#9e93c4]">{t.settings.languageSection}</p>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#cdc5e8]">
          {t.settings.languageDescription}
        </p>

        <div
          className="mt-4 grid max-w-xl gap-3 sm:grid-cols-2"
          role="radiogroup"
          aria-label={t.settings.languageSection}
        >
          {PUBLIC_LOCALES.map((loc) => {
            const selected = locale === loc;
            return (
              <button
                key={loc}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setLocale(loc)}
                className={`relative flex items-center justify-between gap-3 rounded-[10px] border px-4 py-3.5 text-left transition cursor-pointer ${
                  selected
                    ? 'border-[#f3eee6] text-[#f3eee6]'
                    : 'border-[#f3eee6]/18 text-[#cdc5e8] hover:border-[#f3eee6]/40'
                }`}
              >
                {selected && (
                  <motion.span
                    layoutId="settings-language-card-bg"
                    transition={pillTransition}
                    className="absolute inset-0 rounded-[9px] bg-[#f3eee6]/10"
                    aria-hidden="true"
                  />
                )}
                <div className="relative z-10 min-w-0">
                  <div className="text-sm font-medium text-[#f3eee6]">
                    {t.app.localeNames[loc]}
                  </div>
                  <div className="mt-0.5 text-xs text-[#9e93c4]">
                    {t.app.localeDescriptions[loc]}
                  </div>
                </div>
                <div className="relative z-10 flex items-center gap-2 shrink-0">
                  <span className="font-mono-code text-[11px] text-[#9e93c4]">
                    {t.app.localeShort[loc]}
                  </span>
                  {selected && <Check className="h-4 w-4 text-[#e879f9]" />}
                </div>
              </button>
            );
          })}
        </div>

        <p className="mt-3 max-w-md text-[11px] leading-relaxed text-[#9e93c4]">
          {t.settings.revisedAlphabetNote}
        </p>
      </section>

      {/* Section 1: Account Preferences */}
      <section className="mt-10 border-t border-[#f3eee6]/16 pt-6">
        <p className="text-sm text-[#9e93c4]">{t.settings.trainingPrefs}</p>
        <form onSubmit={handleSavePrefs} className="mt-5 max-w-md space-y-4">
          <div>
            <label
              htmlFor="pref-handle"
              className="block text-xs text-[#cdc5e8]"
            >
              {t.settings.handleLabel}
            </label>
            <input
              id="pref-handle"
              type="text"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              placeholder={t.settings.handlePlaceholder}
              className="mt-1.5 w-full rounded-[8px] border border-[#f3eee6]/22 bg-[#f3eee6]/[0.06] px-3.5 py-2.5 text-sm text-[#f3eee6] placeholder:text-[#9e93c4]/70 focus:border-[#f3eee6] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="pref-timezone"
              className="block text-xs text-[#cdc5e8]"
            >
              {t.settings.timezoneLabel}
            </label>
            <input
              id="pref-timezone"
              type="text"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="mt-1.5 w-full rounded-[8px] border border-[#f3eee6]/22 bg-[#f3eee6]/[0.06] px-3.5 py-2.5 text-sm text-[#f3eee6] focus:border-[#f3eee6] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="pref-goal" className="block text-xs text-[#cdc5e8]">
              {t.settings.weeklyGoalLabel}
            </label>
            <input
              id="pref-goal"
              type="number"
              min={1}
              max={7}
              value={weeklyGoal}
              onChange={(e) => setWeeklyGoal(Number(e.target.value))}
              className="mt-1.5 w-28 rounded-[8px] border border-[#f3eee6]/22 bg-[#f3eee6]/[0.06] px-3.5 py-2.5 text-sm text-[#f3eee6] focus:border-[#f3eee6] focus:outline-none"
            />
          </div>

          {prefMessage && (
            <p className="text-xs text-emerald-200">{prefMessage}</p>
          )}
          {prefError && <p className="text-xs text-[#fb7185]">{prefError}</p>}

          <button
            type="submit"
            disabled={savingPrefs}
            className="btn-ivory h-11 px-6 text-sm"
          >
            {savingPrefs ? t.settings.saving : t.settings.savePrefs}
          </button>
        </form>
      </section>

      {/* Section 2: Writing Desk & Mechanical Sound (Protected Prefs) */}
      <section className="mt-10 border-t border-[#f3eee6]/16 pt-6">
        <p className="text-sm text-[#9e93c4]">{t.settings.writingDeskSection}</p>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#cdc5e8]">
          {t.settings.writingDeskDesc}
        </p>

        <div className="mt-5 max-w-md space-y-5">
          <div>
            <div className="mb-2 text-xs text-[#cdc5e8]">
              {t.settings.defaultComposerLabel}
            </div>
            <div
              className="grid gap-2.5"
              role="radiogroup"
              aria-label={t.settings.defaultComposerLabel}
            >
              {(
                [
                  [
                    'typewriter',
                    t.settings.composerTypewriterTitle,
                    t.settings.composerTypewriterDesc,
                  ],
                  [
                    'standard',
                    t.settings.composerStandardTitle,
                    t.settings.composerStandardDesc,
                  ],
                ] as const
              ).map(([modeId, title, desc]) => {
                const selected = composerPrefs.mode === modeId;
                return (
                  <button
                    key={modeId}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => handleComposerModePref(modeId)}
                    className={`rounded-[10px] border px-4 py-3.5 text-left transition cursor-pointer ${
                      selected
                        ? 'border-[#f3eee6] bg-[#f3eee6]/10'
                        : 'border-[#f3eee6]/18 hover:border-[#f3eee6]/40'
                    }`}
                  >
                    <div className="text-sm font-medium text-[#f3eee6]">
                      {title}
                    </div>
                    <div className="mt-0.5 text-xs text-[#9e93c4]">{desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-2 text-xs text-[#cdc5e8]">
              {t.settings.soundProfileLabel}
            </div>
            <div
              className="grid grid-cols-3 gap-2"
              role="radiogroup"
              aria-label={t.settings.soundProfileLabel}
            >
              {(['classic', 'soft', 'muted'] as const).map((prof) => {
                const selected = composerPrefs.soundProfile === prof;
                return (
                  <button
                    key={prof}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => handleSoundProfilePref(prof)}
                    className={`rounded-[8px] border py-2.5 text-xs font-medium transition cursor-pointer ${
                      selected
                        ? 'border-[#f3eee6] bg-[#f3eee6] text-[#1d0857]'
                        : 'border-[#f3eee6]/20 text-[#cdc5e8] hover:border-[#f3eee6]/45 hover:text-[#f3eee6]'
                    }`}
                  >
                    {soundLabels[prof]}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs text-[#cdc5e8]">
              <span>{t.settings.volumeLabel}</span>
              <span className="font-mono-code text-[#9e93c4]">
                {Math.round(composerPrefs.volume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={composerPrefs.volume}
              disabled={composerPrefs.soundProfile === 'muted'}
              onChange={(e) => handleSoundVolumePref(Number(e.target.value))}
              className="w-full accent-[#a855f7] disabled:opacity-40 cursor-pointer"
            />
          </div>
        </div>
      </section>

      {/* Section 3: Scoring Guide (#scoring-guide) */}
      <section
        id="scoring-guide"
        ref={scoringGuideRef}
        className="mt-10 scroll-mt-10 border-t border-[#f3eee6]/16 pt-6"
      >
        <button
          type="button"
          aria-expanded={scoringGuideOpen}
          aria-controls="scoring-guide-body"
          onClick={() => setScoringGuideOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-4 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f3eee6]"
        >
          <div>
            <p className="text-sm text-[#9e93c4]">
              {t.settings.scoringGuideSection}
            </p>
            <p className="mt-1 max-w-lg text-xs leading-relaxed text-[#cdc5e8]">
              {t.settings.scoringGuideIntro}
            </p>
          </div>
          {scoringGuideOpen ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-[#9e93c4]" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-[#9e93c4]" />
          )}
        </button>

        {scoringGuideOpen && (
          <div id="scoring-guide-body" className="mt-6 space-y-7">
            <p className="rounded-[10px] border border-[#f3eee6]/14 bg-[#f3eee6]/[0.03] px-4 py-3 text-xs leading-relaxed text-[#cdc5e8]">
              {t.settings.scoringGuideHabitsNote}
            </p>

            {/* The 6 Dimensions */}
            <div>
              <h3 className="text-[11px] font-medium tracking-[0.14em] text-[#9e93c4] uppercase">
                {t.settings.scoringGuideDimensionsHeading}
              </h3>
              <ul className="mt-2.5 divide-y divide-[#f3eee6]/12 border-y border-[#f3eee6]/12">
                {SKILL_DIMENSIONS.map((dim) => (
                  <li
                    key={dim}
                    className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-baseline sm:gap-4"
                  >
                    <span className="w-28 shrink-0 text-sm font-medium text-[#f3eee6]">
                      {t.skillDimensions[dim].label}
                    </span>
                    <span className="text-xs leading-relaxed text-[#cdc5e8]">
                      {t.skillDimensions[dim].note}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Tier Labels (0–4 Scale) */}
            <div>
              <h3 className="text-[11px] font-medium tracking-[0.14em] text-[#9e93c4] uppercase">
                {t.settings.scoringGuideTiersHeading}
              </h3>
              <ul className="mt-2.5 divide-y divide-[#f3eee6]/12 border-y border-[#f3eee6]/12">
                {([4, 3, 2, 1, 0] as const satisfies readonly SkillBand[]).map(
                  (band) => (
                    <li
                      key={band}
                      className="flex flex-col gap-1.5 py-2.5 sm:flex-row sm:items-center sm:gap-4"
                    >
                      <div className="flex w-36 shrink-0 items-center gap-2">
                        <span className="font-mono-code w-4 text-xs font-semibold tabular-nums text-[#f3eee6]">
                          {band}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium tracking-[0.08em] uppercase ${SKILL_BAND_PILL_CLASSES[band]}`}
                        >
                          {t.skillBands[band]}
                        </span>
                      </div>
                      <span className="text-xs leading-relaxed text-[#cdc5e8]">
                        {t.settings.scoringGuideTierDescriptions[band]}
                      </span>
                    </li>
                  ),
                )}
              </ul>
            </div>

            {/* Move Badges */}
            <div>
              <h3 className="text-[11px] font-medium tracking-[0.14em] text-[#9e93c4] uppercase">
                {t.settings.scoringGuideMovesHeading}
              </h3>
              <ul className="mt-2.5 divide-y divide-[#f3eee6]/12 border-y border-[#f3eee6]/12">
                {ARGUMENT_QUALIFICATIONS.map((q) => (
                  <li
                    key={q}
                    className="flex flex-col gap-1.5 py-2.5 sm:flex-row sm:items-center sm:gap-4"
                  >
                    <div className="w-36 shrink-0">
                      <QualificationBadge qualification={q} size="sm" />
                    </div>
                    <span className="text-xs leading-relaxed text-[#cdc5e8]">
                      {t.settings.scoringGuideMoveDescriptions[q]}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </section>

      {/* Section 4: Privacy, Data Control & Sign Out */}
      <section className="mt-10 border-t border-[#f3eee6]/16 pt-6">
        <p className="text-sm text-[#9e93c4]">{t.settings.privacySection}</p>
        <p className="mt-2 max-w-lg text-xs leading-relaxed text-[#cdc5e8]">
          {t.settings.privacyDesc}
        </p>

        {actionError && (
          <p className="mt-3 rounded border border-[#fb7185]/45 bg-[#ef233c]/16 px-3.5 py-2.5 text-xs text-rose-100">
            {actionError}
          </p>
        )}

        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExport()}
            className="btn-editorial-outline"
          >
            <Download className="h-4 w-4" />
            <span>
              {exporting ? t.settings.exporting : t.settings.exportData}
            </span>
          </button>

          <button
            type="button"
            onClick={onSignOut}
            className="btn-editorial-outline"
          >
            <LogOut className="h-4 w-4" />
            <span>{t.settings.signOut}</span>
          </button>

          <button
            ref={deleteBtnRef}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={deleteOpen}
            onClick={() => setDeleteOpen(true)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-[8px] border border-[#fb7185]/45 px-4 text-sm font-medium text-[#fb7185] transition hover:bg-[#ef233c]/18 cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
            <span>{t.settings.deleteAccount}</span>
          </button>
        </div>
      </section>

      {/* Button-Anchored Delete Account Confirmation ("Menus start at their button") */}
      <OriginMenu
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        anchorRef={deleteBtnRef}
        align="start"
        side="top"
        role="dialog"
        showBackdrop
        widthClass="w-[min(360px,calc(100vw-24px))]"
        ariaLabel={t.settings.deleteModalTitle}
        radiusClass="rounded-[16px]"
        className="p-6"
      >
        <h2 className="font-display text-2xl font-normal text-[#f3eee6]">
          {t.settings.deleteModalTitle}
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-[#cdc5e8]">
          {t.settings.deleteModalDesc}
        </p>
        <div className="mt-5 flex items-center justify-end gap-2">
          <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
            {t.settings.cancel}
          </Button>
          <Button
            variant="danger"
            disabled={deleting}
            onClick={() => void handleDeleteAccount()}
          >
            <ShieldAlert className="h-4 w-4" />
            {deleting ? t.settings.deleting : t.settings.confirmDelete}
          </Button>
        </div>
      </OriginMenu>
    </div>
  );
};
