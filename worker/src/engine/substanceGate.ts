// =============================================================================
// Project TAFAKKUR — Deterministic Turn, Round & Evaluation Substance Gates
// Pure RULES module (zero LLM or DB calls).
// Prevents empty, filler, gibberish, keyboard-mash, or repeated-word spam from
// advancing rounds or triggering the 7-stage LLM evaluation pipeline.
// Fair to concise, genuine arguments (~15-25 words with a clear claim + reason).
// =============================================================================

import type { DebateRound, TurnSpeaker } from '../../../shared/types/domain.js';

export interface SubstanceTurnLike {
  readonly round: DebateRound;
  readonly speaker: TurnSpeaker;
  readonly content: string;
}

export interface TurnSubstanceResult {
  readonly ok: boolean;
  readonly code?: 'INSUFFICIENT_ARGUMENT';
  readonly reason: string | null;
  readonly meaningfulWords: number;
  readonly uniqueContentTokens: number;
  readonly gibberishRatio: number;
}

export interface RoundSubstanceResult {
  readonly ok: boolean;
  readonly round: DebateRound;
  readonly userTurnCount: number;
  readonly meaningfulWordCount: number;
  readonly uniqueContentTokens: number;
  readonly gibberishRatio: number;
  readonly reason: string | null;
}

export interface DebateEvaluationReadinessResult {
  readonly ok: boolean;
  readonly missingRounds: readonly DebateRound[];
  readonly reasons: readonly string[];
  readonly message: string | null;
  readonly totalMeaningfulWords: number;
  readonly totalUniqueContentTokens: number;
  readonly perRound: Readonly<Record<DebateRound, RoundSubstanceResult>>;
}

const ROUND_LABELS: Readonly<Record<DebateRound, string>> = {
  ROUND_1: 'Round 1',
  ROUND_2: 'Round 2',
  STEELMAN: 'Steelman',
};

// Bare filler / placeholder words that carry zero argumentative content
// Includes English, Uzbek Latin (apostrophes normalized to '), and Uzbek Cyrillic
const FILLER_WORDS = new Set([
  'ok',
  'okay',
  'k',
  'kk',
  'yes',
  'yep',
  'yeah',
  'yup',
  'no',
  'nope',
  'nah',
  'idk',
  'idc',
  'tbd',
  'todo',
  'test',
  'testing',
  'tested',
  'hello',
  'hi',
  'hey',
  'yo',
  'sup',
  'lol',
  'lmao',
  'rofl',
  'haha',
  'hahaha',
  'bruh',
  'none',
  'nothing',
  'skip',
  'pass',
  'na',
  'blah',
  'meh',
  'whatever',
  'sure',
  'fine',
  'agree',
  'disagree',
  'same',
  'true',
  'false',
  'maybe',
  'dunno',
  'huh',
  'hmm',
  'umm',
  'uh',
  'um',
  'placeholder',
  'asdf',
  'qwerty',
  // Uzbek Latin fillers
  'bilmayman',
  'ha',
  "yo'q",
  'yoq',
  'salom',
  'xop',
  "xo'p",
  'mayli',
  'tushunarli',
  'rost',
  "to'g'ri",
  "noto'g'ri",
  "qo'shilaman",
  "qo'shilmayman",
  'sinov',
  // Uzbek Cyrillic & Russian common fillers
  'билмайман',
  'тест',
  'ок',
  'ҳа',
  'йўқ',
  'салом',
  'хўп',
  'майли',
  'тушунарли',
  'рост',
  'тўғри',
  'нотўғри',
  'қўшиламан',
  'қўшилмайман',
  'синов',
  'да',
  'нет',
  'привет',
]);

// Full-phrase placeholders (normalized lowercase, apostrophes -> ', collapsed whitespace)
const FILLER_PHRASES = new Set([
  'i dont know',
  "i don't know",
  'i do not know',
  'dont know',
  "don't know",
  'no idea',
  'not sure',
  'i agree',
  'i disagree',
  'just testing',
  'this is a test',
  'test message',
  'test argument',
  'skip this',
  'nothing to say',
  'no comment',
  // Uzbek Latin filler phrases
  'bilmayman',
  'men bilmayman',
  'hech narsa',
  'shunchaki test',
  'bu test',
  "ha to'g'ri",
  "men qo'shilaman",
  "men qo'shilmayman",
  "farqi yo'q",
  "aytadigan gapim yo'q",
  'izohsiz',
  // Uzbek Cyrillic filler phrases
  'билмайман',
  'мен билмайман',
  'ҳеч нарса',
  'шунчаки тест',
  'бу тест',
  'ҳа тўғри',
  'мен қўшиламан',
  'мен қўшилмайман',
  'фарқи йўқ',
  'айтадиган гапим йўқ',
  'изоҳсиз',
]);

