// =============================================================================
// src/visuals/EvaluationTheater.tsx
// Calm editorial 7-stage checkpointed evaluation progress visualizer on the
// Hollow Purple synthesis canvas. Preserves full backend stage tracking,
// retry/backoff notices, and manual Retry Evaluation recovery.
// Strictly isolated from API/domain layers; respects prefers-reduced-motion.
// =============================================================================

import { motion, useReducedMotion } from 'motion/react';
import React from 'react';
import { TafakkurLogo } from './TafakkurLogo.js';

const EVALUATION_STAGES = [
  {
    key: 'claim_extraction',
    label: 'Extracting core claims across Round 1, Round 2, and Steelman',
  },
  {
    key: 'eval_logic',
    label: 'Auditing logical structure and move qualifications',
  },
  {
    key: 'eval_evidence',
    label: 'Checking evidence, mechanisms, and claim grounding',
  },
  {
    key: 'eval_pushback',
    label: 'Measuring direct engagement with opponent pushback',
  },
  {
    key: 'eval_perspective',
    label: 'Evaluating Steelman depth, charity, and fidelity',
  },
  {
    key: 'cross_side',
    label: 'Comparing consistency and standards across both sides',
  },
  {
    key: 'reflection_writer',
    label: 'Writing your qualitative Thinking Report',
  },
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
  const isFailed = status === 'failed' || Boolean(errorMessage);
  const completedSet = new Set(completedStages);
  const clampedPct = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        progressPct > 0
          ? progressPct
          : (completedStages.length / EVALUATION_STAGES.length) * 100,
      ),
    ),
  );

  return (
    <main className="editorial-canvas steelman-side">
      <div className="mx-auto flex min-h-[100svh] max-w-xl flex-col justify-center px-6 py-16 text-center">
        <div className="mb-8 flex justify-center">
          <TafakkurLogo mode="steelman" size="sm" />
        </div>

        {!isFailed ? (
          <>
            <div className="mb-6 flex justify-center">
              <motion.span
                aria-hidden="true"
                animate={
                  prefersReduced
                    ? undefined
                    : { opacity: [1, 0.3, 1], scale: [1, 0.78, 1] }
                }
                transition={{
                  repeat: Infinity,
                  duration: 1.5,
                  ease: 'easeInOut',
                }}
                className="inline-block h-3.5 w-3.5 rounded-full bg-[#e879f9] shadow-[0_0_24px_rgba(168,85,247,0.85)]"
              />
            </div>

            <h1 className="font-display text-3xl font-normal tracking-[-0.02em] text-[#f3eee6] sm:text-4xl">
              Reading both of your rounds…
            </h1>
            <p className="mt-2 text-sm text-[#cdc5e8]">
              Stage {Math.min(completedStages.length + 1, EVALUATION_STAGES.length)}{' '}
              of {EVALUATION_STAGES.length} · {clampedPct}%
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
              {EVALUATION_STAGES.map((stage) => {
                const done =
                  status === 'completed' || completedSet.has(stage.key);
                const active = !done && currentStage === stage.key;
                return (
                  <li
                    key={stage.key}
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
                    <span className="leading-snug">{stage.label}</span>
                  </li>
                );
              })}
            </ol>
          </>
        ) : (
          <div className="rounded border border-[#f3eee6]/20 bg-[#f3eee6]/[0.04] p-7 text-center">
            <h2 className="font-display text-3xl font-normal text-[#f3eee6]">
              Evaluation paused
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#cdc5e8]">
              {errorMessage ??
                'An evaluation stage could not complete. Your completed stages are safely checkpointed.'}
            </p>
            {completedStages.length > 0 && (
              <p className="font-mono-code mt-2 text-xs text-[#9e93c4]">
                Saved checkpoint: {completedStages.length}/{EVALUATION_STAGES.length} stages
              </p>
            )}
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="btn-ivory mt-6 h-12 px-7 text-sm"
              >
                Retry evaluation
              </button>
            )}
          </div>
        )}
      </div>
    </main>
  );
};
