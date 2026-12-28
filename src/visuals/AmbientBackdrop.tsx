// =============================================================================
// src/visuals/AmbientBackdrop.tsx
// Deep indigo-violet atmospheric canvas with restrained Blue (FOR) left,
// Red (AGAINST) right, and Hollow Purple (STEELMAN) center resonance.
// Strictly isolated visual layer (zero API or shared/ domain imports).
// =============================================================================

import React from 'react';

export interface AmbientBackdropProps {
  tone?: 'arena' | 'switch' | 'steelman' | 'report';
}

export const AmbientBackdrop: React.FC<AmbientBackdropProps> = ({
  tone = 'arena',
}) => {
  const centerGlow =
    tone === 'switch'
      ? 'rgba(192, 38, 211, 0.22)'
      : tone === 'steelman'
        ? 'rgba(147, 51, 234, 0.24)'
        : tone === 'report'
          ? 'rgba(168, 85, 247, 0.18)'
          : 'rgba(147, 51, 234, 0.15)';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      style={{
        background:
          'radial-gradient(ellipse 85% 70% at 50% 0%, #240c6b 0%, #1d0857 52%, #0f0430 100%)',
      }}
    >
      {/* Top Hollow Purple atmospheric wash */}
      <div
        className="absolute -top-44 left-1/2 h-[540px] w-[860px] -translate-x-1/2 rounded-full blur-[130px] transition-colors duration-700"
        style={{
          background: `radial-gradient(circle, ${centerGlow} 0%, transparent 70%)`,
        }}
      />

      {/* Left edge subtle Electric Cobalt Blue (FOR) aura */}
      <div
        className="absolute top-[18%] -left-48 h-[460px] w-[460px] rounded-full blur-[140px]"
        style={{
          background:
            'radial-gradient(circle, rgba(47, 123, 255, 0.14) 0%, transparent 70%)',
        }}
      />

      {/* Right edge subtle Vivid Crimson Red (AGAINST) aura */}
      <div
        className="absolute top-[22%] -right-48 h-[460px] w-[460px] rounded-full blur-[140px]"
        style={{
          background:
            'radial-gradient(circle, rgba(239, 35, 60, 0.12) 0%, transparent 70%)',
        }}
      />

      {/* Restrained architectural depth grid */}
      <div
        className="absolute inset-0 opacity-[0.045]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(244,241,252,0.45) 1px, transparent 1px), linear-gradient(to bottom, rgba(244,241,252,0.45) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
          maskImage:
            'radial-gradient(ellipse 72% 62% at 50% 25%, black 35%, transparent 100%)',
        }}
      />
    </div>
  );
};
