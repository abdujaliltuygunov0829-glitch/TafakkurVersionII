// =============================================================================
// Project TAFAKKUR — Strict Client-Safe DTO Mappers & Redactors
// Explicitly strips server-only fields:
//   - hidden_criteria_json, eval_guidance_json, common_args_json,
//     counterargs_json, factual_claims_json, ethical_dimensions_json
//   - internal confidence, raw checklist flags, has_fallacy, good_faith
// Hides opposing position label during INTRO and ROUND_1 (revealed at SWITCH+).
// =============================================================================

import type {
  DebateStatus,
  Locale,
  ThinkingReportDTO,
  TopicCategory,
  TopicDifficulty,
  TurnViewDTO,
} from '../../../shared/types/domain.js';
import type {
  DebateRecord,
  TopicRecord,
  TopicTranslationRecord,
  TurnRecord,
} from '../db/repository.js';

export interface PublicTopicDTO {
  readonly id: string;
  readonly slug: string;
  readonly question: string;
  readonly neutral_context: string;
  readonly category: TopicCategory;
  readonly difficulty: TopicDifficulty;
  readonly position_a_label: string | null;
  readonly position_b_label: string | null;
  readonly key_concepts_json: readonly string[];
}

export interface PublicDebateViewDTO {
  readonly id: string;
  readonly topic: PublicTopicDTO;
  readonly locale: Locale;
  readonly assigned_round1_position: DebateRecord['assigned_round1_position'];
  readonly status: DebateStatus;
  readonly round1_exit_reason: DebateRecord['round1_exit_reason'];
  readonly round2_exit_reason: DebateRecord['round2_exit_reason'];
  readonly steelman_exit_reason: DebateRecord['steelman_exit_reason'];
  readonly round1_readiness: DebateRecord['round1_readiness'];
  readonly round2_readiness: DebateRecord['round2_readiness'];
  readonly steelman_readiness: DebateRecord['steelman_readiness'];
  readonly user_reflection_text: string | null;
  readonly completed_at: string | null;
  readonly abandoned_at: string | null;
  readonly abandoned_from_status: DebateStatus | null;
  readonly turns: readonly TurnViewDTO[];
  readonly created_at: string;
  readonly updated_at: string;
}

const PRE_SWITCH_STATUSES = new Set<DebateStatus>(['INTRO', 'ROUND_1']);

/**
 * Merges a normalized `topic_translations` row onto a base English `TopicRecord`,
 * falling back cleanly to English if the translation is absent.
 */
export function applyTopicTranslation(
  topic: TopicRecord,
  translation: TopicTranslationRecord | null | undefined,
): TopicRecord {
  if (!translation) return topic;
  return {
    ...topic,
    title: translation.title?.trim() ? translation.title : topic.title,
    neutral_context: translation.neutral_context?.trim()
      ? translation.neutral_context
      : topic.neutral_context,
    position_a_label: translation.position_a_label?.trim()
      ? translation.position_a_label
      : topic.position_a_label,
    position_b_label: translation.position_b_label?.trim()
      ? translation.position_b_label
      : topic.position_b_label,
    key_concepts_json:
      Array.isArray(translation.key_concepts_json) &&
      translation.key_concepts_json.length > 0
        ? translation.key_concepts_json
        : topic.key_concepts_json,
  };
}

export function toPublicTopicDTO(topic: TopicRecord): PublicTopicDTO {
  return {
    id: topic.id,
    slug: topic.slug,
    question: topic.title,
    neutral_context: topic.neutral_context,
    category: topic.category,
    difficulty: topic.difficulty,
    position_a_label: topic.position_a_label,
    position_b_label: topic.position_b_label,
    key_concepts_json: [...topic.key_concepts_json],
  };
}

export function toTurnViewDTO(turn: TurnRecord): TurnViewDTO {
  return {
    id: turn.id,
    debate_id: turn.debate_id,
    round: turn.round,
    turn_index: turn.turn_index,
    turn_code: turn.turn_code,
    speaker: turn.speaker,
    position: turn.position,
    content: turn.content,
    word_count: turn.word_count,
    created_at: turn.created_at,
  };
}

