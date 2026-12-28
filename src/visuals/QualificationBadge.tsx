// =============================================================================
// src/visuals/QualificationBadge.tsx
// Collectible chess-style move badge chip.
// Shimmer reserved strictly for `brilliant` (!!) and `tricky` (!*).
// `miss` (MS) uses a hollow/dashed treatment so omissions read distinctly.
// =============================================================================

import React from 'react';

export type VisualQualificationCode =
  | 'tricky'
  | 'brilliant'
  | 'best'
  | 'good'
  | 'textbook'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

const STYLE_MAP: Record<
  VisualQualificationCode,
  { symbol: string; label: string; classes: string }
> = {
  tricky: {
    symbol: '!*',
    label: 'Tricky',
    classes:
      'qual-shimmer-tricky border-[#e879f9]/60 text-fuchsia-100 shadow-[0_0_20px_rgba(192,38,211,0.34)]',
  },
  brilliant: {
    symbol: '!!',
    label: 'Brilliant',
    classes:
      'qual-shimmer-brilliant border-cyan-300/55 text-cyan-100 shadow-[0_0_18px_rgba(34,211,238,0.28)]',
  },
  best: {
    symbol: 'B',
    label: 'Best',
    classes: 'bg-emerald-400/18 border-emerald-300/45 text-emerald-100',
  },
  good: {
    symbol: 'G',
    label: 'Good',
    classes: 'bg-green-400/14 border-green-300/35 text-green-100',
  },
  textbook: {
    symbol: 'BK',
    label: 'Textbook',
    classes: 'bg-[#2f7bff]/20 border-[#60a5fa]/45 text-blue-100',
  },
  inaccuracy: {
    symbol: '?!',
    label: 'Inaccuracy',
    classes: 'bg-amber-400/18 border-amber-300/45 text-amber-100',
  },
  mistake: {
    symbol: '?',
    label: 'Mistake',
    classes: 'bg-orange-400/20 border-orange-300/45 text-orange-100',
  },
  miss: {
    symbol: 'MS',
    label: 'Miss',
    classes:
      'bg-slate-300/10 border-dashed border-slate-300/50 text-slate-200',
  },
  blunder: {
    symbol: '??',
    label: 'Blunder',
    classes: 'bg-[#ef233c]/22 border-[#fb7185]/50 text-rose-100',
  },
};

export interface QualificationBadgeProps {
  qualification: VisualQualificationCode;
  showLabel?: boolean;
  count?: number;
  size?: 'sm' | 'md';
}

export const QualificationBadge: React.FC<QualificationBadgeProps> = ({
  qualification,
  showLabel = true,
  count,
  size = 'md',
}) => {
  const meta = STYLE_MAP[qualification];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium ${
        size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-3 py-1 text-xs'
      } ${meta.classes}`}
    >
      <span className="font-mono-code font-semibold tracking-tight">
        {meta.symbol}
      </span>
      {showLabel && <span>{meta.label}</span>}
      {count !== undefined && (
        <span className="font-mono-code ml-0.5 opacity-80">×{count}</span>
      )}
    </span>
  );
};
