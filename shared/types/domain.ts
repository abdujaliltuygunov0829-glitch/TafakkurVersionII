// =============================================================================
// Project TAFAKKUR — Canonical Domain Types & Client-Safe DTOs
// Strictly decoupled from UI/visual layers (`src/visuals/`, `src/components/`).
// All unions match `supabase/migrations/001_init.sql` enums verbatim.
// =============================================================================

export const SUPPORTED_LOCALES = ['en', 'uz-Latn', 'uz-Cyrl'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

export function isSupportedLocale(value: unknown): value is Locale {
  return (
    typeof value === 'string' &&
    (SUPPORTED_LOCALES as readonly string[]).includes(value)
  );
}

export const DEBATE_STATUSES = [
  'INTRO',
  'ROUND_1',
  'SWITCH',
  'ROUND_2',
  'STEELMAN',
  'EVALUATING',
  'REFLECTION',
  'COMPLETE',
  'ABANDONED',
] as const;
export type DebateStatus = (typeof DEBATE_STATUSES)[number];

export const DEBATE_POSITIONS = ['POSITION_A', 'POSITION_B'] as const;
export type DebatePosition = (typeof DEBATE_POSITIONS)[number];

export const DEBATE_ROUNDS = ['ROUND_1', 'ROUND_2', 'STEELMAN'] as const;
export type DebateRound = (typeof DEBATE_ROUNDS)[number];

export const TURN_SPEAKERS = ['user', 'ai'] as const;
export type TurnSpeaker = (typeof TURN_SPEAKERS)[number];

export const READINESS_FLAGS = ['thin', 'partial', 'developed'] as const;
export type ReadinessFlag = (typeof READINESS_FLAGS)[number];

export const EXIT_REASONS = [
  'user_normal',
  'user_early_after_warning',
  'safety_ceiling',
] as const;
export type ExitReason = (typeof EXIT_REASONS)[number];

export const ARGUMENT_QUALIFICATIONS = [
  'textbook',
  'good',
  'best',
  'brilliant',
  'tricky',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
] as const;
export type ArgumentQualification = (typeof ARGUMENT_QUALIFICATIONS)[number];

export const CONFIDENCE_LEVELS = ['high', 'medium', 'low'] as const;
export type ConfidenceLevel = (typeof CONFIDENCE_LEVELS)[number];

export const TOPIC_CATEGORIES = [
  'technology',
  'education',
  'ethics',
  'work',
  'society',
  'philosophy',
] as const;
export type TopicCategory = (typeof TOPIC_CATEGORIES)[number];

export const TOPIC_DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type TopicDifficulty = (typeof TOPIC_DIFFICULTIES)[number];

export const ACHIEVEMENT_RARITIES = [
  'common',
  'rare',
  'very_rare',
  'exceptional',
  'legendary',
] as const;
export type AchievementRarity = (typeof ACHIEVEMENT_RARITIES)[number];

export const PIPELINE_STAGES = [
  'debate_turn',
  'claim_extraction',
  'eval_logic',
  'eval_evidence',
  'eval_pushback',
  'eval_perspective',
  'cross_side',
  'reflection_writer',
] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export const AI_CALL_STATUSES = [
  'ok',
  'retry',
  'rate_limited',
  'malformed_json',
  'error',
] as const;
export type AICallStatus = (typeof AI_CALL_STATUSES)[number];

// -----------------------------------------------------------------------------
// Skill Dimensions (6 exact keys) & Discrete Bands (0..4)
// -----------------------------------------------------------------------------

export const SKILL_DIMENSIONS = [
  'clarity',
  'evidence',
  'logic',
  'pushback',
  'steelman',
  'consistency',
] as const;
export type SkillDimension = (typeof SKILL_DIMENSIONS)[number];

export type SkillBand = 0 | 1 | 2 | 3 | 4;

export const SKILL_BAND_LABELS = [
  'Unaddressed',
  'Emerging',
  'Solid',
  'Sharp',
  'Exemplary',
] as const;
export type SkillBandLabel = (typeof SKILL_BAND_LABELS)[number];

export const SKILL_BAND_LABEL_MAP: Readonly<Record<SkillBand, SkillBandLabel>> = {
  0: 'Unaddressed',
  1: 'Emerging',
  2: 'Solid',
  3: 'Sharp',
  4: 'Exemplary',
};

export function getSkillBandLabel(band: SkillBand): SkillBandLabel {
  return SKILL_BAND_LABEL_MAP[band];
}

// -----------------------------------------------------------------------------
// Chess-Inspired Argument Qualification Metadata
// -----------------------------------------------------------------------------

export type QualificationPolarity = 'positive' | 'neutral' | 'negative';

export interface QualificationMeta {
  readonly code: ArgumentQualification;
  readonly symbol: string;
  readonly label: string;
  readonly polarity: QualificationPolarity;
  readonly isOmissionOnly: boolean;
  readonly requiresHighConfidence: boolean;
  readonly rank: number;
}

export const QUALIFICATION_METADATA: Readonly<
  Record<ArgumentQualification, QualificationMeta>
> = {
  tricky: {
    code: 'tricky',
    symbol: '!*',
    label: 'Tricky',
    polarity: 'positive',
    isOmissionOnly: false,
    requiresHighConfidence: true,
    rank: 9,
  },
  brilliant: {
    code: 'brilliant',
    symbol: '!!',
    label: 'Brilliant',
    polarity: 'positive',
    isOmissionOnly: false,
    requiresHighConfidence: true,
    rank: 8,
  },
  best: {
    code: 'best',
    symbol: 'B',
    label: 'Best',
    polarity: 'positive',
    isOmissionOnly: false,
    requiresHighConfidence: false,
    rank: 7,
  },
  good: {
    code: 'good',
    symbol: 'G',
    label: 'Good',
    polarity: 'positive',
    isOmissionOnly: false,
    requiresHighConfidence: false,
    rank: 6,
  },
  textbook: {
    code: 'textbook',
    symbol: 'BK',
    label: 'Textbook',
    polarity: 'neutral',
    isOmissionOnly: false,
    requiresHighConfidence: false,
    rank: 5,
  },
  inaccuracy: {
    code: 'inaccuracy',
    symbol: '?!',
    label: 'Inaccuracy',
    polarity: 'negative',
    isOmissionOnly: false,
    requiresHighConfidence: false,
    rank: 4,
  },
  miss: {
    code: 'miss',
    symbol: 'MS',
    label: 'Miss',
    polarity: 'negative',
    isOmissionOnly: true,
    requiresHighConfidence: false,
    rank: 3,
  },
  mistake: {
    code: 'mistake',
    symbol: '?',
    label: 'Mistake',
    polarity: 'negative',
    isOmissionOnly: false,
    requiresHighConfidence: false,
    rank: 2,
  },
  blunder: {
    code: 'blunder',
    symbol: '??',
    label: 'Blunder',
    polarity: 'negative',
    isOmissionOnly: false,
    requiresHighConfidence: false,
    rank: 1,
  },
};

// -----------------------------------------------------------------------------
// Achievement Codes (9 Canonical Achievements)
// -----------------------------------------------------------------------------

export const ACHIEVEMENT_CODES = [
  'curious_mind',
  'perspective_shifter',
  'assumption_hunter',
  'steelmancer',
  'equal_standards',
  'devils_advocate',
  'intellectual_humility',
  'tactician',
  'tafakkur',
] as const;
export type AchievementCode = (typeof ACHIEVEMENT_CODES)[number];

// -----------------------------------------------------------------------------
// Client-Safe DTOs
// Explicitly exclude server-only fields:
//   - hidden_criteria_json, eval_guidance_json, common_args_json, counterargs_json
//   - raw sub-check flags, internal confidence, has_fallacy/good_faith internal flags
// -----------------------------------------------------------------------------

export interface TopicViewDTO {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly category: TopicCategory;
  readonly difficulty: TopicDifficulty;
  readonly neutral_context: string;
  readonly position_a_label: string;
  readonly position_b_label: string;
}

export interface TurnViewDTO {
  readonly id: string;
  readonly debate_id: string;
  readonly round: DebateRound;
  readonly turn_index: number;
  readonly turn_code: string;
  readonly speaker: TurnSpeaker;
  readonly position: DebatePosition;
  readonly content: string;
  readonly word_count: number;
  readonly created_at: string;
}

export interface DebateViewDTO {
  readonly id: string;
  readonly topic: TopicViewDTO;
  readonly assigned_round1_position: DebatePosition;
  readonly status: DebateStatus;
  readonly round1_exit_reason: ExitReason | null;
  readonly round2_exit_reason: ExitReason | null;
  readonly steelman_exit_reason: ExitReason | null;
  readonly round1_readiness: ReadinessFlag | null;
  readonly round2_readiness: ReadinessFlag | null;
  readonly steelman_readiness: ReadinessFlag | null;
  readonly user_reflection_text: string | null;
  readonly completed_at: string | null;
  readonly abandoned_at: string | null;
  readonly abandoned_from_status: DebateStatus | null;
  readonly turns: readonly TurnViewDTO[];
  readonly created_at: string;
  readonly updated_at: string;
}

export interface AnnotationViewDTO {
  readonly turn_id: string | null;
  readonly turn_code: string | null;
  readonly round: DebateRound;
  readonly qualification: ArgumentQualification;
  readonly symbol: string;
  readonly is_primary: boolean;
  readonly is_omission: boolean;
  readonly quote_excerpt: string | null;
  readonly explanation: string;
  readonly dimension_tags: readonly SkillDimension[];
}

export interface DimensionReportViewDTO {
  readonly dimension: SkillDimension;
  readonly band: SkillBand;
  readonly label: SkillBandLabel;
  readonly summary: string;
}

export interface AchievementBadgeViewDTO {
  readonly code: AchievementCode;
  readonly name: string;
  readonly rarity: AchievementRarity;
  readonly public_description: string;
}

export interface ThinkingReportDTO {
  readonly evaluation_id: string;
  readonly debate_id: string;
  readonly versions: {
    readonly rubric_version: string;
    readonly pipeline_version: string;
    readonly qualification_rules_version: string;
    readonly scoring_config_version: string;
  };
  readonly dimensions: Readonly<Record<SkillDimension, DimensionReportViewDTO>>;
  readonly annotations: readonly AnnotationViewDTO[];
  readonly cross_side_summary: {
    readonly headline: string;
    readonly strongest_round1_point: string;
    readonly strongest_round2_point: string;
    readonly steelman_takeaway: string;
    readonly next_practice_focus: string;
  };
  readonly xp_awarded: number;
  readonly newly_unlocked_achievements: readonly AchievementBadgeViewDTO[];
  readonly created_at: string;
}
