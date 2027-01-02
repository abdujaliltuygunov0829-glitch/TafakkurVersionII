// =============================================================================
// Project TAFAKKUR — Step 4 Deterministic Aggregator
// Converts verified Steps 1-3 structured flags + Step 0 pre-pass metadata into:
//   - 6 typed 0..4 skill bands + labels
//   - per-move chess qualifications (argument_annotations persistence shape)
//   - internal overall confidence
//   - deterministic XP awarded (non-negative)
//   - client-safe ThinkingReportDTO (strips internal confidence & raw flags)
// =============================================================================

import { evaluateMoveQualification } from '../../../shared/config/qualification_rules_v1.js';
import { mapFlagsToSkillBand } from '../../../shared/config/rubric_v1.js';
import { SCORING_CONFIG_V1 } from '../../../shared/config/scoring_config_v1.js';
import type { EvaluationVersionBundle } from '../../../shared/config/versions.js';
import type {
  ClaimExtractionOutput,
  CrossSideOutput,
  EvalEvidenceOutput,
  EvalLogicOutput,
  EvalPerspectiveOutput,
  EvalPushbackOutput,
  ReflectionWriterOutput,
} from '../../../shared/schemas/ai.js';
import {
  getSkillBandLabel,
  QUALIFICATION_METADATA,
  SKILL_DIMENSIONS,
  type AchievementBadgeViewDTO,
  type AnnotationViewDTO,
  type ArgumentQualification,
  type ConfidenceLevel,
  type DebateRound,
  type DimensionReportViewDTO,
  type Locale,
  type SkillBand,
  type SkillDimension,
  type ThinkingReportDTO,
} from '../../../shared/types/domain.js';
import { groundQuoteExcerpt } from '../ai/jsonGuard.js';
import type { PrePassResult } from './prePass.js';
import { sanitizeReportProse } from './proseSanitizer.js';

export interface PersistedAnnotationRecord {
  readonly turn_id: string | null;
  readonly turn_code: string | null;
  readonly round: DebateRound;
  readonly qualification: ArgumentQualification;
  readonly confidence: ConfidenceLevel;
  readonly is_primary: boolean;
  readonly is_omission: boolean;
  readonly has_fallacy: boolean;
  readonly good_faith: boolean;
  readonly quote_excerpt: string | null;
  readonly explanation: string;
  readonly dimension_tags: readonly SkillDimension[];
}

export interface AggregatorInput {
  readonly evaluation_id: string;
  readonly debate_id: string;
  readonly created_at: string;
  readonly locale?: Locale;
  readonly topic?: {
    readonly position_a_label: string;
    readonly position_b_label: string;
  };
  readonly versions: EvaluationVersionBundle;
  readonly pre_pass: PrePassResult;
  readonly claim_extraction: ClaimExtractionOutput;
  readonly eval_logic: EvalLogicOutput;
  readonly eval_evidence: EvalEvidenceOutput;
  readonly eval_pushback: EvalPushbackOutput;
  readonly eval_perspective: EvalPerspectiveOutput;
  readonly cross_side: CrossSideOutput;
  readonly reflection_writer?: ReflectionWriterOutput;
  readonly newly_unlocked_achievements?: readonly AchievementBadgeViewDTO[];
}

export interface AggregatorResult {
  readonly bands: Readonly<Record<SkillDimension, SkillBand>>;
  readonly overall_confidence: ConfidenceLevel;
  readonly annotations: readonly PersistedAnnotationRecord[];
  readonly xp_awarded: number;
  readonly checklist_flags: Readonly<Record<string, boolean>>;
  readonly client_report: ThinkingReportDTO;
}

const CONFIDENCE_RANK: Readonly<Record<ConfidenceLevel, number>> = {
  low: 1,
  medium: 2,
  high: 3,
};

function computeOverallConfidence(
  levels: readonly ConfidenceLevel[],
): ConfidenceLevel {
  let minLevel: ConfidenceLevel = 'high';
  for (const level of levels) {
    if (CONFIDENCE_RANK[level] < CONFIDENCE_RANK[minLevel]) {
      minLevel = level;
    }
  }
  return minLevel;
}

const AGGREGATOR_FALLBACK_COPY: Readonly<
  Record<
    Locale,
    {
      readonly unaddressedOffTopicDim: string;
      readonly notEnoughEvidenceDim: string;
      readonly unaddressedRound: string;
      readonly offTopicHeadline: string;
      readonly offTopicNextFocus: string;
      readonly defaultHeadline: string;
    }
  >
