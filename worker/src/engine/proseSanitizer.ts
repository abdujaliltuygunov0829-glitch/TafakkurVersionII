// =============================================================================
// worker/src/engine/proseSanitizer.ts
// Deterministic post-LLM prose hygiene for Thinking Reports & annotations:
//   1. Replaces any leaked internal enum tokens (`POSITION_A`, `Position A`,
//      `POSITION_B`, `Position B`, `ROUND_1`, `ROUND_2`, `STEELMAN`) with clean
//      human-readable side/round labels.
//   2. Strips redundant leading tier/score prefixes (`Exemplary 4/4: `,
//      `Sharp 3/4: `, etc.) without touching normal sentences containing colons.
// =============================================================================

import type { Locale } from '../../../shared/types/domain.js';

export interface ReportProseSanitizeContext {
  readonly positionALabel?: string;
  readonly positionBLabel?: string;
  readonly locale?: Locale;
  readonly stripBandPrefix?: boolean;
}

// Matches ONLY known tier labels (English, Uzbek Latin, Uzbek Cyrillic) followed
// by a 0–4 score (`4/4`, `3.5/4`, etc.) and a colon at the start of a summary.
const REDUNDANT_BAND_PREFIX_RE =
  /^(?:Exemplary|Sharp|Solid|Emerging|Unaddressed|Developing|Basic|Weak|Namuna|Oʻtkir|O'tkir|Barqaror|Boshlangʻich|Boshlang'ich|Yoritilmagan|Намуна|Ўткир|Барқарор|Бошланғич|Ёритилмаган)\s+\d+(?:\.\d+)?\/4\s*[:—–-]\s*/i;

const FALLBACK_SIDE_LABELS: Readonly<
  Record<Locale, { readonly a: string; readonly b: string; readonly r1: string; readonly r2: string }>
> = {
  en: {
    a: 'the supporting position',
    b: 'the opposing position',
    r1: 'Round 1',
    r2: 'Round 2',
  },
  'uz-Latn': {
    a: 'tarafdor pozitsiya',
    b: 'qarshi pozitsiya',
    r1: '1-bosqich',
    r2: '2-bosqich',
  },
  'uz-Cyrl': {
    a: 'тарафдор позиция',
    b: 'қарши позиция',
    r1: '1-босқич',
    r2: '2-босқич',
  },
};

export function stripRedundantBandPrefix(text: string): string {
  const trimmed = text.trim();
  const stripped = trimmed.replace(REDUNDANT_BAND_PREFIX_RE, '').trim();
  return stripped.length > 0 ? stripped : trimmed;
}

function conciseSideLabel(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? '').trim().replace(/\.+$/, '');
  if (!cleaned) return fallback;
  // Keep inline prose natural if a DB label is concise; otherwise use quoted short phrase
  return cleaned.length <= 72 ? `"${cleaned}"` : fallback;
}

export function sanitizeReportProse(
  text: string,
  ctx: ReportProseSanitizeContext = {},
): string {
  const locale: Locale = ctx.locale ?? 'en';
  const fallback = FALLBACK_SIDE_LABELS[locale] ?? FALLBACK_SIDE_LABELS.en;
  const labelA = conciseSideLabel(ctx.positionALabel, fallback.a);
  const labelB = conciseSideLabel(ctx.positionBLabel, fallback.b);

  let out = text.trim();
  if (!out) return out;

  if (ctx.stripBandPrefix) {
    out = stripRedundantBandPrefix(out);
  }

  // Replace leaked POSITION_A / Position A / POSITION_B / Position B tokens
  out = out.replace(/\bPOSITION_A\b|\bPosition\s+A\b/g, labelA);
  out = out.replace(/\bPOSITION_B\b|\bPosition\s+B\b/g, labelB);

  // Replace leaked ROUND_1 / ROUND_2 / STEELMAN enum tokens
  out = out.replace(/\bROUND_1\b/g, fallback.r1);
  out = out.replace(/\bROUND_2\b/g, fallback.r2);
  out = out.replace(/\bSTEELMAN\b/g, 'Steelman');

  return out;
}
