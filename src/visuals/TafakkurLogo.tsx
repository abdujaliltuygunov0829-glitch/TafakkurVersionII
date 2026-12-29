// =============================================================================
// src/visuals/TafakkurLogo.tsx
// Vector + motion/react brand wordmark lockup.
// Canonical stance semantics:
//   FOR      -> Electric Cobalt Blue (#2f7bff / #60a5fa) on the left
//   AGAINST  -> Vivid Crimson Red (#ef233c / #fb7185) on the right
//   SWITCH   -> Animated Blue -> Purple -> Red horizontal blur-streak behind wordmark
//   STEELMAN -> Fused Hollow Purple (#9333ea / #c026d3 / #e879f9) with dual rim
//   IDLE     -> Calm header lockup with luminous Hollow Purple dot
// Strictly isolated from API and shared/ domain layers.
// =============================================================================

import { motion, useReducedMotion } from 'motion/react';
import React from 'react';

export type TafakkurLogoMode = 'idle' | 'for' | 'against' | 'switch' | 'steelman';
export type TafakkurLogoSize = 'sm' | 'md' | 'lg';

export interface TafakkurLogoProps {
  mode?: TafakkurLogoMode;
  size?: TafakkurLogoSize;
  /** Wordmark ink tone: `'light'` on dark indigo canvases, `'ink'` on warm ivory paper cards. */
  tone?: 'light' | 'ink';
  /** Direction for `mode="switch"` horizontal streak animation. */
  switchDirection?: 'for-to-against' | 'against-to-for';
  className?: string;
}

const SIZE_CONFIG: Record<
  TafakkurLogoSize,
  {
    textClass: string;
    dotPx: number;
    gapClass: string;
    dotOffsetY: string;
    streakHeight: number;
  }
> = {
  sm: {
    textClass: 'text-[1.6rem] leading-none',
    dotPx: 9,
    gapClass: 'gap-2',
    dotOffsetY: 'translate-y-[2px]',
    streakHeight: 9,
  },
  md: {
    textClass: 'text-[2.65rem] sm:text-[3.1rem] leading-none',
    dotPx: 14,
    gapClass: 'gap-3',
    dotOffsetY: 'translate-y-[3px]',
    streakHeight: 14,
  },
  lg: {
    textClass: 'text-[3.5rem] sm:text-[4.6rem] leading-none',
    dotPx: 18,
    gapClass: 'gap-3.5',
    dotOffsetY: 'translate-y-[5px]',
    streakHeight: 18,
  },
};

