// =============================================================================
// src/pages/ProfilePage.tsx — Screen 9 (Thinking Profile, History & Settings)
// Longitudinal constellation, qualification counts, unlocked rare badges
// (NO hidden threshold spoilers), resumable/completed history, preferences,
// one-click JSON data export, and confirmed account deletion.
// =============================================================================

import { AlertTriangle, Award, Download, Play, RotateCcw, ShieldAlert, Trash2 } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ARGUMENT_QUALIFICATIONS,
  getSkillBandLabel,
  SKILL_DIMENSIONS,
  type SkillBand,
} from '../../shared/types/domain.js';
import { Badge, Button, Card, Modal, Tabs } from '../components/ui/primitives.js';
import { apiClient, apiSwrCache, isAbortError } from '../lib/api/client.js';
import type { DebateSummaryItem, MeResponse } from '../lib/api/types.js';
import { QualificationBadge } from '../visuals/QualificationBadge.js';
import { SkillConstellation } from '../visuals/SkillConstellation.js';
import {
  loadComposerPrefs,
  saveComposerMode,
  saveSoundProfile,
  saveSoundVolume,
  type ComposerMode,
  type TypewriterSoundProfile,
} from '../visuals/typewriter/composerPrefs.js';

export interface ProfilePageProps {
  onAccountDeleted: () => void;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({ onAccountDeleted }) => {
  const navigate = useNavigate();
  const cachedMe = apiSwrCache.peek<MeResponse>('me');
  const cachedDebates = apiSwrCache.peek<{ debates: readonly DebateSummaryItem[] }>(
    'debates:50:0',
  );

  const [tab, setTab] = useState<'overview' | 'history' | 'settings'>('overview');
  const [me, setMe] = useState<MeResponse | null>(() => cachedMe?.data ?? null);
  const [debates, setDebates] = useState<readonly DebateSummaryItem[]>(
    () => cachedDebates?.data.debates ?? [],
  );
  const [loading, setLoading] = useState<boolean>(() => !cachedMe?.data);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [handle, setHandle] = useState(() => cachedMe?.data.profile.handle ?? '');
  const [timezone, setTimezone] = useState(
    () => cachedMe?.data.profile.timezone ?? 'UTC',
  );
  const [weeklyGoal, setWeeklyGoal] = useState(
    () => cachedMe?.data.profile.weekly_goal ?? 3,
  );
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefMessage, setPrefMessage] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [composerPrefs, setComposerPrefs] = useState(loadComposerPrefs);
  const loadRunRef = useRef(0);

  const handleComposerModePref = (mode: ComposerMode) => {
    saveComposerMode(mode);
    setComposerPrefs((prev) => ({ ...prev, mode }));
  };

  const handleSoundProfilePref = (soundProfile: TypewriterSoundProfile) => {
    saveSoundProfile(soundProfile);
    setComposerPrefs((prev) => ({ ...prev, soundProfile }));
  };

  const handleSoundVolumePref = (volume: number) => {
    saveSoundVolume(volume);
    setComposerPrefs((prev) => ({ ...prev, volume }));
  };