/**
 * Builds a client-safe DebateViewDTO.
 * Hides the opposing position label while status is INTRO or ROUND_1 (or if
 * abandoned from INTRO/ROUND_1), revealing both labels at SWITCH and later.
 */
export function toDebateViewDTO(
  debate: DebateRecord,
  topic: TopicRecord,
  turns: readonly TurnRecord[],
): PublicDebateViewDTO {
  const effectiveStatus =
    debate.status === 'ABANDONED' && debate.abandoned_from_status
      ? debate.abandoned_from_status
      : debate.status;
  const hideOpposing = PRE_SWITCH_STATUSES.has(effectiveStatus);

  const publicTopic: PublicTopicDTO = {
    id: topic.id,
    slug: topic.slug,
    question: topic.title,
    neutral_context: topic.neutral_context,
    category: topic.category,
    difficulty: topic.difficulty,
    position_a_label:
      hideOpposing && debate.assigned_round1_position === 'POSITION_B'
        ? null
        : topic.position_a_label,
    position_b_label:
      hideOpposing && debate.assigned_round1_position === 'POSITION_A'
        ? null
        : topic.position_b_label,
    key_concepts_json: [...topic.key_concepts_json],
  };

  return {
    id: debate.id,
    topic: publicTopic,
    locale: debate.locale ?? 'en',
    assigned_round1_position: debate.assigned_round1_position,
    status: debate.status,
    round1_exit_reason: debate.round1_exit_reason,
    round2_exit_reason: debate.round2_exit_reason,
    steelman_exit_reason: debate.steelman_exit_reason,
    round1_readiness: debate.round1_readiness,
    round2_readiness: debate.round2_readiness,
    steelman_readiness: debate.steelman_readiness,
    user_reflection_text: debate.user_reflection_text,
    completed_at: debate.completed_at,
    abandoned_at: debate.abandoned_at,
    abandoned_from_status: debate.abandoned_from_status,
    turns: turns.map(toTurnViewDTO),
    created_at: debate.created_at,
    updated_at: debate.updated_at,
  };
}

/**
 * Strips any accidental internal fields from a stored ThinkingReportDTO.
 */
export function toSafeThinkingReportDTO(
  report: ThinkingReportDTO,
): ThinkingReportDTO {
  return {
    evaluation_id: report.evaluation_id,
    debate_id: report.debate_id,
    versions: {
      rubric_version: report.versions.rubric_version,
      pipeline_version: report.versions.pipeline_version,
      qualification_rules_version: report.versions.qualification_rules_version,
      scoring_config_version: report.versions.scoring_config_version,
    },
    dimensions: report.dimensions,
    annotations: report.annotations.map((a) => ({
      turn_id: a.turn_id,
      turn_code: a.turn_code,
      round: a.round,
      qualification: a.qualification,
      symbol: a.symbol,
      is_primary: a.is_primary,
      is_omission: a.is_omission,
      quote_excerpt: a.quote_excerpt,
      explanation: a.explanation,
      dimension_tags: [...a.dimension_tags],
    })),
    cross_side_summary: { ...report.cross_side_summary },
    xp_awarded: report.xp_awarded,
    newly_unlocked_achievements: report.newly_unlocked_achievements.map(
      (b) => ({
        code: b.code,
        name: b.name,
        rarity: b.rarity,
        public_description: b.public_description,
      }),
    ),
    created_at: report.created_at,
  };
}

/**
 * Deterministically picks today's daily curated topic from the sorted active catalog.
 */
export function pickDailyTopic(
  topics: readonly TopicRecord[],
  isoDateUtc: string = new Date().toISOString().slice(0, 10),
): TopicRecord | null {
  if (topics.length === 0) return null;
  let hash = 2166136261;
  for (let i = 0; i < isoDateUtc.length; i += 1) {
    hash ^= isoDateUtc.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const idx = (hash >>> 0) % topics.length;
  return topics[idx] ?? topics[0]!;
}