export const TafakkurLogo: React.FC<TafakkurLogoProps> = ({
  mode = 'idle',
  size = 'sm',
  tone = 'light',
  switchDirection = 'for-to-against',
  className = '',
}) => {
  const prefersReduced = useReducedMotion();
  const cfg = SIZE_CONFIG[size];
  const wordmarkTextColor = tone === 'ink' ? 'text-[#1d0857]' : 'text-[#f3eee6]';

  const isForToAgainst = switchDirection === 'for-to-against';

  const renderDot = (
    variant: 'for' | 'against' | 'steelman' | 'idle',
    key: string,
  ) => {
    const dim = cfg.dotPx;
    if (variant === 'for') {
      return (
        <motion.span
          key={key}
          aria-hidden="true"
          initial={prefersReduced ? false : { scale: 0.7, opacity: 0 }}
          animate={
            prefersReduced
              ? { scale: 1, opacity: 1 }
              : { scale: [1, 1.08, 1], opacity: 1 }
          }
          transition={
            prefersReduced
              ? undefined
              : { duration: 3.2, repeat: Infinity, ease: 'easeInOut' }
          }
          style={{
            width: dim,
            height: dim,
            background:
              'radial-gradient(circle at 35% 35%, #93c5fd 0%, #2f7bff 60%, #1d4ed8 100%)',
            boxShadow:
              '0 0 14px rgba(47, 123, 255, 0.85), 0 0 28px rgba(96, 165, 250, 0.45)',
          }}
          className={`inline-block shrink-0 rounded-full ${cfg.dotOffsetY}`}
        />
      );
    }

    if (variant === 'against') {
      return (
        <motion.span
          key={key}
          aria-hidden="true"
          initial={prefersReduced ? false : { scale: 0.7, opacity: 0 }}
          animate={
            prefersReduced
              ? { scale: 1, opacity: 1 }
              : { scale: [1, 1.08, 1], opacity: 1 }
          }
          transition={
            prefersReduced
              ? undefined
              : { duration: 3.2, repeat: Infinity, ease: 'easeInOut' }
          }
          style={{
            width: dim,
            height: dim,
            background:
              'radial-gradient(circle at 35% 35%, #fda4af 0%, #ef233c 60%, #b91c1c 100%)',
            boxShadow:
              '0 0 14px rgba(239, 35, 60, 0.85), 0 0 28px rgba(251, 113, 133, 0.45)',
          }}
          className={`inline-block shrink-0 rounded-full ${cfg.dotOffsetY}`}
        />
      );
    }

    if (variant === 'steelman') {
      return (
        <motion.span
          key={key}
          aria-hidden="true"
          initial={prefersReduced ? false : { scale: 0.75, opacity: 0 }}
          animate={
            prefersReduced
              ? { scale: 1, opacity: 1 }
              : { scale: [1, 1.14, 1], opacity: 1 }
          }
          transition={
            prefersReduced
              ? undefined
              : { duration: 2.6, repeat: Infinity, ease: 'easeInOut' }
          }
          style={{
            width: dim + 2,
            height: dim + 2,
            background:
              'radial-gradient(circle at 42% 40%, #ffffff 0%, #e879f9 32%, #c026d3 64%, #9333ea 100%)',
            boxShadow:
              '-3px 0 10px rgba(47, 123, 255, 0.6), 3px 0 10px rgba(239, 35, 60, 0.6), 0 0 22px rgba(168, 85, 247, 0.9)',
          }}
          className={`inline-block shrink-0 rounded-full ${cfg.dotOffsetY}`}
        />
      );
    }

    // idle: calm Hollow Purple dot with subtle blue/red harmonic rim
    return (
      <motion.span
        key={key}
        aria-hidden="true"
        whileHover={prefersReduced ? undefined : { scale: 1.25 }}
        style={{
          width: dim,
          height: dim,
          background:
            'radial-gradient(circle at 38% 36%, #f5d0fe 0%, #c026d3 52%, #9333ea 100%)',
          boxShadow:
            '-2px 0 8px rgba(47, 123, 255, 0.45), 2px 0 8px rgba(239, 35, 60, 0.45), 0 0 14px rgba(168, 85, 247, 0.7)',
        }}
        className={`inline-block shrink-0 rounded-full transition-transform duration-200 ${cfg.dotOffsetY}`}
      />
    );
  };

  if (mode === 'switch') {
    const streakGradient = isForToAgainst
      ? 'linear-gradient(90deg, rgba(47,123,255,0) 0%, rgba(47,123,255,0.85) 28%, rgba(147,51,234,0.95) 64%, rgba(239,35,60,0.95) 100%)'
      : 'linear-gradient(270deg, rgba(239,35,60,0) 0%, rgba(239,35,60,0.85) 28%, rgba(147,51,234,0.95) 64%, rgba(47,123,255,0.95) 100%)';

    const endDotColor = isForToAgainst
      ? 'radial-gradient(circle at 35% 35%, #fda4af 0%, #ef233c 60%, #b91c1c 100%)'
      : 'radial-gradient(circle at 35% 35%, #93c5fd 0%, #2f7bff 60%, #1d4ed8 100%)';

    const endDotShadow = isForToAgainst
      ? '0 0 16px rgba(239, 35, 60, 0.9), 0 0 30px rgba(168, 85, 247, 0.5)'
      : '0 0 16px rgba(47, 123, 255, 0.9), 0 0 30px rgba(168, 85, 247, 0.5)';

    return (
      <span
        className={`relative inline-flex select-none items-center ${cfg.gapClass} ${className}`}
        aria-label="tafakkur"
      >
        {/* Horizontal motion-blur streak behind wordmark */}
        <motion.span
          aria-hidden="true"
          initial={
            prefersReduced
              ? { opacity: 0.78, scaleX: 1 }
              : { opacity: 0, scaleX: 0.15 }
          }
          animate={
            prefersReduced
              ? { opacity: 0.78, scaleX: 1 }
              : { opacity: [0.2, 0.9, 0.55], scaleX: [0.25, 1.02, 0.96] }
          }
          transition={
            prefersReduced
              ? undefined
              : { duration: 1.8, repeat: Infinity, repeatType: 'mirror', ease: 'easeInOut' }
          }
          style={{
            height: cfg.streakHeight,
            background: streakGradient,
            transformOrigin: isForToAgainst ? 'left center' : 'right center',
          }}
          className={`pointer-events-none absolute inset-x-[-14%] top-1/2 -z-10 -translate-y-1/2 rounded-full blur-[5px] ${cfg.dotOffsetY}`}
        />

        {!isForToAgainst && (
          <span
            aria-hidden="true"
            style={{
              width: cfg.dotPx,
              height: cfg.dotPx,
              background: endDotColor,
              boxShadow: endDotShadow,
            }}
            className={`inline-block shrink-0 rounded-full ${cfg.dotOffsetY}`}
          />
        )}

        <span
          className={`font-wordmark relative z-10 font-extrabold ${wordmarkTextColor} ${cfg.textClass}`}
        >
          tafakkur
        </span>

        {isForToAgainst && (
          <span
            aria-hidden="true"
            style={{
              width: cfg.dotPx,
              height: cfg.dotPx,
              background: endDotColor,
              boxShadow: endDotShadow,
            }}
            className={`inline-block shrink-0 rounded-full ${cfg.dotOffsetY}`}
          />
        )}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex select-none items-center ${cfg.gapClass} ${className}`}
      aria-label="tafakkur"
    >
      {(mode === 'for' || mode === 'idle' || mode === 'steelman') &&
        renderDot(mode, `left-${mode}`)}
      <span className={`font-wordmark font-extrabold ${wordmarkTextColor} ${cfg.textClass}`}>
        tafakkur
      </span>
      {mode === 'against' && renderDot('against', 'right-against')}
    </span>
  );
};