// Common function stopwords excluded when counting unique content tokens
// English + Uzbek Latin (normalized apostrophes) + Uzbek Cyrillic
const STOPWORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'been',
  'being',
  'but',
  'by',
  'can',
  'could',
  'did',
  'do',
  'does',
  'for',
  'from',
  'had',
  'has',
  'have',
  'he',
  'her',
  'here',
  'hers',
  'him',
  'his',
  'how',
  'i',
  'if',
  'in',
  'into',
  'is',
  'it',
  'its',
  'just',
  'me',
  'my',
  'not',
  'of',
  'on',
  'or',
  'our',
  'out',
  'she',
  'so',
  'some',
  'than',
  'that',
  'the',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'this',
  'to',
  'too',
  'up',
  'us',
  'very',
  'was',
  'we',
  'were',
  'what',
  'when',
  'where',
  'which',
  'who',
  'why',
  'will',
  'with',
  'would',
  'you',
  'your',
  // Uzbek Latin stopwords
  'va',
  'bilan',
  'lekin',
  'ammo',
  'chunki',
  'uchun',
  'emas',
  'bu',
  'ham',
  'yoki',
  'agar',
  'kerak',
  'mumkin',
  'deb',
  'ekan',
  "bo'ladi",
  'juda',
  'shu',
  'u',
  'men',
  'siz',
  'biz',
  'ular',
  'esa',
  'hamda',
  'kabi',
  'orqali',
  'haqida',
  'bor',
  "yo'q",
  'bir',
  'har',
  "ko'p",
  "o'z",
  'yana',
  'hali',
  'faqat',
  'eng',
  'bunda',
  'shuning',
  'bunday',
  // Uzbek Cyrillic stopwords
  'ва',
  'билан',
  'лекин',
  'аммо',
  'чунки',
  'учун',
  'эмас',
  'бу',
  'ҳам',
  'ёки',
  'агар',
  'керак',
  'мумкин',
  'деб',
  'экан',
  'бўлади',
  'жуда',
  'шу',
  'у',
  'мен',
  'сиз',
  'биз',
  'улар',
  'эса',
  'ҳамда',
  'каби',
  'орқали',
  'ҳақида',
  'бор',
  'йўқ',
  'бир',
  'ҳар',
  'кўп',
  'ўз',
  'яна',
  'ҳали',
  'фақат',
  'энг',
  'бунда',
  'шунинг',
  'бундай',
]);

