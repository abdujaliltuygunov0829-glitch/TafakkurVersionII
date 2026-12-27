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
      'qual-shimmer-tricky border-violet-300/50 text-violet-100 shadow-[0_0_20px_rgba(192,132,252,0.28)]',
  },
  brilliant: {
    symbol: '!!',
    label: 'Brilliant',
    classes:
      'qual-shimmer-brilliant border-cyan-300/45 text-cyan-100 shadow-[0_0_16px_rgba(34,211,238,0.22)]',
  },
  best: {
    symbol: 'B',
    label: 'Best',
    classes: 'bg-emerald-400/15 border-emerald-300/35 text-emerald-200',
  },
  good: {
    symbol: 'G',
    label: 'Good',
    classes: 'bg-green-300/10 border-green-300/25 text-green-200',
  },
  textbook: {
    symbol: 'BK',
    label: 'Textbook',
    classes: 'bg-amber-400/12 border-amber-300/30 text-amber-200',
  },
  inaccuracy: {
    symbol: '?!',
    label: 'Inaccuracy',
    classes: 'bg-amber-400/14 border-amber-400/35 text-amber-200',
  },
  mistake: {
    symbol: '?',
    label: 'Mistake',
    classes: 'bg-orange-400/15 border-orange-400/35 text-orange-200',
  },
  miss: {
    symbol: 'MS',
    label: 'Miss',
    classes:
      'bg-slate-400/[0.06] border-dashed border-slate-400/45 text-slate-300',
  },
  blunder: {
    symbol: '??',
    label: 'Blunder',
    classes: 'bg-red-500/16 border-red-400/40 text-red-200',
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
