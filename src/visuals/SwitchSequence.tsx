// =============================================================================
// src/visuals/SwitchSequence.tsx
// Signature full-viewport THE SWITCH polarizing choreography using the
// Blue (FOR) -> Hollow Purple -> Red (AGAINST) horizontal blur-streak.
// Strictly isolated from API/domain layers; respects prefers-reduced-motion.
// =============================================================================

import { motion, useReducedMotion } from 'motion/react';
import React from 'react';
import { TafakkurLogo } from './TafakkurLogo.js';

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

  const nextCardAccent = wasForPosition
    ? 'border-[#ef233c]/45 shadow-[0_0_40px_rgba(239,35,60,0.2)]'
    : 'border-[#2f7bff]/45 shadow-[0_0_40px_rgba(47,123,255,0.2)]';

  const nextLabelColor = wasForPosition ? 'text-[#fb7185]' : 'text-[#60a5fa]';
  const prevBadgeColor = wasForPosition ? 'text-[#60a5fa]/80' : 'text-[#fb7185]/80';

  return (
    <div className="relative mx-auto flex min-h-[78vh] max-w-2xl flex-col items-center justify-center px-4 text-center">
      {/* Subtle horizontal anamorphic polarity flare behind SWITCH lockup */}
      <motion.div
        aria-hidden="true"
        initial={prefersReduced ? { opacity: 0.45, scaleX: 1 } : { opacity: 0, scaleX: 0.2 }}
        animate={{ opacity: 0.55, scaleX: 1 }}
        transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
        className="pointer-events-none absolute top-[18%] h-1.5 w-[92%] max-w-xl rounded-full blur-[6px]"
        style={{
          background: wasForPosition
            ? 'linear-gradient(90deg, rgba(47,123,255,0) 0%, rgba(47,123,255,0.8) 24%, rgba(192,38,211,0.95) 50%, rgba(239,35,60,0.85) 76%, rgba(239,35,60,0) 100%)'
            : 'linear-gradient(270deg, rgba(239,35,60,0) 0%, rgba(239,35,60,0.8) 24%, rgba(192,38,211,0.95) 50%, rgba(47,123,255,0.85) 76%, rgba(47,123,255,0) 100%)',
        }}
      />

      <motion.div
        initial={prefersReduced ? { opacity: 1 } : { opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ type: 'spring', stiffness: 210, damping: 22 }}
        className="mb-5"
      >
        <TafakkurLogo
          mode="switch"
          size="md"
          switchDirection={wasForPosition ? 'for-to-against' : 'against-to-for'}
        />
      </motion.div>

      <motion.div
        initial={prefersReduced ? { opacity: 1 } : { opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 0.05, duration: 0.35 }}
        className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#a855f7]/40 bg-[#9333ea]/20 px-4 py-1 text-xs font-semibold tracking-[0.22em] text-[#e879f9] uppercase"
      >
        THE SWITCH
      </motion.div>

      <motion.h1
        initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1, duration: 0.45 }}
        className="font-display text-4xl font-semibold tracking-tight text-white sm:text-5xl"
      >
        {headline}
      </motion.h1>

      <motion.p
        initial={prefersReduced ? { opacity: 1 } : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.18, duration: 0.4 }}
        className="mt-4 max-w-lg text-sm leading-relaxed text-[#cdc5e8]"
      >
        Step completely into the opposing framework. Do not recycle your Round 1
        wording—apply the same rigor to the other side.
      </motion.p>

      <div className="mt-8 grid w-full gap-4 sm:grid-cols-2">
        <motion.div
          initial={prefersReduced ? { opacity: 0.65 } : { opacity: 1, rotateY: 0 }}
          animate={
            prefersReduced
              ? { opacity: 0.6 }
              : { opacity: 0.56, scale: 0.97 }
          }
          transition={{ duration: 0.5 }}
          className="glass-subtle rounded-2xl p-5 text-left"
        >
          <div className={`font-mono-code text-[11px] tracking-wider uppercase ${prevBadgeColor}`}>
            Round 1 ({wasForPosition ? 'FOR' : 'AGAINST'} · Completed)
          </div>
          <p className="mt-2 text-sm text-[#cdc5e8] line-through decoration-white/30">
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
            delay: 0.22,
            type: 'spring',
            stiffness: 190,
            damping: 20,
          }}
          className={`glass-panel rounded-2xl p-5 text-left ${nextCardAccent}`}
        >
          <div className={`font-mono-code text-[11px] font-semibold tracking-wider uppercase ${nextLabelColor}`}>
            Round 2 ({wasForPosition ? 'AGAINST' : 'FOR'} · Your New Side)
          </div>
          <p className="mt-2 text-base font-medium text-white">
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
          className="rounded-xl bg-white px-7 py-3 text-sm font-semibold text-[#1d0857] shadow-[0_0_32px_rgba(168,85,247,0.36)] transition hover:bg-[#f4f1fc] cursor-pointer disabled:opacity-50"
        >
          {loading ? 'Entering Round 2…' : 'Enter Round 2'}
        </button>
      </motion.div>
    </div>
  );
};
