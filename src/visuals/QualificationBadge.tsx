// =============================================================================
// src/visuals/QualificationBadge.tsx
// Collectible chess-style move badge chip.
// Shimmer reserved strictly for `brilliant` (!!) and `tricky` (!*).
// `miss` (MS) uses a hollow/dashed treatment so omissions read distinctly.
// =============================================================================

import React from 'react';
import { useI18n } from '../i18n/I18nProvider.js';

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

export const QUALIFICATION_BAR_COLORS: Readonly<
  Record<VisualQualificationCode, string>
> = {
  tricky: '#e879f9',
  brilliant: '#22d3ee',
  best: '#34d399',
  good: '#86efac',
  textbook: '#2f7bff',
  inaccuracy: '#fbbf24',
  mistake: '#fb923c',
  miss: '#94a3b8',
  blunder: '#ef233c',
};

const STYLE_MAP: Record<
  VisualQualificationCode,
  { symbol: string; label: string; classes: string; lgGlow?: string }
> = {
  tricky: {
    symbol: '!*',
    label: 'Tricky',
    classes:
      'qual-shimmer-tricky border-[#e879f9]/60 text-fuchsia-100 shadow-[0_0_20px_rgba(192,38,211,0.34)]',
    lgGlow: 'shadow-[0_0_28px_rgba(192,38,211,0.42)]',
  },
  brilliant: {
    symbol: '!!',
    label: 'Brilliant',
    classes:
      'qual-shimmer-brilliant border-cyan-300/55 text-cyan-100 shadow-[0_0_18px_rgba(34,211,238,0.28)]',
    lgGlow: 'shadow-[0_0_26px_rgba(34,211,238,0.36)]',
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
  size?: 'sm' | 'md' | 'lg';
}

export const QualificationBadge: React.FC<QualificationBadgeProps> = ({
  qualification,
  showLabel = true,
  count,
  size = 'md',
}) => {
  const { t } = useI18n();
  const meta = STYLE_MAP[qualification];
  const label = t.qualifications[qualification] ?? meta.label;

  const sizeClass =
    size === 'sm'
      ? 'gap-1.5 px-2 py-0.5 text-xs'
      : size === 'lg'
        ? `gap-2.5 px-4 py-2.5 text-[14px] sm:px-5 sm:py-3 sm:text-[15px] ${meta.lgGlow ?? ''}`
        : 'gap-1.5 px-3 py-1 text-xs';

  return (
    <span
      className={`inline-flex items-center rounded-full border font-medium ${sizeClass} ${meta.classes}`}
    >
      <span className="font-mono-code font-semibold tracking-tight">
        {meta.symbol}
      </span>
      {showLabel && <span>{label}</span>}
      {count !== undefined && (
        <span
          className={`font-mono-code tabular-nums ${
            size === 'lg'
              ? 'ml-0.5 text-[15px] font-bold sm:text-[16px]'
              : 'ml-0.5 opacity-80'
          }`}
        >
          ×{count}
        </span>
      )}
    </span>
  );
};
