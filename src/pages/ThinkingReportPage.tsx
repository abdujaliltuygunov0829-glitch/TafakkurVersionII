// =============================================================================
// src/pages/ThinkingReportPage.tsx — Editorial Ivory Thinking Report
// Leads with Lovable's high-contrast warm-ivory editorial paper card
// ("What Tafakkur noticed"), followed cleanly below by real backend data:
// newly unlocked achievements, chess move qualifications, 6-axis
// SkillConstellation, dimension breakdown, and verbatim-quoted move review.
// =============================================================================

import {
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Sparkles,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ARGUMENT_QUALIFICATIONS,
  SKILL_DIMENSIONS,
  type ArgumentQualification,
  type ThinkingReportDTO,
} from '../../shared/types/domain.js';
import { apiClient, apiSwrCache, isAbortError } from '../lib/api/client.js';
import { ApiClientError, type ClientDebateView } from '../lib/api/types.js';
import { QualificationBadge } from '../visuals/QualificationBadge.js';
import { SkillConstellation } from '../visuals/SkillConstellation.js';
import { TafakkurLogo } from '../visuals/TafakkurLogo.js';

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
      setError(
        err instanceof Error ? err.message : 'Failed to complete debate.',
      );
      setCompleting(false);
    }
  };

  if (error && !report) {
    return (
      <div className="mx-auto max-w-lg px-6 py-16 text-center">
        <p className="text-sm text-rose-200">{error}</p>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="btn-ivory mt-5 h-11 px-6 text-sm"
        >
          Return Home
        </button>
      </div>
    );
  }

  if (!report) {
    return (
      <div
        className="mx-auto max-w-[820px] animate-pulse space-y-6 px-6 py-10 sm:px-10"
        aria-label="Loading Thinking Report"
      >
        <div className="h-80 rounded bg-[#f3eee6]/12" />
        <div className="h-24 rounded bg-[#f3eee6]/8" />
        <div className="h-64 rounded bg-[#f3eee6]/8" />
      </div>
    );
  }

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
    <div className="mx-auto max-w-[860px] space-y-10 px-6 py-7 sm:px-10 lg:py-12">
      {/* Inline error notice if completeDebate fails */}
      {error && (
        <div className="rounded border border-[#fb7185]/45 bg-[#ef233c]/16 px-4 py-3 text-xs text-rose-100">
          {error}
        </div>
      )}

      {/* Hero Warm-Ivory Editorial Reflection Paper Card */}
      <article className="reflect-card editorial-emerge">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TafakkurLogo tone="ink" mode="steelman" size="sm" />
          <span className="font-mono-code rounded border border-[#1d0857]/18 bg-[#1d0857]/[0.06] px-2.5 py-1 text-xs font-medium text-[#1d0857]">
            +{report.xp_awarded} XP
          </span>
        </div>

        <p className="mt-5 text-sm text-[#1d0857]/70">What Tafakkur noticed</p>

        <h1 className="font-display mt-2 text-[clamp(1.95rem,5.5vw,2.75rem)] leading-[1.1] font-medium tracking-[-0.02em] text-[#1d0857]">
          {report.cross_side_summary.headline}
        </h1>

        <div className="reflect-card-divider mt-6 pt-5">
          <h2 className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#1d0857]/70 uppercase">
            <span className="h-2 w-2 rounded-full bg-[#2f7bff]" />
            What landed (Round 1)
          </h2>
          <p className="mt-1.5 text-[15px] leading-[1.6] text-[#1d0857]">
            {report.cross_side_summary.strongest_round1_point}
          </p>
        </div>

        <div className="reflect-card-divider mt-5 pt-5">
          <h2 className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#1d0857]/70 uppercase">
            <span className="h-2 w-2 rounded-full bg-[#ef233c]" />
            After the Switch (Round 2)
          </h2>
          <p className="mt-1.5 text-[15px] leading-[1.6] text-[#1d0857]">
            {report.cross_side_summary.strongest_round2_point}
          </p>
        </div>

        <div className="reflect-card-divider mt-5 pt-5">
          <h2 className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#1d0857]/70 uppercase">
            <span className="h-2 w-2 rounded-full bg-[#9333ea]" />
            Strongest opposing case (Steelman)
          </h2>
          <p className="mt-1.5 text-[15px] leading-[1.6] text-[#1d0857]">
            {report.cross_side_summary.steelman_takeaway}
          </p>
        </div>

        <div className="reflect-card-divider mt-5 pt-5">
          <h2 className="text-xs font-semibold tracking-wider text-[#1d0857]/70 uppercase">
            Try next time
          </h2>
          <p className="mt-1.5 text-[15px] leading-[1.6] text-[#1d0857]">
            {report.cross_side_summary.next_practice_focus}
          </p>
        </div>

        {debate?.topic.question && (
          <p className="mt-7 text-xs text-[#1d0857]/65">
            {debate.topic.question}
          </p>
        )}
      </article>

      {/* Primary Action Bar */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleComplete}
          disabled={completing}
          className="btn-ivory flex-1 sm:flex-none sm:min-w-[260px]"
        >
          <CheckCircle2 className="h-4 w-4" />
          <span>
            {debate?.status === 'COMPLETE'
              ? 'Back to Home'
              : completing
                ? 'Saving…'
                : 'Complete & return home'}
          </span>
        </button>
        <button
          type="button"
          onClick={() => navigate('/journal')}
          className="btn-editorial-outline"
        >
          Open Journal
        </button>
      </div>

      {/* Newly Unlocked Rare Achievements */}
      {report.newly_unlocked_achievements.length > 0 && (
        <section className="border-t border-[#f3eee6]/16 pt-7">
          <div className="flex items-center gap-2 text-xs font-medium tracking-[0.18em] text-[#e879f9] uppercase">
            <Sparkles className="h-4 w-4" />
            Rare achievement unlocked
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {report.newly_unlocked_achievements.map((ach) => (
              <div
                key={ach.code}
                className="rounded border border-[#a855f7]/45 bg-[#9333ea]/14 p-4"
              >
                <div className="flex items-start gap-3">
                  <Award className="mt-0.5 h-5 w-5 shrink-0 text-[#e879f9]" />
                  <div>
                    <div className="font-display text-xl font-medium text-[#f3eee6]">
                      {ach.name}
                    </div>
                    <div className="text-xs capitalize text-[#e879f9]">
                      {ach.rarity.replace('_', ' ')}
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#cdc5e8]">
                      {ach.public_description}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Chess-Inspired Move Qualifications */}
      <section className="border-t border-[#f3eee6]/16 pt-7">
        <p className="text-sm text-[#9e93c4]">Move qualifications</p>
        <div className="mt-3.5 flex flex-wrap gap-2">
          {ARGUMENT_QUALIFICATIONS.filter(
            (q) => (qualCounts.get(q) ?? 0) > 0,
          ).map((q) => (
            <QualificationBadge
              key={q}
              qualification={q}
              count={qualCounts.get(q)}
            />
          ))}
          {report.annotations.length === 0 && (
            <span className="text-sm text-[#9e93c4]">
              No move annotations recorded for this session.
            </span>
          )}
        </div>
      </section>

      {/* 6-Axis Skill Constellation + Editorial Dimension Breakdown */}
      <section className="grid gap-8 border-t border-[#f3eee6]/16 pt-7 lg:grid-cols-[280px_minmax(0,1fr)]">
        <div className="flex flex-col items-center lg:items-start">
          <p className="mb-3 text-sm text-[#9e93c4]">Skill constellation</p>
          <SkillConstellation axes={constellationAxes} size={265} />
        </div>

        <div>
          <p className="text-sm text-[#9e93c4]">6 reasoning dimensions</p>
          <ul className="mt-3 divide-y divide-[#f3eee6]/14 border-t border-[#f3eee6]/14">
            {SKILL_DIMENSIONS.map((dim) => {
              const d = report.dimensions[dim];
              return (
                <li key={dim} className="py-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[15px] font-medium capitalize text-[#f3eee6]">
                      {dim}
                    </span>
                    <div className="flex items-center gap-2.5">
                      <span className="text-xs font-medium text-[#e879f9]">
                        {d.label}
                      </span>
                      <span className="font-mono-code text-xs text-[#9e93c4]">
                        {d.band}/4
                      </span>
                    </div>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#cdc5e8]">
                    {d.summary}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* Expandable Turn-by-Turn Annotated Move Review */}
      <section className="border-t border-[#f3eee6]/16 pt-7">
        <p className="text-sm text-[#9e93c4]">Annotated move review</p>
        {report.annotations.length === 0 ? (
          <p className="mt-3 text-sm text-[#9e93c4]">
            No turn-by-turn move annotations were recorded for this session.
          </p>
        ) : (
        <div className="mt-4 divide-y divide-[#f3eee6]/14 border-y border-[#f3eee6]/14">
          {report.annotations.map((ann, idx) => {
            const open = expandedIdx === idx;
            return (
              <div
                key={`${ann.turn_code ?? 'omission'}-${idx}`}
                className={ann.is_omission ? 'bg-[#f3eee6]/[0.03]' : ''}
              >
                <button
                  type="button"
                  onClick={() => setExpandedIdx(open ? null : idx)}
                  className="flex w-full items-center justify-between gap-3 py-3.5 text-left cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <QualificationBadge
                      qualification={ann.qualification}
                      size="sm"
                    />
                    <span className="font-mono-code text-xs text-[#f3eee6]">
                      {ann.turn_code ?? 'Omission'}
                    </span>
                    <span className="text-xs text-[#9e93c4]">
                      {ann.round.replace('_', ' ')}
                    </span>
                  </div>
                  {open ? (
                    <ChevronUp className="h-4 w-4 text-[#9e93c4]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-[#9e93c4]" />
                  )}
                </button>
                {open && (
                  <div className="pb-4 text-sm leading-relaxed">
                    {ann.quote_excerpt && (
                      <blockquote className="font-display mb-2.5 border-l-2 border-[#a855f7] pl-3.5 text-[19px] italic text-[#f3eee6]">
                        “{ann.quote_excerpt}”
                      </blockquote>
                    )}
                    <p className="text-xs leading-relaxed text-[#cdc5e8]">
                      {ann.explanation}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        )}
      </section>
    </div>
  );
};
