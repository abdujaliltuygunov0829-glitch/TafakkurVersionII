// =============================================================================
// src/visuals/SwitchSequence.tsx
// Signature full-viewport THE SWITCH polarizing choreography.
// Strictly isolated from API/domain layers; respects prefers-reduced-motion.
// =============================================================================

import { motion, useReducedMotion } from 'motion/react';
import React from 'react';

export interface SwitchSequenceProps {
  previousSideLabel: string;
  nextSideLabel: string;
  wasForPosition: boolean;
  onContinue: () => void;
  loading?: boolean;
}

export const SwitchSequence: React.FC<SwitchSequenceProps> = ({
  previousSideLabel,
  nextSideLabel,
  wasForPosition,
  onContinue,
  loading = false,
}) => {
  const prefersReduced = useReducedMotion();

  const headline = wasForPosition
    ? 'You argued FOR. Now dismantle it.'
    : 'You argued AGAINST. Now build the case for it.';

  return (
    <div className="mx-auto flex min-h-[78vh] max-w-2xl flex-col items-center justify-center px-4 text-center">
      <motion.div
        initial={prefersReduced ? { opacity: 1 } : { opacity: 0, scale: 0.92 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ type: 'spring', stiffness: 220, damping: 24 }}
        className="mb-5 inline-flex items-center gap-2 rounded-full border border-violet-300/35 bg-violet-400/15 px-4 py-1 text-xs font-semibold tracking-[0.2em] text-violet-200 uppercase"
      >
        THE SWITCH
      </motion.div>

      <motion.h1
        initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.08, duration: 0.45 }}
        className="font-display text-4xl font-semibold tracking-tight text-[#f3efe6] sm:text-5xl"
      >
        {headline}
      </motion.h1>

      <motion.p
        initial={prefersReduced ? { opacity: 1 } : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.16, duration: 0.4 }}
        className="mt-4 max-w-lg text-sm leading-relaxed text-[#c6c0b4]"
      >
        Step completely into the opposing framework. Do not recycle your Round 1
        wording—apply the same rigor to the other side.
      </motion.p>

      <div className="mt-8 grid w-full gap-4 sm:grid-cols-2">
        <motion.div
          initial={prefersReduced ? { opacity: 0.6 } : { opacity: 1, rotateY: 0 }}
          animate={
            prefersReduced
              ? { opacity: 0.55 }
              : { opacity: 0.52, scale: 0.97 }
          }
          transition={{ duration: 0.5 }}
          className="glass-subtle rounded-2xl p-5 text-left"
        >
          <div className="font-mono-code text-[11px] tracking-wider text-[#878279] uppercase">
            Round 1 (Completed)
          </div>
          <p className="mt-2 text-sm text-[#c6c0b4] line-through decoration-white/25">
            {previousSideLabel}
          </p>
        </motion.div>

        <motion.div
          initial={
            prefersReduced
              ? { opacity: 1 }
              : { opacity: 0, rotateX: -18, y: 16 }
          }
          animate={{ opacity: 1, rotateX: 0, y: 0 }}
          transition={{
            delay: 0.2,
            type: 'spring',
            stiffness: 190,
            damping: 20,
          }}
          className="glass-panel rounded-2xl border-violet-300/35 p-5 text-left shadow-[0_0_40px_rgba(192,132,252,0.16)]"
        >
          <div className="font-mono-code text-[11px] font-semibold tracking-wider text-violet-300 uppercase">
            Round 2 (Your New Side)
          </div>
          <p className="mt-2 text-base font-medium text-[#f3efe6]">
            {nextSideLabel}
          </p>
        </motion.div>
      </div>

      <motion.div
        initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.34, duration: 0.35 }}
        className="mt-9"
      >
        <button
          type="button"
          onClick={onContinue}
          disabled={loading}
          className="rounded-xl bg-[#f3efe6] px-7 py-3 text-sm font-semibold text-[#07090e] shadow-[0_0_32px_rgba(243,239,230,0.22)] transition hover:bg-white cursor-pointer disabled:opacity-50"
        >
          {loading ? 'Entering Round 2…' : 'Enter Round 2'}
        </button>
      </motion.div>
    </div>
  );
};