const APOSTROPHE_VARIANTS_RE = /['\u2018\u2019\u02BB\u02BC`\u02B9\u02CA\u00B4]/g;

const KEYBOARD_MASH_RE =
  /asdf|sdfg|dfgh|fghj|ghjk|hjkl|qwer|wert|erty|rtyu|tyui|yuio|uiop|zxcv|xcvb|cvbn|vbnm|qazw|wsxe|edcr|rfvt|tgby|yhnu|ujmi|йцук|цуке|укен|кенг|енгш|нгшщ|фыва|ывап|вапр|апро|прол|ролдж|ячсм|чсми|смит|мить/i;

export function isGibberishToken(rawWord: string): boolean {
  const w = rawWord.toLowerCase().replace(/^'+|'+$/g, '');
  if (!w) return true;
  if (KEYBOARD_MASH_RE.test(w)) return true;
  // 4+ identical consecutive characters (e.g. "aaaaa", "zzzzz", "oooooh")
  if (/(.)\1{3,}/.test(w)) return true;
  // Short ping-pong syllable repeat >= 3 times (e.g. "ababab", "hahaha", "lololo")
  if (w.length >= 6 && /^(.{1,2})\1{2,}$/.test(w)) return true;
  // Long purely alphabetic token with zero vowels (e.g. "bcdfghj", "xkcdpq")
  if (w.length >= 5 && /^[a-z]+$/.test(w) && !/[aeiouy]/.test(w)) return true;
  // Extreme consonant cluster (6+ consecutive consonants in ASCII)
  if (/[bcdfghjklmnpqrstvwxz]{6,}/.test(w)) return true;
  return false;
}

interface TokenAnalysis {
  readonly totalAlphaWords: number;
  readonly uniqueAlphaWords: number;
  readonly meaningfulWords: number;
  readonly uniqueContentTokens: number;
  readonly gibberishWords: number;
  readonly gibberishRatio: number;
  readonly isSpamRepetition: boolean;
  readonly isFillerPhrase: boolean;
}

function analyzeTextTokens(text: string): TokenAnalysis {
  const normalized = text
    .toLowerCase()
    .replace(APOSTROPHE_VARIANTS_RE, "'")
    .replace(/\s+/g, ' ')
    .trim();

  // Unicode-safe phrase normalization (preserves Uzbek Latin diacritics & Cyrillic!)
  const strippedPhrase = normalized.replace(/[^\p{L}\p{N}'\s]/gu, '').trim();
  const isFillerPhrase =
    strippedPhrase.length === 0 || FILLER_PHRASES.has(strippedPhrase);

  // Extract Unicode letter words (supports English, Uzbek Latin o'/g'/ʼ, and Uzbek Cyrillic safely)
  const rawTokens = normalized.match(/[\p{L}]+(?:'[\p{L}]+)*/gu) ?? [];
  const totalAlphaWords = rawTokens.length;
  const uniqueAlphaSet = new Set<string>();
  const uniqueContentSet = new Set<string>();

  let meaningfulWords = 0;
  let gibberishWords = 0;

  for (const tok of rawTokens) {
    uniqueAlphaSet.add(tok);
    if (isGibberishToken(tok)) {
      gibberishWords += 1;
      continue;
    }
    if (tok.length >= 2 && !FILLER_WORDS.has(tok)) {
      meaningfulWords += 1;
      if (tok.length >= 3 && !STOPWORDS.has(tok)) {
        uniqueContentSet.add(tok);
      }
    }
  }

  const uniqueAlphaWords = uniqueAlphaSet.size;
  const uniqueContentTokens = uniqueContentSet.size;
  const gibberishRatio =
    totalAlphaWords > 0 ? gibberishWords / totalAlphaWords : 1;

  // Catch word-repetition spam like "the the the..." or "yes yes yes..." (6+ words)
  const diversity =
    totalAlphaWords > 0 ? uniqueAlphaWords / totalAlphaWords : 0;
  const isSpamRepetition =
    totalAlphaWords >= 6 &&
    (diversity < 0.28 || (uniqueContentTokens < 2 && totalAlphaWords >= 8));

  return {
    totalAlphaWords,
    uniqueAlphaWords,
    meaningfulWords,
    uniqueContentTokens,
    gibberishWords,
    gibberishRatio,
    isSpamRepetition,
    isFillerPhrase,
  };
}

/**
 * Layer 1 turn-level gate for POST /api/debates/:id/turns.
 * Rejects empty, punctuation-only, filler, gibberish, and spam turns before
 * persisting them or calling an LLM coach.
 */
export function assessTurnSubstance(content: string): TurnSubstanceResult {
  const analysis = analyzeTextTokens(content);

  if (analysis.totalAlphaWords === 0 || analysis.isFillerPhrase) {
    return {
      ok: false,
      code: 'INSUFFICIENT_ARGUMENT',
      reason:
        'Please share a real argument with a claim and a reason instead of placeholder or filler text.',
      meaningfulWords: analysis.meaningfulWords,
      uniqueContentTokens: analysis.uniqueContentTokens,
      gibberishRatio: analysis.gibberishRatio,
    };
  }

  if (
    analysis.gibberishRatio >= 0.45 ||
    (analysis.gibberishWords > 0 && analysis.meaningfulWords < 3)
  ) {
    return {
      ok: false,
      code: 'INSUFFICIENT_ARGUMENT',
      reason:
        'That looks like gibberish or keyboard mash. Write a clear sentence defending your assigned side.',
      meaningfulWords: analysis.meaningfulWords,
      uniqueContentTokens: analysis.uniqueContentTokens,
      gibberishRatio: analysis.gibberishRatio,
    };
  }

  if (analysis.isSpamRepetition) {
    return {
      ok: false,
      code: 'INSUFFICIENT_ARGUMENT',
      reason:
        'Repeated words cannot be evaluated as an argument. State a clear reason in your own words.',
      meaningfulWords: analysis.meaningfulWords,
      uniqueContentTokens: analysis.uniqueContentTokens,
      gibberishRatio: analysis.gibberishRatio,
    };
  }

  if (analysis.meaningfulWords < 3 || analysis.uniqueContentTokens < 2) {
    return {
      ok: false,
      code: 'INSUFFICIENT_ARGUMENT',
      reason:
        'Your turn is too brief to count as an argument. Add a concrete claim and at least one supporting reason.',
      meaningfulWords: analysis.meaningfulWords,
      uniqueContentTokens: analysis.uniqueContentTokens,
      gibberishRatio: analysis.gibberishRatio,
    };
  }

  return {
    ok: true,
    reason: null,
    meaningfulWords: analysis.meaningfulWords,
    uniqueContentTokens: analysis.uniqueContentTokens,
    gibberishRatio: analysis.gibberishRatio,
  };
}

/**
 * Layer 1 round-transition gate for POST /api/debates/:id/finish-round.
 * Ensures a round has at least one genuine, non-junk argument before moving on.
 * Cannot be bypassed with `forceEarly: true`.
 */
export function assessRoundSubstance(
  turns: readonly SubstanceTurnLike[],
  round: DebateRound,
): RoundSubstanceResult {
  const userTurns = turns.filter(
    (t) => t.round === round && t.speaker === 'user',
  );
  const label = ROUND_LABELS[round];

  if (userTurns.length === 0) {
    return {
      ok: false,
      round,
      userTurnCount: 0,
      meaningfulWordCount: 0,
      uniqueContentTokens: 0,
      gibberishRatio: 1,
      reason: `${label} has no argument yet. Submit at least one substantive argument before moving on.`,
    };
  }

  const combined = userTurns.map((t) => t.content).join(' ');
  const analysis = analyzeTextTokens(combined);

  if (
    analysis.totalAlphaWords === 0 ||
    analysis.isFillerPhrase ||
    analysis.meaningfulWords < 3 ||
    analysis.uniqueContentTokens < 2
  ) {
    return {
      ok: false,
      round,
      userTurnCount: userTurns.length,
      meaningfulWordCount: analysis.meaningfulWords,
      uniqueContentTokens: analysis.uniqueContentTokens,
      gibberishRatio: analysis.gibberishRatio,
      reason: `${label} does not contain a substantive argument yet. Add a clear claim and supporting reason before continuing.`,
    };
  }

  if (analysis.gibberishRatio >= 0.4) {
    return {
      ok: false,
      round,
      userTurnCount: userTurns.length,
      meaningfulWordCount: analysis.meaningfulWords,
      uniqueContentTokens: analysis.uniqueContentTokens,
      gibberishRatio: analysis.gibberishRatio,
      reason: `${label} appears to contain gibberish or placeholder text rather than a real argument.`,
    };
  }

  if (analysis.isSpamRepetition) {
    return {
      ok: false,
      round,
      userTurnCount: userTurns.length,
      meaningfulWordCount: analysis.meaningfulWords,
      uniqueContentTokens: analysis.uniqueContentTokens,
      gibberishRatio: analysis.gibberishRatio,
      reason: `${label} repeats the same words instead of presenting a substantive argument.`,
    };
  }

  return {
    ok: true,
    round,
    userTurnCount: userTurns.length,
    meaningfulWordCount: analysis.meaningfulWords,
    uniqueContentTokens: analysis.uniqueContentTokens,
    gibberishRatio: analysis.gibberishRatio,
    reason: null,
  };
}

/**
 * Layer 2 pre-flight transcript audit before launching ANY LLM evaluation stage.
 * Guarantees empty, missing-round, filler, gibberish, or spam debates return
 * HTTP 422 INSUFFICIENT_ARGUMENT with 0 LLM calls, 0 cache writes, and 0 XP.
 */
export function assessDebateEvaluationReadiness(
  turns: readonly SubstanceTurnLike[],
): DebateEvaluationReadinessResult {
  const r1 = assessRoundSubstance(turns, 'ROUND_1');
  const r2 = assessRoundSubstance(turns, 'ROUND_2');
  const st = assessRoundSubstance(turns, 'STEELMAN');

  const perRound: Record<DebateRound, RoundSubstanceResult> = {
    ROUND_1: r1,
    ROUND_2: r2,
    STEELMAN: st,
  };

  const missingRounds: DebateRound[] = [];
  const reasons: string[] = [];

  for (const res of [r1, r2, st]) {
    if (!res.ok) {
      missingRounds.push(res.round);
      if (res.reason) reasons.push(res.reason);
    }
  }

  const allUserText = turns
    .filter((t) => t.speaker === 'user')
    .map((t) => t.content)
    .join(' ');
  const overall = analyzeTextTokens(allUserText);

  if (
    missingRounds.length === 0 &&
    (overall.meaningfulWords < 12 ||
      overall.uniqueContentTokens < 6 ||
      overall.isSpamRepetition ||
      overall.gibberishRatio >= 0.35)
  ) {
    reasons.push(
      'Not enough substantive reasoning across the debate to generate a grounded Thinking Report.',
    );
  }

  const ok = missingRounds.length === 0 && reasons.length === 0;

  return {
    ok,
    missingRounds,
    reasons,
    message: ok ? null : reasons.join(' '),
    totalMeaningfulWords: overall.meaningfulWords,
    totalUniqueContentTokens: overall.uniqueContentTokens,
    perRound,
  };
}
