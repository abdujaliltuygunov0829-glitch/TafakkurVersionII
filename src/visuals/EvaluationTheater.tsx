// =============================================================================
// src/visuals/EvaluationTheater.tsx
// Staged progress visualizer during EVALUATING.
// Strictly isolated from API/domain layers; respects prefers-reduced-motion.
// =============================================================================

import { motion, useReducedMotion } from 'motion/react';
import React, { useEffect, useState } from 'react';

const STAGES = [
  'Mapping claims across Round 1, Round 2, and Steelman…',
  'Checking logic, evidence, and move qualifications…',
  'Comparing both sides for consistency and double standards…',
  'Building your qualitative Thinking Report…',
] as const;

export interface EvaluationTheaterProps {
  errorMessage?: string | null;
  onRetry?: () => void;
}

export const EvaluationTheater: React.FC<EvaluationTheaterProps> = ({
  errorMessage,
  onRetry,
}) => {
  const prefersReduced = useReducedMotion();
  const [stageIdx, setStageIdx] = useState(0);

  useEffect(() => {
    if (errorMessage) return;
    const id = window.setInterval(() => {
      setStageIdx((prev) => (prev < STAGES.length - 1 ? prev + 1 : prev));
    }, 1500);
    return () => window.clearInterval(id);
  }, [errorMessage]);

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-xl flex-col items-center justify-center px-4 text-center">
      {!errorMessage ? (
        <>
          <motion.div
            animate={
              prefersReduced
                ? undefined
                : { rotate: 360 }
            }
            transition={{ repeat: Infinity, duration: 8, ease: 'linear' }}
            className="mb-8 flex h-20 w-20 items-center justify-center rounded-full border border-violet-300/30 bg-violet-500/10 shadow-[0_0_40px_rgba(192,132,252,0.2)]"
          >
            <div className="h-10 w-10 rounded-full border-2 border-t-cyan-300 border-r-violet-400 border-b-transparent border-l-transparent" />
          </motion.div>

          <h1 className="font-display text-3xl font-semibold text-[#f3efe6] sm:text-4xl">
            Examining Your Reasoning
          </h1>

          <div className="mt-6 w-full space-y-2.5 text-left">
            {STAGES.map((label, idx) => {
              const done = idx < stageIdx;
              const active = idx === stageIdx;
              return (
                <div
                  key={label}
                  className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-sm transition-all ${
                    active
                      ? 'border-violet-300/40 bg-violet-400/10 text-[#f3efe6]'
                      : done
                        ? 'border-emerald-400/20 bg-emerald-400/[0.06] text-emerald-200'
                        : 'border-white/5 bg-white/[0.02] text-[#878279]'
                  }`}
                >
                  <span className="font-mono-code text-xs">
                    {done ? '✓' : active ? '●' : '○'}
                  </span>
                  <span>{label}</span>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div className="glass-panel w-full rounded-2xl p-6 text-center">
          <h2 className="font-display text-2xl font-semibold text-[#f3efe6]">
            Evaluation Paused
          </h2>
          <p className="mt-2 text-sm text-[#c6c0b4]">{errorMessage}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-5 rounded-xl bg-[#f3efe6] px-5 py-2.5 text-sm font-semibold text-[#07090e] hover:bg-white cursor-pointer"
            >
              Retry Evaluation
            </button>
          )}
        </div>
      )}
    </div>
  );
};
