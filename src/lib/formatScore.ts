// =============================================================================
// src/lib/formatScore.ts — Shared Dimension Score Formatter & Tier Pill Styles
// Eliminates noisy `.0` decimals (`4.0` -> `4`, `3.0` -> `3`) while preserving
// genuine fractional multi-session averages (`3.5` -> `3.5`).
// =============================================================================

import type { AchievementRarity, SkillBand } from '../../shared/types/domain.js';

export function formatDimensionScore(value: number): string {
  const rounded = Math.round(value);
  if (Math.abs(value - rounded) < 0.05) {
    return String(rounded);
  }
  return value.toFixed(1);
}

const REDUNDANT_BAND_PREFIX_RE =
  /^(?:Exemplary|Sharp|Solid|Emerging|Unaddressed|Developing|Basic|Weak|Namuna|Oʻtkir|O'tkir|Barqaror|Boshlangʻich|Boshlang'ich|Yoritilmagan|Намуна|Ўткир|Барқарор|Бошланғич|Ёритилмаган)\s+\d+(?:\.\d+)?\/4\s*[:—–-]\s*/i;

export function stripRedundantBandPrefix(text: string): string {
  const trimmed = text.trim();
  const stripped = trimmed.replace(REDUNDANT_BAND_PREFIX_RE, '').trim();
  return stripped.length > 0 ? stripped : trimmed;
}

export const SKILL_BAND_PILL_CLASSES: Readonly<Record<SkillBand, string>> = {
  4: 'border-cyan-300/40 bg-cyan-400/14 text-cyan-100',
  3: 'border-[#a855f7]/45 bg-[#9333ea]/18 text-[#e9d5ff]',
  2: 'border-[#60a5fa]/38 bg-[#2f7bff]/16 text-[#bfdbfe]',
  1: 'border-amber-300/38 bg-amber-400/14 text-amber-100',
  0: 'border-[#f3eee6]/18 bg-[#f3eee6]/[0.06] text-[#9e93c4]',
};

export const ACHIEVEMENT_RARITY_PILL_CLASSES: Readonly<
  Record<AchievementRarity, string>
> = {
  common: 'border-[#f3eee6]/25 bg-[#f3eee6]/10 text-[#f3eee6]/90',
  rare: 'border-[#60a5fa]/45 bg-[#2f7bff]/18 text-[#bfdbfe]',
  very_rare: 'border-[#a855f7]/50 bg-[#9333ea]/22 text-[#e9d5ff]',
  exceptional: 'border-[#e879f9]/55 bg-[#c026d3]/22 text-fuchsia-100',
  legendary: 'border-amber-300/55 bg-amber-400/20 text-amber-100',
};
