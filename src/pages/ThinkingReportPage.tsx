// =============================================================================
// src/pages/ThinkingReportPage.tsx — Screen 8 (REFLECTION / COMPLETE)
// NO "YOU WON" framing. Qualitative Thinking Report, chess qualifications,
// 6-axis SkillConstellation, XP, Reflection cards, and rare badge reveal.
// =============================================================================

import { Award, CheckCircle2, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ARGUMENT_QUALIFICATIONS,
  SKILL_DIMENSIONS,
  type ArgumentQualification,
  type ThinkingReportDTO,
} from '../../shared/types/domain.js';
import { Badge, Button, Card } from '../components/ui/primitives.js';
import { apiClient } from '../lib/api/client.js';
import type { ClientDebateView } from '../lib/api/types.js';
import { QualificationBadge } from '../visuals/QualificationBadge.js';
import { SkillConstellation } from '../visuals/SkillConstellation.js';

export const ThinkingReportPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [report, setReport] = useState<ThinkingReportDTO | null>(null);
  const [debate, setDebate] = useState<ClientDebateView | null>(null);
  const [expandedIdx, setExpandedIdx] = useState<number | null>(0);
  const [completing, setCompleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    Promise.all([apiClient.getReport(id), apiClient.getDebate(id)])
      .then(([repRes, debRes]) => {
        if (!active) return;
        setReport(repRes.report);
        setDebate(debRes.debate);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load report.');
      });
    return () => {
      active = false;
    };
  }, [id]);

  const handleComplete = async () => {
    if (!id) return;
    if (debate?.status === 'COMPLETE') {
      navigate('/');
      return;
    }
    setCompleting(true);
    try {
      await apiClient.completeDebate(id);
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to complete debate.');
      setCompleting(false);
    }
  };

  if (error) {
    return (
      <Card className="mx-auto max-w-lg text-center">
        <p className="text-sm text-red-200">{error}</p>
        <Button className="mt-4" onClick={() => navigate('/')}>
          Return Home
        </Button>
      </Card>
    );
  }

  if (!report) {
    return (
      <div className="py-20 text-center text-sm text-[#878279]">
        Loading Thinking Report…
      </div>
    );
  }

  // Qualification summary counts in canonical order
  const qualCounts = new Map<ArgumentQualification, number>();
  for (const ann of report.annotations) {
    qualCounts.set(ann.qualification, (qualCounts.get(ann.qualification) ?? 0) + 1);
  }

  const constellationAxes = SKILL_DIMENSIONS.map((dim) => ({
    key: dim,
    label: dim.charAt(0).toUpperCase() + dim.slice(1),
    value: report.dimensions[dim].band,
    bandLabel: report.dimensions[dim].label,
  }));

  return (
    <div className="space-y-6">
      {/* Header — No "YOU WON" framing */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Badge tone="gold">Thinking Report</Badge>
            <span className="font-mono-code text-xs text-violet-300">
              +{report.xp_awarded} XP
            </span>
          </div>
          <h1 className="font-display mt-2 text-3xl font-semibold text-[#f3efe6] sm:text-4xl">
            {report.cross_side_summary.headline}
          </h1>
        </div>
        <Button onClick={handleComplete} disabled={completing}>
          <CheckCircle2 className="h-4 w-4" />
          {debate?.status === 'COMPLETE'
            ? 'Return Home'
            : completing
              ? 'Saving…'
              : 'Complete & Return Home'}
        </Button>
      </div>

      {/* Newly Unlocked Rare Achievement Reveal */}
      {report.newly_unlocked_achievements.length > 0 && (
        <Card className="border-violet-300/35 bg-violet-500/[0.08]">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-violet-200 uppercase">
            <Sparkles className="h-4 w-4" />
            Rare Achievement Unlocked
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {report.newly_unlocked_achievements.map((ach) => (
              <div
                key={ach.code}
                className="flex items-start gap-3 rounded-xl border border-white/10 bg-black/25 p-3.5"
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
        </Card>
      )}

      {/* Chess Qualification Summary Pill Bar */}
      <Card subtle>
        <div className="mb-3 text-xs font-medium tracking-wider text-[#878279] uppercase">
          Move Qualifications
        </div>
        <div className="flex flex-wrap gap-2">
          {ARGUMENT_QUALIFICATIONS.filter((q) => (qualCounts.get(q) ?? 0) > 0).map(
            (q) => (
              <QualificationBadge
                key={q}
                qualification={q}
                count={qualCounts.get(q)}
              />
            ),
          )}
          {report.annotations.length === 0 && (
            <span className="text-xs text-[#878279]">
              No move annotations recorded for this session.
            </span>
          )}
        </div>
      </Card>

      {/* Skill Constellation + Discrete 0..4 Tier Breakdown */}
      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="flex flex-col items-center justify-center lg:col-span-2">
          <div className="mb-2 text-xs font-medium tracking-wider text-[#878279] uppercase">
            Skill Constellation
          </div>
          <SkillConstellation axes={constellationAxes} size={265} />
        </Card>

        <Card className="space-y-3 lg:col-span-3">
          <div className="text-xs font-medium tracking-wider text-[#878279] uppercase">
            6 Reasoning Dimensions
          </div>
          {SKILL_DIMENSIONS.map((dim) => {
            const d = report.dimensions[dim];
            return (
              <div
                key={dim}
                className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold capitalize text-[#f3efe6]">
                    {dim}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-violet-200">
                      {d.label}
                    </span>
                    <span className="font-mono-code text-xs text-[#878279]">
                      {d.band}/4
                    </span>
                  </div>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#c6c0b4]">
                  {d.summary}
                </p>
              </div>
            );
          })}
        </Card>
      </div>

      {/* Expandable Turn-by-Turn Annotated Review */}
      <Card>
        <div className="mb-4 text-xs font-medium tracking-wider text-[#878279] uppercase">
          Annotated Move Review
        </div>
        <div className="space-y-2.5">
          {report.annotations.map((ann, idx) => {
            const open = expandedIdx === idx;
            return (
              <div
                key={`${ann.turn_code ?? 'omission'}-${idx}`}
                className={`rounded-xl border transition ${
                  ann.is_omission
                    ? 'border-dashed border-slate-400/30 bg-slate-400/[0.04]'
                    : 'border-white/[0.08] bg-white/[0.02]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setExpandedIdx(open ? null : idx)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <QualificationBadge
                      qualification={ann.qualification}
                      size="sm"
                    />
                    <span className="font-mono-code text-xs text-[#c6c0b4]">
                      {ann.turn_code ?? 'Omission'}
                    </span>
                    <span className="text-xs text-[#878279]">
                      {ann.round.replace('_', ' ')}
                    </span>
                  </div>
                  {open ? (
                    <ChevronUp className="h-4 w-4 text-[#878279]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-[#878279]" />
                  )}
                </button>
                {open && (
                  <div className="border-t border-white/[0.06] px-4 py-3 text-xs leading-relaxed">
                    {ann.quote_excerpt && (
                      <blockquote className="mb-2.5 border-l-2 border-violet-400/50 pl-3 italic text-[#e2ddd3]">
                        &ldquo;{ann.quote_excerpt}&rdquo;
                      </blockquote>
                    )}
                    <p className="text-[#c6c0b4]">{ann.explanation}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      {/* Qualitative Reflection Cards */}
      <div className="grid gap-4 sm:grid-cols-2">
        <Card subtle>
          <div className="text-xs font-medium tracking-wider text-emerald-300 uppercase">
            What Landed (Round 1)
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[#e2ddd3]">
            {report.cross_side_summary.strongest_round1_point}
          </p>
        </Card>
        <Card subtle>
          <div className="text-xs font-medium tracking-wider text-cyan-300 uppercase">
            After The Switch (Round 2)
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[#e2ddd3]">
            {report.cross_side_summary.strongest_round2_point}
          </p>
        </Card>
        <Card subtle>
          <div className="text-xs font-medium tracking-wider text-violet-300 uppercase">
            Strongest Opposing Case (Steelman)
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[#e2ddd3]">
            {report.cross_side_summary.steelman_takeaway}
          </p>
        </Card>
        <Card subtle>
          <div className="text-xs font-medium tracking-wider text-amber-300 uppercase">
            Next Target
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[#e2ddd3]">
            {report.cross_side_summary.next_practice_focus}
          </p>
        </Card>
      </div>
    </div>
  );
};
