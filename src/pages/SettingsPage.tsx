// =============================================================================
// src/pages/SettingsPage.tsx — Editorial Settings & Privacy (/settings)
// Real backend preferences (PATCH /api/me/preferences), protected Writing Desk
// & Sound preferences (Typewriter/Standard, sound profile, volume), JSON data
// export (GET /api/me/export), Sign Out, and confirmed Account Deletion.
// =============================================================================

import {
  ChevronLeft,
  Download,
  LogOut,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Modal } from '../components/ui/primitives.js';
import { apiClient, apiSwrCache, isAbortError } from '../lib/api/client.js';
import type { MeResponse } from '../lib/api/types.js';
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
  const navigate = useNavigate();
  const cachedMe = apiSwrCache.peek<MeResponse>('me');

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
      });
      setPrefMessage('Preferences saved.');
      await apiClient.getMe({ forceRefresh: true });
    } catch (err) {
      setPrefError(
        err instanceof Error ? err.message : 'Unable to save preferences.',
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
        err instanceof Error ? err.message : 'Unable to export your data.',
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
        err instanceof Error ? err.message : 'Unable to delete account.',
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-[680px] px-6 py-7 sm:px-10 lg:py-12">
      <header className="pb-4">
        <button
          type="button"
          onClick={() => navigate('/profile')}
          className="inline-flex items-center gap-1 py-2 text-sm text-[#cdc5e8] transition hover:text-[#f3eee6] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f3eee6]"
        >
          <ChevronLeft size={20} strokeWidth={1.6} />
          <span>Profile</span>
        </button>
        <h1 className="font-display mt-3 text-4xl font-normal tracking-[-0.02em] text-[#f3eee6] sm:text-5xl">
          Settings
        </h1>
      </header>

      {/* Section 1: Account Preferences */}
      <section className="mt-8 border-t border-[#f3eee6]/16 pt-6">
        <p className="text-sm text-[#9e93c4]">Training preferences</p>
        <form onSubmit={handleSavePrefs} className="mt-5 max-w-md space-y-4">
          <div>
            <label htmlFor="pref-handle" className="block text-xs text-[#cdc5e8]">
              Handle
            </label>
            <input
              id="pref-handle"
              type="text"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              placeholder="your_handle"
              className="mt-1.5 w-full rounded border border-[#f3eee6]/22 bg-[#f3eee6]/[0.06] px-3.5 py-2.5 text-sm text-[#f3eee6] placeholder:text-[#9e93c4]/70 focus:border-[#f3eee6] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="pref-timezone"
              className="block text-xs text-[#cdc5e8]"
            >
              Timezone
            </label>
            <input
              id="pref-timezone"
              type="text"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="mt-1.5 w-full rounded border border-[#f3eee6]/22 bg-[#f3eee6]/[0.06] px-3.5 py-2.5 text-sm text-[#f3eee6] focus:border-[#f3eee6] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="pref-goal" className="block text-xs text-[#cdc5e8]">
              Weekly training rhythm goal (1–7 sessions)
            </label>
            <input
              id="pref-goal"
              type="number"
              min={1}
              max={7}
              value={weeklyGoal}
              onChange={(e) => setWeeklyGoal(Number(e.target.value))}
              className="mt-1.5 w-28 rounded border border-[#f3eee6]/22 bg-[#f3eee6]/[0.06] px-3.5 py-2.5 text-sm text-[#f3eee6] focus:border-[#f3eee6] focus:outline-none"
            />
          </div>

          {prefMessage && (
            <p className="text-xs text-emerald-200">{prefMessage}</p>
          )}
          {prefError && (
            <p className="text-xs text-[#fb7185]">{prefError}</p>
          )}

          <button
            type="submit"
            disabled={savingPrefs}
            className="btn-ivory h-11 px-6 text-sm"
          >
            {savingPrefs ? 'Saving…' : 'Save preferences'}
          </button>
        </form>
      </section>

      {/* Section 2: Writing Desk & Mechanical Sound (Protected Prefs) */}
      <section className="mt-10 border-t border-[#f3eee6]/16 pt-6">
        <p className="text-sm text-[#9e93c4]">Writing desk &amp; sound</p>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#cdc5e8]">
          Choose your default composer in the debate arena. You can always
          switch mid-argument without losing your draft.
        </p>

        <div className="mt-5 max-w-md space-y-5">
          <div>
            <div className="mb-2 text-xs text-[#cdc5e8]">
              Default composer mode
            </div>
            <div className="grid gap-2.5" role="radiogroup" aria-label="Default composer mode">
              {(
                [
                  ['typewriter', 'Typewriter (Signature)', 'Moving archival paper desk with physical-modeling sound'],
                  ['standard', 'Standard (Clean)', 'Fast, minimal native textarea with zero audio'],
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
                    className={`rounded border px-4 py-3.5 text-left transition cursor-pointer ${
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
              Typewriter sound profile
            </div>
            <div
              className="grid grid-cols-3 gap-2"
              role="radiogroup"
              aria-label="Typewriter sound profile"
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
                    className={`rounded border py-2.5 text-xs font-medium capitalize transition cursor-pointer ${
                      selected
                        ? 'border-[#f3eee6] bg-[#f3eee6] text-[#1d0857]'
                        : 'border-[#f3eee6]/20 text-[#cdc5e8] hover:border-[#f3eee6]/45 hover:text-[#f3eee6]'
                    }`}
                  >
                    {prof}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs text-[#cdc5e8]">
              <span>Typewriter volume</span>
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

      {/* Section 3: Privacy, Data Control & Sign Out */}
      <section className="mt-10 border-t border-[#f3eee6]/16 pt-6">
        <p className="text-sm text-[#9e93c4]">Privacy &amp; account</p>
        <p className="mt-2 max-w-lg text-xs leading-relaxed text-[#cdc5e8]">
          Tafakkur tracks observed reasoning habits only—never personality
          types, political beliefs, or sensitive traits. Never enter sensitive
          personal details inside debate arguments.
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
            <span>{exporting ? 'Exporting…' : 'Export my data (JSON)'}</span>
          </button>

          <button
            type="button"
            onClick={onSignOut}
            className="btn-editorial-outline"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign out</span>
          </button>

          <button
            type="button"
            onClick={() => setDeleteOpen(true)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded border border-[#fb7185]/45 px-4 text-sm font-medium text-[#fb7185] transition hover:bg-[#ef233c]/18 cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
            <span>Delete account</span>
          </button>
        </div>
      </section>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete your account?"
        description="This permanently removes your profile, transcripts, Thinking Reports, and achievements. This action cannot be undone."
      >
        <div className="flex items-center justify-end gap-2">
          <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={deleting}
            onClick={() => void handleDeleteAccount()}
          >
            <ShieldAlert className="h-4 w-4" />
            {deleting ? 'Deleting…' : 'Confirm delete'}
          </Button>
        </div>
      </Modal>
    </div>
  );
};
