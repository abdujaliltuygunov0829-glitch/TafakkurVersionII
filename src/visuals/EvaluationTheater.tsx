// =============================================================================
// src/visuals/EvaluationTheater.tsx
// Real 7-stage checkpointed progress visualizer during EVALUATING with
// Hollow Purple synthesis glow. Strictly isolated from API/domain layers;
// respects prefers-reduced-motion.
// =============================================================================

import { motion, useReducedMotion } from 'motion/react';
import React from 'react';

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
    label: 'Synthesizing your qualitative Thinking Report',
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
    <div className="mx-auto flex min-h-[70vh] max-w-xl flex-col items-center justify-center px-4 text-center">
      {!isFailed ? (
        <>
          <motion.div
            animate={prefersReduced ? undefined : { rotate: 360 }}
            transition={{ repeat: Infinity, duration: 7, ease: 'linear' }}
            className="mb-6 flex h-20 w-20 items-center justify-center rounded-full border border-[#a855f7]/45 bg-[#9333ea]/18 shadow-[0_0_44px_rgba(147,51,234,0.38)]"
          >
            <div className="h-10 w-10 rounded-full border-2 border-t-[#2f7bff] border-r-[#e879f9] border-b-[#ef233c] border-l-transparent" />
          </motion.div>

          <h1 className="font-display text-3xl font-semibold text-white sm:text-4xl">
            Examining Your Reasoning
          </h1>

          {/* Progress Bar + Stage Counter */}
          <div className="mt-5 w-full">
            <div className="mb-2 flex items-center justify-between text-xs text-[#cdc5e8]">
              <span className="font-mono-code text-[11px] text-[#e879f9]">
                Stage {Math.min(completedStages.length + 1, EVALUATION_STAGES.length)} of{' '}
                {EVALUATION_STAGES.length}
              </span>
              <span className="font-mono-code text-[11px] text-[#cdc5e8]">
                {clampedPct}%
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#0f0430]/70 ring-1 ring-[#c4b5fd]/16">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#2f7bff] via-[#a855f7] to-[#e879f9] transition-all duration-500 ease-out"
                style={{ width: `${Math.max(4, clampedPct)}%` }}
              />
            </div>
          </div>

          {retryingMessage && (
            <p className="mt-3 text-xs text-[#e879f9]/90">{retryingMessage}</p>
          )}

          {/* 7-Stage Checkpointed Checklist */}
          <div className="mt-5 w-full space-y-2 text-left">
            {EVALUATION_STAGES.map((stage) => {
              const done =
                status === 'completed' || completedSet.has(stage.key);
              const active = !done && currentStage === stage.key;
              return (
                <div
                  key={stage.key}
                  className={`flex items-center gap-3 rounded-xl border px-4 py-2.5 text-sm transition-all ${
                    active
                      ? 'border-[#a855f7]/55 bg-[#9333ea]/24 text-white shadow-[0_0_24px_rgba(147,51,234,0.22)]'
                      : done
                        ? 'border-emerald-400/30 bg-emerald-400/[0.1] text-emerald-200'
                        : 'border-[#c4b5fd]/12 bg-[#261062]/35 text-[#9589bd]'
                  }`}
                >
                  <span className="font-mono-code w-4 text-center text-xs">
                    {done ? '✓' : active ? '●' : '○'}
                  </span>
                  <span className="leading-snug">{stage.label}</span>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div className="glass-panel w-full rounded-2xl p-6 text-center">
          <h2 className="font-display text-2xl font-semibold text-white">
            Evaluation Paused
          </h2>
          <p className="mt-2 text-sm text-[#cdc5e8]">
            {errorMessage ??
              'An evaluation stage could not complete. Your completed stages are saved—retry to resume from the last checkpoint.'}
          </p>
          {completedStages.length > 0 && (
            <p className="font-mono-code mt-2 text-[11px] text-[#9589bd]">
              Checkpointed: {completedStages.length}/{EVALUATION_STAGES.length} stages saved
            </p>
          )}
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-5 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-[#1d0857] shadow-[0_0_24px_rgba(168,85,247,0.3)] hover:bg-[#f4f1fc] cursor-pointer"
            >
              Retry Evaluation
            </button>
          )}
        </div>
      )}
    </div>
  );
};
