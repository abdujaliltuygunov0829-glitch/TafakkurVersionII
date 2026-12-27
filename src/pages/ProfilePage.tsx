// =============================================================================
// src/pages/ProfilePage.tsx — Screen 9 (Thinking Profile, History & Settings)
// Longitudinal constellation, qualification counts, unlocked rare badges
// (NO hidden threshold spoilers), resumable/completed history, preferences,
// one-click JSON data export, and confirmed account deletion.
// =============================================================================

import { Award, Download, Play, ShieldAlert, Trash2 } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ARGUMENT_QUALIFICATIONS,
  getSkillBandLabel,
  SKILL_DIMENSIONS,
  type SkillBand,
} from '../../shared/types/domain.js';
import { Badge, Button, Card, Modal, Tabs } from '../components/ui/primitives.js';
import { apiClient } from '../lib/api/client.js';
import type { DebateSummaryItem, MeResponse } from '../lib/api/types.js';
import { QualificationBadge } from '../visuals/QualificationBadge.js';
import { SkillConstellation } from '../visuals/SkillConstellation.js';

export interface ProfilePageProps {
  onAccountDeleted: () => void;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({ onAccountDeleted }) => {
  const navigate = useNavigate();
  const [tab, setTab] = useState<'overview' | 'history' | 'settings'>('overview');
  const [me, setMe] = useState<MeResponse | null>(null);
  const [debates, setDebates] = useState<readonly DebateSummaryItem[]>([]);
  const [handle, setHandle] = useState('');
  const [timezone, setTimezone] = useState('UTC');
  const [weeklyGoal, setWeeklyGoal] = useState(3);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefMessage, setPrefMessage] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    const [meRes, debRes] = await Promise.all([
      apiClient.getMe(),
      apiClient.listDebates(50, 0),
    ]);
    setMe(meRes);
    setDebates(debRes.debates);
    setHandle(meRes.profile.handle ?? '');
    setTimezone(meRes.profile.timezone);
    setWeeklyGoal(meRes.profile.weekly_goal);
  }, []);

  useEffect(() => {
    void loadData();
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
      await loadData();
    } catch (err) {
      setPrefMessage(
        err instanceof Error ? err.message : 'Unable to save preferences.',
      );
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleExport = async () => {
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
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    try {
      await apiClient.deleteAccount();
      setDeleteOpen(false);
      onAccountDeleted();
    } finally {
      setDeleting(false);
    }
  };

  const handleResume = async (debateId: string, status: string) => {
    if (status === 'ABANDONED') {
      await apiClient.resumeDebate(debateId);
    }
    navigate(`/debates/${debateId}`);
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-mono-code text-xs tracking-[0.2em] text-violet-300 uppercase">
            Thinking Profile
          </p>
          <h1 className="font-display mt-1 text-4xl font-semibold text-[#f3efe6]">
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
              <div className="mb-2 text-xs font-medium tracking-wider text-[#878279] uppercase">
                Longitudinal Constellation
              </div>
              <SkillConstellation axes={axes} size={265} />
            </Card>

            <Card className="space-y-5 lg:col-span-3">
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
                  <div className="text-[11px] text-[#878279]">Level</div>
                  <div className="font-mono-code mt-1 text-2xl font-semibold text-[#f3efe6]">
                    {tp?.level ?? 1}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
                  <div className="text-[11px] text-[#878279]">Total XP</div>
                  <div className="font-mono-code mt-1 text-2xl font-semibold text-violet-200">
                    {tp?.total_xp ?? 0}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
                  <div className="text-[11px] text-[#878279]">Debates</div>
                  <div className="font-mono-code mt-1 text-2xl font-semibold text-amber-200">
                    {tp?.completed_debates_count ?? 0}
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-2.5 text-xs font-medium tracking-wider text-[#878279] uppercase">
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
            <div className="mb-4 text-xs font-medium tracking-wider text-[#878279] uppercase">
              Unlocked Rare Achievements
            </div>
            {me && me.achievements.length > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {me.achievements.map((ach) => (
                  <div
                    key={ach.code}
                    className="flex items-start gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4"
                  >
                    <Award className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#f3efe6]">
                          {ach.name}
                        </span>
                        <Badge tone="gold" className="capitalize">
                          {ach.rarity.replace('_', ' ')}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#c6c0b4]">
                        {ach.public_description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-[#878279]">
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
              <div className="mb-3 text-xs font-medium tracking-wider text-amber-200 uppercase">
                Resumable Sessions
              </div>
              <div className="space-y-2.5">
                {resumableDebates.map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] px-4 py-3"
                  >
                    <div>
                      <div className="font-mono-code text-xs text-[#f3efe6]">
                        {d.id.slice(0, 14)}…
                      </div>
                      <div className="mt-0.5 text-xs text-[#878279]">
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
            <div className="mb-3 text-xs font-medium tracking-wider text-[#878279] uppercase">
              Completed Thinking Reports
            </div>
            {completedDebates.length > 0 ? (
              <div className="space-y-2.5">
                {completedDebates.map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] px-4 py-3"
                  >
                    <div>
                      <div className="font-mono-code text-xs text-[#f3efe6]">
                        Session {d.id.slice(0, 14)}
                      </div>
                      <div className="mt-0.5 text-xs text-[#878279]">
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
              <p className="text-sm text-[#878279]">
                No completed debates yet.
              </p>
            )}
          </Card>
        </div>
      )}

      {tab === 'settings' && (
        <div className="space-y-6">
          <Card>
            <h2 className="font-display text-2xl font-semibold text-[#f3efe6]">
              Preferences
            </h2>
            <form onSubmit={handleSavePrefs} className="mt-4 max-w-md space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#c6c0b4]">
                  Handle
                </label>
                <input
                  type="text"
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  placeholder="your_handle"
                  className="mt-1 w-full rounded-xl border border-white/12 bg-black/30 px-3.5 py-2 text-sm text-[#f3efe6] focus:border-violet-400/60 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#c6c0b4]">
                  Timezone
                </label>
                <input
                  type="text"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-white/12 bg-black/30 px-3.5 py-2 text-sm text-[#f3efe6] focus:border-violet-400/60 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#c6c0b4]">
                  Weekly Training Rhythm Goal (1–7 sessions)
                </label>
                <input
                  type="number"
                  min={1}
                  max={7}
                  value={weeklyGoal}
                  onChange={(e) => setWeeklyGoal(Number(e.target.value))}
                  className="mt-1 w-28 rounded-xl border border-white/12 bg-black/30 px-3.5 py-2 text-sm text-[#f3efe6] focus:border-violet-400/60 focus:outline-none"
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

          <Card subtle>
            <h2 className="font-display text-2xl font-semibold text-[#f3efe6]">
              Privacy &amp; Data Control
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#c6c0b4]">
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
