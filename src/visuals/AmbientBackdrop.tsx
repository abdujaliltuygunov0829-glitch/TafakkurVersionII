// =============================================================================
// src/visuals/AmbientBackdrop.tsx
// Strictly isolated visual layer (zero API or shared/ domain imports).
// =============================================================================

import React from 'react';

export interface AmbientBackdropProps {
  tone?: 'arena' | 'switch' | 'steelman' | 'report';
}

export const AmbientBackdrop: React.FC<AmbientBackdropProps> = ({
  tone = 'arena',
}) => {
  const glowColor =
    tone === 'switch'
      ? 'rgba(192, 132, 252, 0.16)'
      : tone === 'steelman'
        ? 'rgba(34, 211, 238, 0.12)'
        : tone === 'report'
          ? 'rgba(212, 168, 83, 0.13)'
          : 'rgba(99, 102, 241, 0.12)';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#07090e]"
    >
      {/* Top atmospheric radial wash */}
      <div
        className="absolute -top-40 left-1/2 h-[540px] w-[860px] -translate-x-1/2 rounded-full blur-[120px] transition-colors duration-700"
        style={{ background: `radial-gradient(circle, ${glowColor} 0%, transparent 70%)` }}
      />
      {/* Secondary warm bottom-right aura */}
      <div
        className="absolute -bottom-48 right-[-10%] h-[420px] w-[520px] rounded-full blur-[130px]"
        style={{
          background:
            'radial-gradient(circle, rgba(212, 168, 83, 0.08) 0%, transparent 70%)',
        }}
      />
      {/* Restrained architectural depth grid */}
      <div
        className="absolute inset-0 opacity-[0.04]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(243,239,230,0.45) 1px, transparent 1px), linear-gradient(to bottom, rgba(243,239,230,0.45) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
          maskImage:
            'radial-gradient(ellipse 70% 60% at 50% 25%, black 35%, transparent 100%)',
        }}
      />
    </div>
  );
};
