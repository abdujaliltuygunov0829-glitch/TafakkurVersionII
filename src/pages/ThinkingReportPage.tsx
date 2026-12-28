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
import { apiClient, apiSwrCache, isAbortError } from '../lib/api/client.js';
import { ApiClientError, type ClientDebateView } from '../lib/api/types.js';
import { QualificationBadge } from '../visuals/QualificationBadge.js';
import { SkillConstellation } from '../visuals/SkillConstellation.js';

export const ThinkingReportPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const cachedReport = id
    ? apiSwrCache.peek<{ report: ThinkingReportDTO }>(`report:${id}`)
    : null;

  const [report, setReport] = useState<ThinkingReportDTO | null>(
    () => cachedReport?.data.report ?? null,
  );
  const [debate, setDebate] = useState<ClientDebateView | null>(null);
  const [expandedIdx, setExpandedIdx] = useState<number | null>(0);
  const [completing, setCompleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    let active = true;
    Promise.all([
      apiClient.getReport(id, { signal: controller.signal }),
      apiClient.getDebate(id, { signal: controller.signal }),
    ])
      .then(([repRes, debRes]) => {
        if (!active || controller.signal.aborted) return;
        setReport(repRes.report);
        setDebate(debRes.debate);
      })
      .catch((err) => {
        if (!active || controller.signal.aborted || isAbortError(err)) return;
        if (
          err instanceof ApiClientError &&
          err.status === 409 &&
          err.code === 'REPORT_NOT_READY'
        ) {
          navigate(`/debates/${id}`, { replace: true });
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to load report.');
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [id, navigate]);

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
        <p className="text-sm text-rose-200">{error}</p>
        <Button className="mt-4" onClick={() => navigate('/')}>
          Return Home
        </Button>
      </Card>
    );
  }

  if (!report) {
    return (
      <div className="animate-pulse space-y-6" aria-label="Loading Thinking Report">
        <div className="space-y-2">
          <div className="h-5 w-36 rounded-full bg-white/10" />
          <div className="h-9 w-3/4 rounded-lg bg-white/12" />
        </div>
        <Card subtle className="h-20" />
        <div className="grid gap-6 lg:grid-cols-5">
          <Card className="h-72 lg:col-span-2" />
          <Card className="h-72 lg:col-span-3" />
        </div>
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
            <Badge tone="steelman">Thinking Report</Badge>
            <span className="font-mono-code text-xs text-[#e879f9]">
              +{report.xp_awarded} XP
            </span>
          </div>
          <h1 className="font-display mt-2 text-3xl font-semibold text-white sm:text-4xl">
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
        <Card className="border-[#a855f7]/45 bg-[#9333ea]/16">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#f0abfc] uppercase">
            <Sparkles className="h-4 w-4" />
            Rare Achievement Unlocked
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {report.newly_unlocked_achievements.map((ach) => (
              <div
                key={ach.code}
                className="flex items-start gap-3 rounded-xl border border-[#c4b5fd]/16 bg-[#0f0430]/45 p-3.5"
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
        </Card>
      )}

      {/* Chess Qualification Summary Pill Bar */}
      <Card subtle>
        <div className="mb-3 text-xs font-medium tracking-wider text-[#9589bd] uppercase">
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
            <span className="text-xs text-[#9589bd]">
              No move annotations recorded for this session.
            </span>
          )}
        </div>
      </Card>

      {/* Skill Constellation + Discrete 0..4 Tier Breakdown */}
      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="flex flex-col items-center justify-center lg:col-span-2">
          <div className="mb-2 text-xs font-medium tracking-wider text-[#9589bd] uppercase">
            Skill Constellation
          </div>
          <SkillConstellation axes={constellationAxes} size={265} />
        </Card>

        <Card className="space-y-3 lg:col-span-3">
          <div className="text-xs font-medium tracking-wider text-[#9589bd] uppercase">
            6 Reasoning Dimensions
          </div>
          {SKILL_DIMENSIONS.map((dim) => {
            const d = report.dimensions[dim];
            return (
              <div
                key={dim}
                className="rounded-xl border border-[#c4b5fd]/14 bg-[#0f0430]/35 p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold capitalize text-white">
                    {dim}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-[#e879f9]">
                      {d.label}
                    </span>
                    <span className="font-mono-code text-xs text-[#9589bd]">
                      {d.band}/4
                    </span>
                  </div>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#cdc5e8]">
                  {d.summary}
                </p>
              </div>
            );
          })}
        </Card>
      </div>

      {/* Expandable Turn-by-Turn Annotated Review */}
      <Card>
        <div className="mb-4 text-xs font-medium tracking-wider text-[#9589bd] uppercase">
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
                    ? 'border-dashed border-slate-300/35 bg-slate-300/[0.06]'
                    : 'border-[#c4b5fd]/14 bg-[#0f0430]/35'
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
                    <span className="font-mono-code text-xs text-[#cdc5e8]">
                      {ann.turn_code ?? 'Omission'}
                    </span>
                    <span className="text-xs text-[#9589bd]">
                      {ann.round.replace('_', ' ')}
                    </span>
                  </div>
                  {open ? (
                    <ChevronUp className="h-4 w-4 text-[#9589bd]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-[#9589bd]" />
                  )}
                </button>
                {open && (
                  <div className="border-t border-[#c4b5fd]/12 px-4 py-3 text-xs leading-relaxed">
                    {ann.quote_excerpt && (
                      <blockquote className="mb-2.5 border-l-2 border-[#a855f7] pl-3 italic text-[#f4f1fc]">
                        &ldquo;{ann.quote_excerpt}&rdquo;
                      </blockquote>
                    )}
                    <p className="text-[#cdc5e8]">{ann.explanation}</p>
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
          <div className="text-xs font-medium tracking-wider text-[#60a5fa] uppercase">
            What Landed (Round 1)
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[#f4f1fc]">
            {report.cross_side_summary.strongest_round1_point}
          </p>
        </Card>
        <Card subtle>
          <div className="text-xs font-medium tracking-wider text-[#fb7185] uppercase">
            After The Switch (Round 2)
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[#f4f1fc]">
            {report.cross_side_summary.strongest_round2_point}
          </p>
        </Card>
        <Card subtle>
          <div className="text-xs font-medium tracking-wider text-[#e879f9] uppercase">
            Strongest Opposing Case (Steelman)
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[#f4f1fc]">
            {report.cross_side_summary.steelman_takeaway}
          </p>
        </Card>
        <Card subtle>
          <div className="text-xs font-medium tracking-wider text-emerald-300 uppercase">
            Next Target
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[#f4f1fc]">
            {report.cross_side_summary.next_practice_focus}
          </p>
        </Card>
      </div>
    </div>
  );
};