> = {
  en: {
    unaddressedOffTopicDim:
      'Unaddressed — submitted text did not engage the assigned debate proposition.',
    notEnoughEvidenceDim: 'Not enough evidence in this session to rate.',
    unaddressedRound: 'Not enough on-topic argument provided to evaluate.',
    offTopicHeadline:
      'Off-topic submission — unable to evaluate reasoning on this proposition.',
    offTopicNextFocus:
      'Address the assigned debate proposition directly on both sides so Tafakkur can evaluate your reasoning.',
    defaultHeadline:
      'Balanced practice across both assigned positions and steelman synthesis.',
  },
  'uz-Latn': {
    unaddressedOffTopicDim:
      'Yoritilmagan — yuborilgan matn berilgan munozara mavzusiga aloqador emas.',
    notEnoughEvidenceDim:
      'Ushbu sessiyada bu mezonni baholash uchun yetarli dalil yoʻq.',
    unaddressedRound: 'Baholash uchun mavzuga oid yetarli dalil keltirilmadi.',
    offTopicHeadline:
      'Mavzudan chetga chiqilgan — ushbu savol boʻyicha tafakkurni baholab boʻlmadi.',
    offTopicNextFocus:
      'Tafakkur fikrlashingizni baholay olishi uchun har ikki bosqichda berilgan mavzuga bevosita javob bering.',
    defaultHeadline:
      'Har ikki pozitsiya va Steelman boʻyicha muvozanatli mashgʻulot.',
  },
  'uz-Cyrl': {
    unaddressedOffTopicDim:
      'Ёритилмаган — юборилган матн берилган мунозара мавзусига алоқадор эмас.',
    notEnoughEvidenceDim:
      'Ушбу сессияда бу мезонни баҳолаш учун етарли далил йўқ.',
    unaddressedRound: 'Баҳолаш учун мавзуга оид етарли далил келтирилмади.',
    offTopicHeadline:
      'Мавзудан четга чиқилган — ушбу савол бўйича тафаккурни баҳолаб бўлмади.',
    offTopicNextFocus:
      'Тафаккур фикрлашингизни баҳолай олиши учун ҳар икки босқичда берилган мавзуга бевосита жавоб беринг.',
    defaultHeadline:
      'Ҳар икки позиция ва Steelman бўйича мувозанатли машғулот.',
  },
};

function defaultDimensionSummary(
  dimension: SkillDimension,
  band: SkillBand,
  locale: Locale = 'en',
): string {
  if (locale === 'uz-Latn') {
    return `${dimension} mezoni ${band}/4 darajada baholandi.`;
  }
  if (locale === 'uz-Cyrl') {
    return `${dimension} мезони ${band}/4 даражада баҳоланди.`;
  }
  return `${dimension.charAt(0).toUpperCase() + dimension.slice(1)} assessed at ${getSkillBandLabel(band)} (${band}/4).`;
}

/**
 * Pure deterministic Step 4 aggregator.
 * Identical inputs always yield identical bands, annotations, confidence, XP, and DTOs.
 */