  const loadData = useCallback(
    async (options?: { signal?: AbortSignal; forceRefresh?: boolean }) => {
      const runId = ++loadRunRef.current;
      const hasCached = Boolean(apiSwrCache.peek<MeResponse>('me')?.data);
      if (!hasCached || options?.forceRefresh) {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const [meRes, debRes] = await Promise.all([
          apiClient.getMe({
            signal: options?.signal,
            forceRefresh: options?.forceRefresh,
          }),
          apiClient.listDebates(50, 0, {
            signal: options?.signal,
            forceRefresh: options?.forceRefresh,
          }),
        ]);
        if (options?.signal?.aborted || loadRunRef.current !== runId) return;
        setMe(meRes);
        setDebates(debRes.debates);
        setHandle(meRes.profile.handle ?? '');
        setTimezone(meRes.profile.timezone);
        setWeeklyGoal(meRes.profile.weekly_goal);
      } catch (err) {
        if (isAbortError(err) || options?.signal?.aborted || loadRunRef.current !== runId) {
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

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrefs(true);
    setPrefMessage(null);
    try {
      await apiClient.updatePreferences({
        handle: handle.trim() || undefined,
        timezone: timezone.trim() || 'UTC',
        weekly_goal: weeklyGoal,
      });
      setPrefMessage('Preferences saved.');
      await loadData({ forceRefresh: true });
    } catch (err) {
      setPrefMessage(
        err instanceof Error ? err.message : 'Unable to save preferences.',
      );
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleExport = async () => {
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

  const handleResume = async (debateId: string, status: string) => {
    setActionError(null);
    try {
      if (status === 'ABANDONED') {
        await apiClient.resumeDebate(debateId);
      }
      navigate(`/debates/${debateId}`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to resume this debate.',
      );
    }
  };

  const tp = me?.thinking_profile;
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

  const resumableDebates = debates.filter(
    (d) => d.status !== 'COMPLETE' && d.status !== 'REFLECTION',
  );
  const completedDebates = debates.filter(
    (d) => d.status === 'COMPLETE' || d.status === 'REFLECTION',
  );

  if (loading && !me) {
    return (
      <div className="animate-pulse space-y-6" aria-label="Loading Thinking Profile">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="h-3.5 w-32 rounded bg-white/10" />
            <div className="h-9 w-56 rounded-lg bg-white/12" />
          </div>
          <div className="h-9 w-64 rounded-xl bg-white/10" />
        </div>
        <div className="grid gap-6 lg:grid-cols-5">
          <Card className="h-72 lg:col-span-2" />
          <Card className="h-72 lg:col-span-3" />
        </div>
        <Card className="h-36" />
      </div>
    );
  }

  if (loadError && !me) {
    return (
      <Card className="mx-auto max-w-lg text-center">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-[#fb7185]/40 bg-[#ef233c]/18 text-[#fb7185]">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <h2 className="font-display text-2xl font-semibold text-white">
          Could not load profile
        </h2>
        <p className="mt-2 text-sm text-[#cdc5e8]">{loadError}</p>
        <Button className="mt-5" onClick={() => void loadData({ forceRefresh: true })}>
          <RotateCcw className="h-4 w-4" />
          Retry
        </Button>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {(loadError || actionError) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#fb7185]/40 bg-[#ef233c]/18 px-4 py-3 text-xs text-rose-100">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#fb7185]" />
            <span>{actionError ?? loadError}</span>
          </div>
          {loadError && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void loadData({ forceRefresh: true })}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Retry
            </Button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-mono-code text-xs tracking-[0.2em] text-[#e879f9] uppercase">
            Thinking Profile
          </p>
          <h1 className="font-display mt-1 text-4xl font-semibold text-white">
            {me?.profile.handle ? `@${me.profile.handle}` : 'Your Reasoning Arc'}
          </h1>
        </div>

        <Tabs
          value={tab}
          onChange={setTab}
          options={[
            { id: 'overview', label: 'Overview' },
            { id: 'history', label: 'History' },
            { id: 'settings', label: 'Settings & Privacy' },
          ]}
        />
      </div>

      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-5">
            <Card className="flex flex-col items-center justify-center lg:col-span-2">
              <div className="mb-2 text-xs font-medium tracking-wider text-[#9589bd] uppercase">
                Longitudinal Constellation
              </div>
              <SkillConstellation axes={axes} size={265} />
            </Card>

            <Card className="space-y-5 lg:col-span-3">
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-[#c4b5fd]/14 bg-[#0f0430]/35 p-3.5">
                  <div className="text-[11px] text-[#9589bd]">Level</div>
                  <div className="font-mono-code mt-1 text-2xl font-semibold text-white">
                    {tp?.level ?? 1}
                  </div>
                </div>
                <div className="rounded-xl border border-[#c4b5fd]/14 bg-[#0f0430]/35 p-3.5">
                  <div className="text-[11px] text-[#9589bd]">Total XP</div>
                  <div className="font-mono-code mt-1 text-2xl font-semibold text-[#e879f9]">
                    {tp?.total_xp ?? 0}
                  </div>
                </div>
                <div className="rounded-xl border border-[#c4b5fd]/14 bg-[#0f0430]/35 p-3.5">
                  <div className="text-[11px] text-[#9589bd]">Debates</div>
                  <div className="font-mono-code mt-1 text-2xl font-semibold text-[#60a5fa]">
                    {tp?.completed_debates_count ?? 0}
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-2.5 text-xs font-medium tracking-wider text-[#9589bd] uppercase">
                  Career Move Distribution
                </div>
                <div className="flex flex-wrap gap-2">
                  {ARGUMENT_QUALIFICATIONS.map((q) => {
                    const count = tp?.qualification_counts_json?.[q] ?? 0;
                    if (count <= 0) return null;
                    return (
                      <QualificationBadge
                        key={q}
                        qualification={q}
                        count={count}
                        size="sm"
                      />
                    );
                  })}
                </div>
              </div>
            </Card>
          </div>

          {/* Unlocked Rare Achievements (NO hidden criteria spoilers) */}
          <Card>
            <div className="mb-4 text-xs font-medium tracking-wider text-[#9589bd] uppercase">
              Unlocked Rare Achievements
            </div>
            {me && me.achievements.length > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {me.achievements.map((ach) => (
                  <div
                    key={ach.code}
                    className="flex items-start gap-3 rounded-xl border border-[#c4b5fd]/14 bg-[#0f0430]/35 p-4"
                  >
                    <Award className="mt-0.5 h-5 w-5 shrink-0 text-[#e879f9]" />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white">
                          {ach.name}
                        </span>
                        <Badge tone="steelman" className="capitalize">
                          {ach.rarity.replace('_', ' ')}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#cdc5e8]">
                        {ach.public_description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-[#9589bd]">
                Rare achievements unlock naturally as you sustain rigorous
                reasoning across sessions.
              </p>
            )}
          </Card>
        </div>
      )}

      {tab === 'history' && (
        <div className="space-y-6">
          {resumableDebates.length > 0 && (
            <Card>
              <div className="mb-3 text-xs font-medium tracking-wider text-[#60a5fa] uppercase">
                Resumable Sessions
              </div>
              <div className="space-y-2.5">
                {resumableDebates.map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#c4b5fd]/14 bg-[#0f0430]/35 px-4 py-3"
                  >
                    <div>
                      <div className="font-mono-code text-xs text-white">
                        {d.topic_title ?? d.topic_id.slice(0, 8)}
                      </div>
                      <div className="mt-0.5 text-xs text-[#9589bd]">
                        Status: {d.status}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleResume(d.id, d.status)}
                    >
                      <Play className="h-3.5 w-3.5" />
                      Resume
                    </Button>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card>
            <div className="mb-3 text-xs font-medium tracking-wider text-[#9589bd] uppercase">
              Completed Thinking Reports
            </div>
            {completedDebates.length > 0 ? (
              <div className="space-y-2.5">
                {completedDebates.map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#c4b5fd]/14 bg-[#0f0430]/35 px-4 py-3"
                  >
                    <div>
                      <div className="font-mono-code text-xs text-white">
                        {d.topic_title ?? d.topic_id.slice(0, 8)}
                      </div>
                      <div className="mt-0.5 text-xs text-[#9589bd]">
                        {new Date(d.created_at).toLocaleDateString()} ·{' '}
                        {d.status}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => navigate(`/debates/${d.id}/report`)}
                    >
                      Open Report
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-[#9589bd]">
                No completed debates yet.
              </p>
            )}
          </Card>
        </div>
      )}

      {tab === 'settings' && (
        <div className="space-y-6">
          <Card>
            <h2 className="font-display text-2xl font-semibold text-white">
              Preferences
            </h2>
            <form onSubmit={handleSavePrefs} className="mt-4 max-w-md space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#cdc5e8]">
                  Handle
                </label>
                <input
                  type="text"
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  placeholder="your_handle"
                  className="mt-1 w-full rounded-xl border border-[#c4b5fd]/20 bg-[#0f0430]/55 px-3.5 py-2 text-sm text-white focus:border-[#a855f7] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#cdc5e8]">
                  Timezone
                </label>
                <input
                  type="text"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#c4b5fd]/20 bg-[#0f0430]/55 px-3.5 py-2 text-sm text-white focus:border-[#a855f7] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#cdc5e8]">
                  Weekly Training Rhythm Goal (1–7 sessions)
                </label>
                <input
                  type="number"
                  min={1}
                  max={7}
                  value={weeklyGoal}
                  onChange={(e) => setWeeklyGoal(Number(e.target.value))}
                  className="mt-1 w-28 rounded-xl border border-[#c4b5fd]/20 bg-[#0f0430]/55 px-3.5 py-2 text-sm text-white focus:border-[#a855f7] focus:outline-none"
                />
              </div>
              {prefMessage && (
                <p className="text-xs text-emerald-200">{prefMessage}</p>
              )}
              <Button type="submit" disabled={savingPrefs}>
                {savingPrefs ? 'Saving…' : 'Save Preferences'}
              </Button>
            </form>
          </Card>

          <Card>
            <h2 className="font-display text-2xl font-semibold text-white">
              Writing Desk &amp; Sound
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[#cdc5e8]">
              Choose your default argument composer in the debate arena. You can
              always switch mid-argument without losing your draft.
            </p>

            <div className="mt-4 max-w-md space-y-4">
              <div>
                <div className="mb-1.5 text-xs font-medium text-[#cdc5e8]">
                  Default Composer Mode
                </div>
                <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#c4b5fd]/16 bg-[#0f0430]/60 p-1">
                  {(['typewriter', 'standard'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => handleComposerModePref(m)}
                      className={`rounded-lg py-2 text-xs font-medium capitalize transition cursor-pointer ${
                        composerPrefs.mode === m
                          ? 'bg-white text-[#1d0857] shadow-sm'
                          : 'text-[#9589bd] hover:text-white'
                      }`}
                    >
                      {m === 'typewriter' ? 'Typewriter (Signature)' : 'Standard (Clean)'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-xs font-medium text-[#cdc5e8]">
                  Typewriter Sound Profile
                </div>
                <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[#c4b5fd]/16 bg-[#0f0430]/60 p-1">
                  {(['classic', 'soft', 'muted'] as const).map((prof) => (
                    <button
                      key={prof}
                      type="button"
                      onClick={() => handleSoundProfilePref(prof)}
                      className={`rounded-lg py-2 text-xs font-medium capitalize transition cursor-pointer ${
                        composerPrefs.soundProfile === prof
                          ? 'bg-white text-[#1d0857] shadow-sm'
                          : 'text-[#9589bd] hover:text-white'
                      }`}
                    >
                      {prof}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-xs text-[#cdc5e8]">
                  <span>Typewriter Volume</span>
                  <span className="font-mono-code text-[#9589bd]">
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
          </Card>

          <Card subtle>
            <h2 className="font-display text-2xl font-semibold text-white">
              Privacy &amp; Data Control
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#cdc5e8]">
              TAFAKKUR tracks observed reasoning habits only—never personality
              types, political beliefs, or sensitive traits. Free-tier AI
              providers may process submitted debate text per their terms; never
              share sensitive personal information in arguments.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button variant="secondary" onClick={() => void handleExport()}>
                <Download className="h-4 w-4" />
                Export My Data (JSON)
              </Button>
              <Button variant="danger" onClick={() => setDeleteOpen(true)}>
                <Trash2 className="h-4 w-4" />
                Delete Account
              </Button>
            </div>
          </Card>
        </div>
      )}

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
            {deleting ? 'Deleting…' : 'Confirm Delete'}
          </Button>
        </div>
      </Modal>
    </div>
  );
};
