// =============================================================================
// src/visuals/EvaluationTheater.tsx
// Calm editorial 7-stage checkpointed evaluation progress visualizer on the
// Hollow Purple synthesis canvas. Preserves waiting-phase evaluation video,
// backend stage tracking, retry/backoff notices, and manual Retry recovery.
// =============================================================================

import { useReducedMotion } from 'motion/react';
import React, { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nProvider.js';
import { TafakkurLogo } from './TafakkurLogo.js';

const EVALUATION_STAGE_KEYS = [
  'claim_extraction',
  'eval_logic',
  'eval_evidence',
  'eval_pushback',
  'eval_perspective',
  'cross_side',
  'reflection_writer',
] as const;

export interface EvaluationTheaterProps {
  status?: 'queued' | 'running' | 'completed' | 'failed';
  currentStage?: string | null;
  completedStages?: readonly string[];
  progressPct?: number;
  retryingMessage?: string | null;
  errorMessage?: string | null;
  onRetry?: () => void;
}

export const EvaluationTheater: React.FC<EvaluationTheaterProps> = ({
  status = 'queued',
  currentStage = 'claim_extraction',
  completedStages = [],
  progressPct = 0,
  retryingMessage = null,
  errorMessage = null,
  onRetry,
}) => {
  const prefersReduced = useReducedMotion();
  const { t } = useI18n();
  const [videoFailed, setVideoFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const isFailed = status === 'failed' || Boolean(errorMessage);
  const showVideo = !isFailed && !prefersReduced && !videoFailed;

  useEffect(() => {
    if (!showVideo) return;
    const el = videoRef.current;
    if (!el) return;
    el.muted = true;
    void el.play().catch(() => {
      // Autoplay may be blocked by strict browser policies; keep layout calm
    });
  }, [showVideo]);

  const completedSet = new Set(completedStages);
  const totalStages = EVALUATION_STAGE_KEYS.length;
  const clampedPct = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        progressPct > 0
          ? progressPct
          : (completedStages.length / totalStages) * 100,
      ),
    ),
  );

  return (
    <main className="editorial-canvas steelman-side">
      <div className="mx-auto flex min-h-[100svh] max-w-xl flex-col justify-center px-6 py-12 text-center sm:py-16">
        {!isFailed ? (
          <>
            {showVideo ? (
              <div
                className="mx-auto mb-5 aspect-video w-full max-w-[400px] overflow-hidden"
                style={{
                  maskImage:
                    'radial-gradient(ellipse 78% 74% at center, black 56%, transparent 100%)',
                  WebkitMaskImage:
                    'radial-gradient(ellipse 78% 74% at center, black 56%, transparent 100%)',
                }}
              >
                <video
                  ref={videoRef}
                  src="/evaluation-loading.mp4"
                  autoPlay
                  loop
                  muted
                  playsInline
                  preload="auto"
                  aria-hidden="true"
                  onError={() => setVideoFailed(true)}
                  className="pointer-events-none h-full w-full select-none object-contain"
                />
              </div>
            ) : (
              <>
                <div className="mb-6 flex justify-center">
                  <TafakkurLogo mode="steelman" size="sm" />
                </div>
                <div className="mb-5 flex justify-center">
                  <span
                    aria-hidden="true"
                    className="inline-block h-3 w-3 rounded-full bg-[#e879f9] shadow-[0_0_20px_rgba(168,85,247,0.75)]"
                  />
                </div>
              </>
            )}

            <h1 className="font-display text-3xl font-normal tracking-[-0.02em] text-[#f3eee6] sm:text-4xl">
              {t.evaluationTheater.readingRounds}
            </h1>
            <p className="mt-2 text-sm text-[#cdc5e8]">
              {t.evaluationTheater.stageOf(
                Math.min(completedStages.length + 1, totalStages),
                totalStages,
                clampedPct,
              )}
            </p>

            {/* Hairline Progress Bar */}
            <div className="mt-6 h-[3px] w-full overflow-hidden rounded-full bg-[#f3eee6]/14">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#2f7bff] via-[#a855f7] to-[#ef233c] transition-all duration-500 ease-out"
                style={{ width: `${Math.max(4, clampedPct)}%` }}
              />
            </div>

            {retryingMessage && (
              <p className="mt-3 text-xs text-[#e879f9]">{retryingMessage}</p>
            )}

            {/* Quiet 7-Stage Editorial Checklist */}
            <ol className="mt-8 divide-y divide-[#f3eee6]/12 border-y border-[#f3eee6]/12 text-left">
              {EVALUATION_STAGE_KEYS.map((key) => {
                const done = status === 'completed' || completedSet.has(key);
                const active = !done && currentStage === key;
                return (
                  <li
                    key={key}
                    className={`flex items-center gap-3.5 py-2.5 text-sm transition-colors ${
                      active
                        ? 'text-[#f3eee6]'
                        : done
                          ? 'text-[#cdc5e8]'
                          : 'text-[#9e93c4]/70'
                    }`}
                  >
                    <span
                      className={`font-mono-code w-4 text-center text-xs ${
                        done
                          ? 'text-emerald-300'
                          : active
                            ? 'text-[#e879f9]'
                            : 'text-[#9e93c4]/55'
                      }`}
                    >
                      {done ? '✓' : active ? '●' : '○'}
                    </span>
                    <span className="leading-snug">
                      {t.evaluationTheater.stages[key]}
                    </span>
                  </li>
                );
              })}
            </ol>
          </>
        ) : (
          <>
            <div className="mb-8 flex justify-center">
              <TafakkurLogo mode="steelman" size="sm" />
            </div>
            <div className="rounded-[16px] border border-[#f3eee6]/20 bg-[#f3eee6]/[0.04] p-7 text-center">
              <h2 className="font-display text-3xl font-normal text-[#f3eee6]">
                {t.evaluationTheater.pausedTitle}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[#cdc5e8]">
                {errorMessage ?? t.evaluationTheater.pausedFallback}
              </p>
              {completedStages.length > 0 && (
                <p className="font-mono-code mt-2 text-xs text-[#9e93c4]">
                  {t.evaluationTheater.savedCheckpoint(
                    completedStages.length,
                    totalStages,
                  )}
                </p>
              )}
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="btn-ivory mt-6 h-12 px-7 text-sm"
                >
                  {t.evaluationTheater.retryEvaluation}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </main>
  );
};