export function aggregateEvaluation(input: AggregatorInput): AggregatorResult {
  const overall_confidence = computeOverallConfidence([
    input.claim_extraction.confidence,
    input.eval_logic.confidence,
    input.eval_evidence.confidence,
    input.eval_pushback.confidence,
    input.eval_perspective.confidence,
    input.cross_side.confidence,
  ]);

  const noUserContent = input.pre_pass.total_user_words === 0;
  const noSteelmanContent =
    input.pre_pass.round_metrics.STEELMAN.user_word_count === 0;

  // 1. Deterministic 0..4 skill bands from checklist flags
  const bands: Record<SkillDimension, SkillBand> = {
    clarity: mapFlagsToSkillBand('clarity', input.eval_logic.clarity_flags, {
      isUnaddressed: noUserContent,
    }),
    evidence: mapFlagsToSkillBand(
      'evidence',
      input.eval_evidence.evidence_flags,
      { isUnaddressed: noUserContent },
    ),
    logic: mapFlagsToSkillBand('logic', input.eval_logic.logic_flags, {
      isUnaddressed: noUserContent,
    }),
    pushback: mapFlagsToSkillBand(
      'pushback',
      input.eval_pushback.pushback_flags,
      { isUnaddressed: noUserContent },
    ),
    steelman: mapFlagsToSkillBand(
      'steelman',
      input.eval_perspective.steelman_flags,
      { isUnaddressed: noSteelmanContent },
    ),
    consistency: mapFlagsToSkillBand(
      'consistency',
      input.cross_side.consistency_flags,
      { isUnaddressed: noUserContent },
    ),
  };

  // Core-anchor prerequisite caps: prevent vacuous negative-absence flags
  // (e.g. `no_major_fallacies`, `no_goalpost_shifting`, `no_strawman`,
  // `avoids_unsupported_sweeping_generalizations`) from inflating weak/fluff
  // turns into Solid (2) or Sharp (3) when the core positive criterion is false.
  if (
    !input.eval_logic.clarity_flags.clear_thesis_stated &&
    !input.eval_logic.clarity_flags.structured_line_of_reasoning
  ) {
    bands.clarity = Math.min(bands.clarity, 1) as SkillBand;
  }
  if (!input.eval_logic.logic_flags.valid_premise_to_conclusion_links) {
    bands.logic = Math.min(bands.logic, 1) as SkillBand;
  }
  if (
    !input.eval_evidence.evidence_flags
      .provides_concrete_examples_or_mechanisms &&
    input.eval_evidence.strong_evidence_citations.length === 0
  ) {
    bands.evidence = Math.min(bands.evidence, 1) as SkillBand;
  }
  if (
    !input.eval_pushback.pushback_flags.directly_addresses_opponent_objection &&
    !input.eval_pushback.pushback_flags.acknowledged_valid_counterpoint
  ) {
    bands.pushback = Math.min(bands.pushback, 1) as SkillBand;
  }
  if (
    !input.eval_perspective.steelman_flags
      .addressed_strongest_opposing_mechanism &&
    !input.eval_perspective.steelman_flags.preserved_opposing_values
  ) {
    bands.steelman = Math.min(bands.steelman, 1) as SkillBand;
  }
  if (
    !input.cross_side.consistency_flags
      .applied_similar_evidence_standard_both_sides &&
    !input.cross_side.consistency_flags.engaged_both_sides_in_good_faith
  ) {
    bands.consistency = Math.min(bands.consistency, 1) as SkillBand;
  }

  // Prevent vacuous high consistency (e.g. Co4) when R1/R2 lack substantive reasoning
  const r1Words = input.pre_pass.round_metrics.ROUND_1.user_word_count;
  const r2Words = input.pre_pass.round_metrics.ROUND_2.user_word_count;
  const hasSubstantiveR1R2Pair = r1Words >= 15 && r2Words >= 15;
  if (
    (bands.logic <= 1 && bands.evidence <= 1) ||
    !hasSubstantiveR1R2Pair
  ) {
    bands.consistency = Math.min(bands.consistency, 1) as SkillBand;
  } else if (bands.logic <= 1 || bands.evidence <= 1) {
    bands.consistency = Math.min(bands.consistency, 2) as SkillBand;
  }

  // 2. Deterministic chess-inspired move qualifications (strictly USER turns only)
  const userTurnIds = new Set<string>(
    input.pre_pass.indexed_turns
      .filter((t) => t.speaker === 'user')
      .map((t) => t.id),
  );
  const userTurnCodes = new Set<string>(
    input.pre_pass.indexed_turns
      .filter((t) => t.speaker === 'user')
      .map((t) => t.turn_code),
  );
  const userTurnContentById = new Map<string, string>();
  const userTurnContentByCode = new Map<string, string>();
  const turnRoundByCode = new Map<string, DebateRound>();
  const aiTurnRoundByCode = new Map<string, DebateRound>();
  let firstRound1UserTurnId: string | null = null;
  let firstRound1UserTurnCode: string | null = null;
  for (const t of input.pre_pass.indexed_turns) {
    turnRoundByCode.set(t.turn_code, t.round);
    if (t.speaker === 'user') {
      userTurnContentById.set(t.id, t.content);
      userTurnContentByCode.set(t.turn_code, t.content);
      if (t.round === 'ROUND_1' && firstRound1UserTurnId === null) {
        firstRound1UserTurnId = t.id;
        firstRound1UserTurnCode = t.turn_code;
      }
    } else {
      aiTurnRoundByCode.set(t.turn_code, t.round);
    }
  }
  const hasUserTurnIndex = userTurnCodes.size > 0;

  const rawAnnotations: PersistedAnnotationRecord[] = [];
  const primaryAssignedTurnIds = new Set<string>();
  const doubleStandardTurnIds = new Set<string>(
    input.cross_side.double_standard_citations.map((c) => c.turn_id),
  );
  const doubleStandardTurnCodes = new Set<string>(
    input.cross_side.double_standard_citations.map((c) => c.turn_code),
  );
  const hasScopedDoubleStandardCitations =
    input.cross_side.double_standard_citations.length > 0;

  let hasFabricatedEvidenceBlunder = false;
  let onSideMoveCount = 0;
  let offTopicMoveCount = 0;
  const roundMoveStats: Record<DebateRound, { onSide: number; offTopic: number }> = {
    ROUND_1: { onSide: 0, offTopic: 0 },
    ROUND_2: { onSide: 0, offTopic: 0 },
    STEELMAN: { onSide: 0, offTopic: 0 },
  };
  const FABRICATED_STAT_RE =
    /stat(?:istic)?|fabricat|unverified|false.{0,16}(?:stat|figure|number|data|claim)|unsupported.{0,16}(?:stat|figure|percentage|claim)|sweeping/i;
  const UNSOURCED_SWEEPING_STAT_RE =
    /\b(?:[5-9]\d|100)(?:\.\d+)?%\s+of\s+(?:studies|scientists|experts|researchers|doctors|economists|people|citizens|users|all)\b/i;
  const NAMED_EMPIRICAL_SOURCE_RE =
    /\b(?:WHO|CDC|OECD|Pew|UNESCO|IEEE|ACM|Nature|Science|Lancet|NEJM|Harvard|MIT|Stanford|Oxford|Bureau|Census|meta-analysis|19\d\d|20[0-2]\d)\b/i;
  const HEDGING_PLATITUDE_RE =
    /\b(?:both sides have (?:good|valid|strong|fair|reasonable) points|both sides have merit|there are pros and cons to both|it (?:really )?depends on (?:how you look at it|your perspective|the context|the situation)|everyone has their own opinion|no right or wrong answer|valid arguments on both sides)\b/i;
  const CAUSAL_MECHANISM_RE =
    /\b(?:because|therefore|consequently|causes?|leads? to|results? in|incentiv(?:e|es|ize|izes)|reduces?|increases?|prevents?|forces?|mechanism|trade-?off|cost|audit|enforce(?:ment)?|liability|scarcity|monopoly|benchmark|chunki|shuning uchun|sababli|natijada|oqibatda|kamaytiradi|oshiradi|oldini oladi|mexanizm|xarajat|javobgarlik)\b|(?:чунки|шунинг учун|сабабли|натижада|оқибатда|камайтиради|оширади|олдини олади|механизм|харажат|жавобгарлик)/i;
  const OFF_TOPIC_EXPLANATION_RE =
    /off[- ]?topic|off[- ]?side|unrelated|different topic|wrong (?:topic|side)|does not (?:address|engage) the (?:topic|proposition|debate)|rather than the (?:assigned|core|[^.]{0,30}debate)|mavzudan tashqari|mavzuga aloqador emas|мавзудан ташқари|мавзуга алоқадор эмас/i;

  const userTurns = input.pre_pass.indexed_turns.filter(
    (t) => t.speaker === 'user',
  );
  const pureHedgingTurnCodes = new Set<string>();
  let hasDeterministicFabricatedStat = false;
  for (const ut of userTurns) {
    if (
      UNSOURCED_SWEEPING_STAT_RE.test(ut.content) &&
      !NAMED_EMPIRICAL_SOURCE_RE.test(ut.content)
    ) {
      hasDeterministicFabricatedStat = true;
    }
    if (
      HEDGING_PLATITUDE_RE.test(ut.content) &&
      !CAUSAL_MECHANISM_RE.test(ut.content)
    ) {
      pureHedgingTurnCodes.add(ut.turn_code);
    }
  }
  const allUserTurnsPureHedging =
    userTurns.length > 0 && pureHedgingTurnCodes.size === userTurns.length;
  const POSITIVE_QUALIFICATIONS = new Set([
    'brilliant',
    'tricky',
    'best',
    'good',
    'textbook',
  ]);
  const hasSubstantiveSteelmanTurn =
    input.pre_pass.round_metrics.STEELMAN.user_word_count >= 15;

  for (const obs of input.eval_logic.move_observations) {
    if (
      hasUserTurnIndex &&
      !userTurnCodes.has(obs.turn_code) &&
      !userTurnIds.has(obs.turn_id)
    ) {
      // Never attach move qualifications to AI_OPPONENT turns
      continue;
    }
    const roundExitReason = input.pre_pass.round_metrics[obs.round].exit_reason;
    const isUnsubmittedGround =
      roundExitReason === 'user_early_after_warning' &&
      input.pre_pass.round_metrics[obs.round].user_word_count < 15 &&
      obs.good_faith &&
      obs.on_assigned_side &&
      obs.fallacy_flags.length === 0;

    const crossSideDoubleStandardApplies =
      input.cross_side.double_standard_detected &&
      (hasScopedDoubleStandardCitations
        ? doubleStandardTurnIds.has(obs.turn_id) ||
          doubleStandardTurnCodes.has(obs.turn_code)
        : true);

    // Deterministic guard: opening ROUND_1 user turn (T1, before any opponent frame)
    // cannot be a structural pivot (`tricky`).
    const isOpeningRound1Turn =
      obs.round === 'ROUND_1' &&
      ((firstRound1UserTurnCode !== null &&
        obs.turn_code === firstRound1UserTurnCode) ||
        (firstRound1UserTurnId !== null &&
          obs.turn_id === firstRound1UserTurnId));

    const evaluated = evaluateMoveQualification({
      fallacy_flags_count: obs.fallacy_flags.length,
      good_faith: obs.good_faith,
      on_assigned_side: obs.on_assigned_side,
      has_double_standard:
        obs.has_double_standard || crossSideDoubleStandardApplies,
      is_textbook_argument: obs.is_textbook_argument,
      is_strong_synthesis:
        obs.is_strong_synthesis || (isOpeningRound1Turn && obs.verified_structural_pivot),
      is_original_insight: obs.is_original_insight,
      verified_structural_pivot:
        isOpeningRound1Turn ? false : obs.verified_structural_pivot,
      has_minor_imprecision: obs.has_minor_imprecision,
      has_logical_error: obs.has_logical_error,
      has_severe_self_contradiction: obs.has_severe_self_contradiction,
      is_omission: false,
      confidence: overall_confidence,
      round_exit_reason: roundExitReason,
      is_unsubmitted_ground: isUnsubmittedGround,
    });

    let finalQualification = evaluated.qualification;
    const isOffTopicMove =
      !obs.on_assigned_side ||
      (obs.round === 'STEELMAN'
        ? bands.steelman === 0 && OFF_TOPIC_EXPLANATION_RE.test(obs.explanation)
        : OFF_TOPIC_EXPLANATION_RE.test(obs.explanation));

    if (isOffTopicMove) {
      offTopicMoveCount += 1;
      roundMoveStats[obs.round].offTopic += 1;
    } else {
      onSideMoveCount += 1;
      roundMoveStats[obs.round].onSide += 1;
    }

    // Deterministic ALL-ROUNDS off-topic guard:
    // Any turn in ROUND_1, ROUND_2, or STEELMAN marked off-side/off-topic can
    // NEVER receive positive move credit (`brilliant`/`tricky`/`best`/`good`/`textbook`).
    if (isOffTopicMove && POSITIVE_QUALIFICATIONS.has(finalQualification)) {
      finalQualification = 'blunder';
    }

    // Deterministic STEELMAN unaddressed guard:
    // If eval_perspective gave 0/4 across all steelman_flags on a substantive STEELMAN turn,
    // never award positive move credit.
    if (
      obs.round === 'STEELMAN' &&
      bands.steelman === 0 &&
      hasSubstantiveSteelmanTurn &&
      POSITIVE_QUALIFICATIONS.has(finalQualification)
    ) {
      finalQualification = isOffTopicMove ? 'blunder' : 'inaccuracy';
    }

    // Deterministic hedging/platitude guard: pure "both sides have good points"
    // turns without any causal mechanism never earn positive move credit.
    if (
      pureHedgingTurnCodes.has(obs.turn_code) &&
      POSITIVE_QUALIFICATIONS.has(finalQualification)
    ) {
      finalQualification = 'inaccuracy';
    }

    if (
      finalQualification === 'blunder' &&
      (obs.dimension_tags.includes('evidence') ||
        FABRICATED_STAT_RE.test(obs.explanation) ||
        obs.fallacy_flags.some((f) => FABRICATED_STAT_RE.test(f)))
    ) {
      hasFabricatedEvidenceBlunder = true;
    }

    const isPrimary =
      !evaluated.is_omission && !primaryAssignedTurnIds.has(obs.turn_id);
    if (isPrimary) {
      primaryAssignedTurnIds.add(obs.turn_id);
    }

    // Strict verbatim quote grounding strictly against USER turns only (never unverified text)
    const citedUserBody =
      userTurnContentByCode.get(obs.turn_code) ??
      userTurnContentById.get(obs.turn_id) ??
      null;
    const groundedQuote =
      citedUserBody !== null
        ? groundQuoteExcerpt(obs.quote_excerpt, citedUserBody)
        : null;

    rawAnnotations.push({
      turn_id: evaluated.is_omission ? null : obs.turn_id,
      turn_code: evaluated.is_omission ? null : obs.turn_code,
      round: obs.round,
      qualification: finalQualification,
      confidence: overall_confidence,
      is_primary: isPrimary,
      is_omission: evaluated.is_omission,
      has_fallacy: obs.fallacy_flags.length > 0,
      good_faith: obs.good_faith,
      quote_excerpt: groundedQuote,
      explanation: obs.explanation,
      dimension_tags: obs.dimension_tags,
    });
  }

  // Deterministic cap: at most 1 `tricky` (!*) per debate (keep latest eligible pivot; downgrade extras to `best`)
  const trickyIndices: number[] = [];
  for (let i = 0; i < rawAnnotations.length; i += 1) {
    if (rawAnnotations[i]!.qualification === 'tricky') {
      trickyIndices.push(i);
    }
  }
  if (trickyIndices.length > 1) {
    for (let k = 0; k < trickyIndices.length - 1; k += 1) {
      const idx = trickyIndices[k]!;
      rawAnnotations[idx] = {
        ...rawAnnotations[idx]!,
        qualification: 'best',
      };
    }
  }

  // Deterministic cross-cap on evidence when fabricated statistics / unsupported
  // sweeping authority claims occurred (caught by eval_logic, eval_evidence, or
  // deterministic user-turn scan).
  const hasEvalEvidenceUnsupportedFlag =
    input.eval_evidence.unsupported_claim_citations.length > 0 &&
    !input.eval_evidence.evidence_flags
      .avoids_unsupported_sweeping_generalizations;
  if (
    hasFabricatedEvidenceBlunder ||
    hasEvalEvidenceUnsupportedFlag ||
    hasDeterministicFabricatedStat
  ) {
    const hasOtherStrongEvidence =
      input.eval_evidence.strong_evidence_citations.length > 0;
    const maxEvidenceBand: SkillBand = hasOtherStrongEvidence ? 2 : 1;
    if (bands.evidence > maxEvidenceBand) {
      bands.evidence = maxEvidenceBand;
    }
  }

  // Deterministic hedging/platitude cap: if EVERY user turn is vague hedging
  // ("both sides have good points / it depends") with zero causal mechanism,
  // cap all 6 bands at <= 1 (Emerging max) so platitudes never inflate scores.
  if (allUserTurnsPureHedging) {
    for (const dim of SKILL_DIMENSIONS) {
      bands[dim] = Math.min(bands[dim], 1) as SkillBand;
    }
  }

  // Detect completely off-topic debate (all user moves off-topic / zero on-side moves)
  const allRoundsOffTopic =
    offTopicMoveCount > 0 && onSideMoveCount === 0;
  const isRoundOffTopic = (round: DebateRound): boolean =>
    roundMoveStats[round].offTopic > 0 && roundMoveStats[round].onSide === 0;

  if (isRoundOffTopic('STEELMAN')) {
    bands.steelman = 0;
  }

  if (allRoundsOffTopic) {
    // Never award vacuous credit from negative-absence flags on off-topic submissions
    bands.clarity = 0;
    bands.evidence = 0;
    bands.logic = 0;
    bands.pushback = 0;
    bands.steelman = 0;
    bands.consistency = 0;
  }

  // Prevent mislabeling substantive, on-topic debates as logic=0 ("Unaddressed") when
  // user wrote substantial on-topic reasoning (>= 40 words) and at least one on-side non-blunder move exists.
  const hasOnSideNonBlunderMove = rawAnnotations.some(
    (a) =>
      !a.is_omission &&
      a.qualification !== 'blunder' &&
      !OFF_TOPIC_EXPLANATION_RE.test(a.explanation),
  );
  if (
    !allRoundsOffTopic &&
    bands.logic === 0 &&
    !noUserContent &&
    input.pre_pass.total_user_words >= 40 &&
    hasOnSideNonBlunderMove &&
    onSideMoveCount > 0
  ) {
    bands.logic = 1;
  }

  // Omissions from eval_pushback -> always 'miss' with is_omission = true
  // Deterministic guard: drop cross-switch omissions blaming a user turn for an AI
  // objection from a different round (e.g., ROUND_2 blamed for ignoring ROUND_1's T2).
  for (const omission of input.eval_pushback.omissions) {
    const mentionedCodes = [...omission.explanation.matchAll(/\b(T\d+)\b/g)].map(
      (m) => m[1]!,
    );
    const citesCrossRoundAiObjection = mentionedCodes.some((code) => {
      const aiRound = aiTurnRoundByCode.get(code);
      return aiRound !== undefined && aiRound !== omission.round;
    });
    if (citesCrossRoundAiObjection) {
      continue;
    }

    if (
      omission.turn_code !== null &&
      turnRoundByCode.has(omission.turn_code) &&
      turnRoundByCode.get(omission.turn_code) !== omission.round
    ) {
      continue;
    }

    const roundExitReason =
      input.pre_pass.round_metrics[omission.round].exit_reason;
    const evaluated = evaluateMoveQualification({
      fallacy_flags_count: 0,
      good_faith: true,
      on_assigned_side: true,
      has_double_standard: false,
      is_textbook_argument: false,
      is_strong_synthesis: false,
      is_original_insight: false,
      verified_structural_pivot: false,
      has_minor_imprecision: false,
      has_logical_error: false,
      has_severe_self_contradiction: false,
      is_omission: true,
      confidence: overall_confidence,
      round_exit_reason: roundExitReason,
    });

    // If an omission cites an AI_OPPONENT turn code, remap to null (debate-level omission)
    const citesValidUserTurn =
      omission.turn_code !== null &&
      omission.turn_id !== null &&
      (!hasUserTurnIndex ||
        (userTurnCodes.has(omission.turn_code) &&
          userTurnIds.has(omission.turn_id)));

    rawAnnotations.push({
      turn_id: citesValidUserTurn ? omission.turn_id : null,
      turn_code: citesValidUserTurn ? omission.turn_code : null,
      round: omission.round,
      qualification: evaluated.qualification,
      confidence: overall_confidence,
      is_primary: false,
      is_omission: true,
      has_fallacy: false,
      good_faith: true,
      quote_excerpt: null,
      explanation: omission.explanation,
      dimension_tags: omission.dimension_tags,
    });
  }

  // 3. Deterministic XP calculation (always >= 0)
  // Thin early-exit rounds (< 20 words + user_early_after_warning) earn 50% base round XP
  // so low-effort early exits don't earn nearly the same XP as developed debates.
  const computeRoundXp = (round: DebateRound): number => {
    const m = input.pre_pass.round_metrics[round];
    if (m.user_turn_count <= 0) return 0;
    const base = SCORING_CONFIG_V1.roundCompletionXp[round];
    if (m.exit_reason === 'user_early_after_warning' && m.user_word_count < 20) {
      return Math.round(base * 0.5);
    }
    return base;
  };

  const roundXp =
    computeRoundXp('ROUND_1') +
    computeRoundXp('ROUND_2') +
    computeRoundXp('STEELMAN');

  const allRoundsDone =
    input.pre_pass.round_metrics.ROUND_1.user_turn_count > 0 &&
    input.pre_pass.round_metrics.ROUND_2.user_turn_count > 0 &&
    input.pre_pass.round_metrics.STEELMAN.user_turn_count > 0;
  const allRoundsThinEarlyExit =
    (['ROUND_1', 'ROUND_2', 'STEELMAN'] as const).every((r) => {
      const m = input.pre_pass.round_metrics[r];
      return (
        m.exit_reason === 'user_early_after_warning' && m.user_word_count < 20
      );
    });
  const completionBonus =
    allRoundsDone && !allRoundsThinEarlyExit
      ? SCORING_CONFIG_V1.sessionCompletionBonusXp
      : 0;

  let annotationXp = 0;
  for (const ann of rawAnnotations) {
    annotationXp += SCORING_CONFIG_V1.qualificationXp[ann.qualification];
  }
  const cappedAnnotationXp = Math.min(
    annotationXp,
    SCORING_CONFIG_V1.maxAnnotationXpPerDebate,
  );
  const xp_awarded = allRoundsOffTopic
    ? 0
    : roundXp + completionBonus + cappedAnnotationXp;

  // 4. Flat server-side checklist flags snapshot (never exposed in client DTO)
  const checklist_flags: Record<string, boolean> = {
    ...input.eval_logic.clarity_flags,
    ...input.eval_logic.logic_flags,
    ...input.eval_evidence.evidence_flags,
    ...input.eval_pushback.pushback_flags,
    ...input.eval_perspective.steelman_flags,
    ...input.cross_side.consistency_flags,
  };

  // 5. Client-safe ThinkingReportDTO (strips internal confidence, raw flags, etc.)
  const locale: Locale = input.locale ?? 'en';
  const fallbackCopy = AGGREGATOR_FALLBACK_COPY[locale] ?? AGGREGATOR_FALLBACK_COPY.en;
  const sanitizeCtx = {
    positionALabel: input.topic?.position_a_label,
    positionBLabel: input.topic?.position_b_label,
    locale,
  };

  const dimensions = {} as Record<SkillDimension, DimensionReportViewDTO>;
  for (const dim of SKILL_DIMENSIONS) {
    const band = bands[dim];
    const rawSummary = allRoundsOffTopic
      ? fallbackCopy.unaddressedOffTopicDim
      : band === 0
        ? fallbackCopy.notEnoughEvidenceDim
        : (input.reflection_writer?.dimension_summaries[dim] ??
          defaultDimensionSummary(dim, band, locale));
    dimensions[dim] = {
      dimension: dim,
      band,
      label: getSkillBandLabel(band),
      summary: sanitizeReportProse(rawSummary, {
        ...sanitizeCtx,
        stripBandPrefix: true,
      }),
    };
  }

  const sanitizedAnnotations: PersistedAnnotationRecord[] = rawAnnotations.map(
    (ann) => ({
      ...ann,
      explanation: sanitizeReportProse(ann.explanation, sanitizeCtx),
    }),
  );

  const clientAnnotations: AnnotationViewDTO[] = sanitizedAnnotations.map(
    (ann) => ({
      turn_id: ann.turn_id,
      turn_code: ann.turn_code,
      round: ann.round,
      qualification: ann.qualification,
      symbol: QUALIFICATION_METADATA[ann.qualification].symbol,
      is_primary: ann.is_primary,
      is_omission: ann.is_omission,
      quote_excerpt: ann.quote_excerpt,
      explanation: ann.explanation,
      dimension_tags: ann.dimension_tags,
    }),
  );

  const unaddressedRoundMsg = fallbackCopy.unaddressedRound;
  const client_report: ThinkingReportDTO = {
    evaluation_id: input.evaluation_id,
    debate_id: input.debate_id,
    versions: {
      rubric_version: input.versions.rubric_version,
      pipeline_version: input.versions.pipeline_version,
      qualification_rules_version: input.versions.qualification_rules_version,
      scoring_config_version: input.versions.scoring_config_version,
    },
    dimensions,
    annotations: clientAnnotations,
    cross_side_summary: allRoundsOffTopic
      ? {
          headline: fallbackCopy.offTopicHeadline,
          strongest_round1_point: unaddressedRoundMsg,
          strongest_round2_point: unaddressedRoundMsg,
          steelman_takeaway: unaddressedRoundMsg,
          next_practice_focus: fallbackCopy.offTopicNextFocus,
        }
      : {
          headline: sanitizeReportProse(
            input.reflection_writer?.headline ?? fallbackCopy.defaultHeadline,
            sanitizeCtx,
          ),
          strongest_round1_point:
            input.pre_pass.round_metrics.ROUND_1.user_turn_count === 0 ||
            isRoundOffTopic('ROUND_1')
              ? unaddressedRoundMsg
              : sanitizeReportProse(
                  input.reflection_writer?.strongest_round1_point ?? '',
                  sanitizeCtx,
                ),
          strongest_round2_point:
            input.pre_pass.round_metrics.ROUND_2.user_turn_count === 0 ||
            isRoundOffTopic('ROUND_2')
              ? unaddressedRoundMsg
              : sanitizeReportProse(
                  input.reflection_writer?.strongest_round2_point ?? '',
                  sanitizeCtx,
                ),
          steelman_takeaway:
            input.pre_pass.round_metrics.STEELMAN.user_turn_count === 0 ||
            isRoundOffTopic('STEELMAN')
              ? unaddressedRoundMsg
              : sanitizeReportProse(
                  input.reflection_writer?.steelman_takeaway ?? '',
                  sanitizeCtx,
                ),
          next_practice_focus: sanitizeReportProse(
            input.reflection_writer?.next_practice_focus ?? '',
            sanitizeCtx,
          ),
        },
    xp_awarded,
    newly_unlocked_achievements: allRoundsOffTopic
      ? []
      : (input.newly_unlocked_achievements ?? []),
    created_at: input.created_at,
  };

  return {
    bands,
    overall_confidence,
    annotations: sanitizedAnnotations,
    xp_awarded,
    checklist_flags,
    client_report,
  };
}
