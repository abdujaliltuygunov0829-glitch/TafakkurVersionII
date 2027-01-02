// =============================================================================
// src/lib/api/mockAdapter.ts — DEV-ONLY Preview Mock Adapter
// Strictly gated behind `import.meta.env.DEV && VITE_USE_MOCK_API === 'true'`.
// Implements the full TafakkurApiClient with realistic turns, soft warnings,
// and a tricky + brilliant + miss + inaccuracy Thinking Report.
// =============================================================================

import type {
  DebateRound,
  DebateStatus,
  ReadinessFlag,
  ThinkingReportDTO,
  TurnViewDTO,
} from '../../../shared/types/domain.js';
import {
  ApiClientError,
  type ClientDebateView,
  type EvaluateDebateResponse,
  type EvaluationJobSnapshot,
  type EvaluationJobStage,
  type FinishRoundResponse,
  type MeResponse,
  type PublicTopicResponse,
  type SubmitTurnResponse,
  type TafakkurApiClient,
} from './types.js';

const MOCK_EVAL_STAGES: readonly EvaluationJobStage[] = [
  'claim_extraction',
  'eval_logic',
  'eval_evidence',
  'eval_pushback',
  'eval_perspective',
  'cross_side',
  'reflection_writer',
];

const DEMO_TOPIC: PublicTopicResponse = {
  id: 'demo-topic-ai-art',
  slug: 'ai-generated-art-copyright',
  question: 'Should AI-generated art qualify for copyright?',
  neutral_context:
    'Copyright law historically grants temporary exclusive rights to encourage creative work by protecting human authorship. Generative models allow users to produce expressive works through iterative prompting, curation, and editing, raising questions about what degree of human creative control warrants legal ownership versus keeping machine-generated outputs in the public domain.',
  category: 'technology',
  difficulty: 'medium',
  position_a_label:
    'AI-generated art with meaningful human direction should qualify for copyright protection',
  position_b_label:
    'AI-generated art should remain ineligible for copyright and belong to the public domain',
  key_concepts_json: [
    'human authorship',
    'creative control',
    'public domain',
    'economic incentives',
  ],
};

function makeSampleReport(debateId: string): ThinkingReportDTO {
  return {
    evaluation_id: `eval-${debateId}`,
    debate_id: debateId,
    versions: {
      rubric_version: 'v1.0.0',
      pipeline_version: 'v1.0.0',
      qualification_rules_version: 'v1.0.0',
      scoring_config_version: 'v1.0.0',
    },
    dimensions: {
      clarity: {
        dimension: 'clarity',
        band: 4,
        label: 'Exemplary',
        summary:
          'Defined human authorship thresholds cleanly without drifting into vague slogans.',
      },
      evidence: {
        dimension: 'evidence',
        band: 3,
        label: 'Sharp',
        summary:
          'Grounded your case in the historical photography precedent and concrete studio workflows.',
      },
      logic: {
        dimension: 'logic',
        band: 4,
        label: 'Exemplary',
        summary:
          'Zero fallacies detected; cleanly separated raw generation from curated composition.',
      },
      pushback: {
        dimension: 'pushback',
        band: 3,
        label: 'Sharp',
        summary:
          'Directly addressed the probabilistic-delegation objection and calibrated your scope.',
      },
      steelman: {
        dimension: 'steelman',
        band: 4,
        label: 'Exemplary',
        summary:
          'Preserved the public-domain rationale at full strength without caricature.',
      },
      consistency: {
        dimension: 'consistency',
        band: 3,
        label: 'Sharp',
        summary:
          'Held comparable evidentiary standards on both sides, with one minor tension in Round 2.',
      },
    },
    annotations: [
      {
        turn_id: 'demo-t1',
        turn_code: 'T1',
        round: 'ROUND_1',
        qualification: 'tricky',
        symbol: '!*',
        is_primary: true,
        is_omission: false,
        quote_excerpt:
          'Photography was once dismissed as mechanical until courts recognized framing and selection as human authorship.',
        explanation:
          'Rare non-fallacious structural pivot: reframed the debate from "tool automation" to "selection threshold," forcing the opposing case to define where human agency begins.',
        dimension_tags: ['logic', 'clarity'],
      },
      {
        turn_id: 'demo-t3',
        turn_code: 'T3',
        round: 'ROUND_2',
        qualification: 'brilliant',
        symbol: '!!',
        is_primary: true,
        is_omission: false,
        quote_excerpt:
          'Granting monopolies over near-zero-cost synthetic outputs floods registries and encloses the shared cultural commons.',
        explanation:
          'Pinpointed the asymmetric economic mechanism—cheap volume changes the social contract of copyright even if some prompting effort occurred.',
        dimension_tags: ['evidence', 'logic'],
      },
      {
        turn_id: 'demo-t3',
        turn_code: 'T3',
        round: 'ROUND_2',
        qualification: 'inaccuracy',
        symbol: '?!',
        is_primary: false,
        is_omission: false,
        quote_excerpt:
          'Existing law already covers every human post-edit cleanly.',
        explanation:
          'Overstated slightly: courts still struggle to draw consistent boundaries around hybrid human-AI derivative edits.',
        dimension_tags: ['evidence'],
      },
      {
        turn_id: null,
        turn_code: null,
        round: 'ROUND_2',
        qualification: 'miss',
        symbol: 'MS',
        is_primary: false,
        is_omission: true,
        quote_excerpt: null,
        explanation:
          'Omission: left unaddressed how denying all protection could incentivize creators to conceal AI assistance rather than disclose it transparently.',
        dimension_tags: ['pushback'],
      },
    ],
    cross_side_summary: {
      headline:
        'Disciplined switching: you anchored both sides in real institutional trade-offs rather than slogans.',
      strongest_round1_point:
        'Using the historical photography threshold test in T1 to separate raw generation from iterative human curation.',
      strongest_round2_point:
        'Highlighting registry flooding and asymmetric marginal cost in T3 to defend the public domain.',
      steelman_takeaway:
        'Your Steelman round preserved the strongest incentive argument without sneaking in backhanded dismissals.',
      next_practice_focus:
        'Press on enforcement and disclosure incentives when debating regulatory trade-offs.',
    },
    xp_awarded: 175,
    newly_unlocked_achievements: [
      {
        code: 'tactician',
        name: 'Tactician',
        rarity: 'exceptional',
        public_description:
          'Execute a rare, verified non-fallacious tactical move that reframes the debate in good faith.',
      },
    ],
    created_at: new Date().toISOString(),
  };
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function createDevMockApiClient(): TafakkurApiClient {
  let profile: MeResponse['profile'] = {
    id: 'demo-user-1',
    display_name: 'Aria',
    handle: 'aria_thinks',
    weekly_goal: 3,
    timezone: 'UTC',
    locale: 'en',
    onboarding_completed: true,
    created_at: '2026-12-01T10:00:00.000Z',
  };

  let thinkingProfile: NonNullable<MeResponse['thinking_profile']> = {
    user_id: 'demo-user-1',
    completed_debates_count: 5,
    clarity_avg: 3.6,
    evidence_avg: 2.8,
    logic_avg: 3.4,
    pushback_avg: 3.0,
    steelman_avg: 3.5,
    consistency_avg: 3.2,
    weekly_sessions_completed: 2,
    current_rhythm_weeks: 3,
    total_xp: 740,
    level: 4,
    qualification_counts_json: {
      tricky: 1,
      brilliant: 3,
      best: 8,
      good: 11,
      textbook: 5,
      inaccuracy: 4,
      miss: 3,
      mistake: 1,
      blunder: 0,
    },
    last_evaluated_at: '2026-12-25T18:00:00.000Z',
  };

  const achievements: MeResponse['achievements'][number][] = [
    {
      code: 'curious_mind',
      name: 'Curious Mind',
      rarity: 'common',
      public_description:
        'Complete your first full debate across both sides and the steelman round.',
      unlocked_at: '2026-12-05T14:00:00.000Z',
    },
    {
      code: 'assumption_hunter',
      name: 'Assumption Hunter',
      rarity: 'rare',
      public_description:
        'Uncover and examine hidden premises rather than only contesting surface claims.',
      unlocked_at: '2026-12-18T19:30:00.000Z',
    },
  ];

  const completedDebateId = 'demo-completed-1';
  const debates = new Map<string, ClientDebateView>();
  const reports = new Map<string, ThinkingReportDTO>();
  const evalJobs = new Map<
    string,
    { id: string; completedCount: number }
  >();

  function buildMockSnapshot(
    debateId: string,
    job: { id: string; completedCount: number },
  ): EvaluationJobSnapshot {
    const completed = MOCK_EVAL_STAGES.slice(0, job.completedCount);
    const done = job.completedCount >= MOCK_EVAL_STAGES.length;
    const currentStage: EvaluationJobStage | 'completed' = done
      ? 'completed'
      : MOCK_EVAL_STAGES[job.completedCount]!;
    return {
      job_id: job.id,
      debate_id: debateId,
      status: done ? 'completed' : 'queued',
      current_stage: currentStage,
      completed_stages: completed,
      total_stages: MOCK_EVAL_STAGES.length,
      progress_pct: done
        ? 100
        : Math.min(99, Math.round((completed.length / MOCK_EVAL_STAGES.length) * 100)),
      is_leased: false,
      poll_after_ms: done ? 0 : 180,
      retry_after_ms: null,
      next_action: done ? 'done' : 'advance',
      error: null,
      evaluation: done ? (reports.get(debateId) ?? null) : null,
    };
  }

  debates.set(completedDebateId, {
    id: completedDebateId,
    topic: DEMO_TOPIC,
    assigned_round1_position: 'POSITION_A',
    status: 'COMPLETE',
    round1_exit_reason: 'user_normal',
    round2_exit_reason: 'user_normal',
    steelman_exit_reason: 'user_normal',
    round1_readiness: 'developed',
    round2_readiness: 'developed',
    steelman_readiness: 'developed',
    user_reflection_text: null,
    completed_at: '2026-12-25T18:00:00.000Z',
    abandoned_at: null,
    abandoned_from_status: null,
    turns: [],
    created_at: '2026-12-25T17:40:00.000Z',
    updated_at: '2026-12-25T18:00:00.000Z',
  });
  reports.set(completedDebateId, makeSampleReport(completedDebateId));

  function redactDebateForStage(d: ClientDebateView): ClientDebateView {
    const hideOpposing = d.status === 'INTRO' || d.status === 'ROUND_1';
    return {
      ...d,
      topic: {
        ...DEMO_TOPIC,
        position_a_label:
          hideOpposing && d.assigned_round1_position === 'POSITION_B'
            ? null
            : DEMO_TOPIC.position_a_label,
        position_b_label:
          hideOpposing && d.assigned_round1_position === 'POSITION_A'
            ? null
            : DEMO_TOPIC.position_b_label,
      },
    };
  }

  return {
    async getHealth() {
      return { status: 'ok' };
    },
    async getMe() {
      return { profile, thinking_profile: thinkingProfile, achievements };
    },
    async updatePreferences(patch) {
      if (patch.handle === 'taken_handle') {
        throw new ApiClientError(409, 'HANDLE_TAKEN', 'That handle is already in use.');
      }
      profile = {
        ...profile,
        handle: patch.handle ?? profile.handle,
        timezone: patch.timezone ?? profile.timezone,
        weekly_goal: patch.weekly_goal ?? profile.weekly_goal,
        locale: patch.locale ?? profile.locale ?? 'en',
      };
      return { profile };
    },
    async exportMyData() {
      return {
        exported_at: new Date().toISOString(),
        profile,
        thinking_profile: thinkingProfile,
        achievements,
        debates: [...debates.values()],
      };
    },
    async deleteAccount() {
      debates.clear();
      reports.clear();
      return { deleted: true };
    },
    async listTopics(options) {
      return {
        topics: [DEMO_TOPIC],
        daily_topic_id: DEMO_TOPIC.id,
        locale: options?.locale ?? 'en',
      };
    },
    async getDailyTopic(options) {
      return { topic: DEMO_TOPIC, locale: options?.locale ?? 'en' };
    },
    async createDebate(_topicId, locale) {
      const id = `demo-debate-${Date.now()}`;
      const now = new Date().toISOString();
      const created: ClientDebateView = {
        id,
        topic: DEMO_TOPIC,
        locale: locale ?? 'en',
        assigned_round1_position: 'POSITION_A',
        status: 'INTRO',
        round1_exit_reason: null,
        round2_exit_reason: null,
        steelman_exit_reason: null,
        round1_readiness: null,
        round2_readiness: null,
        steelman_readiness: null,
        user_reflection_text: null,
        completed_at: null,
        abandoned_at: null,
        abandoned_from_status: null,
        turns: [],
        created_at: now,
        updated_at: now,
      };
      debates.set(id, created);
      return { debate: redactDebateForStage(created) };
    },
    async listDebates() {
      return {
        debates: [...debates.values()].map((d) => ({
          id: d.id,
          topic_id: d.topic.id,
          topic_title: d.topic.question,
          assigned_round1_position: d.assigned_round1_position,
          status: d.status,
          completed_at: d.completed_at,
          abandoned_at: d.abandoned_at,
          created_at: d.created_at,
          updated_at: d.updated_at,
        })),
      };
    },
    async getDebate(debateId) {
      const d = debates.get(debateId);
      if (!d) throw new ApiClientError(404, 'NOT_FOUND', 'Debate not found.');
      return { debate: redactDebateForStage(d) };
    },
    async deleteDebate(debateId) {
      debates.delete(debateId);
      return { deleted: true };
    },
    async startDebate(debateId) {
      const d = debates.get(debateId);
      if (!d) throw new ApiClientError(404, 'NOT_FOUND', 'Debate not found.');
      debates.set(debateId, { ...d, status: 'ROUND_1' });
      return { status: 'ROUND_1' };
    },
    async submitTurn(debateId, content): Promise<SubmitTurnResponse> {
      await delay(350);
      const d = debates.get(debateId);
      if (!d) throw new ApiClientError(404, 'NOT_FOUND', 'Debate not found.');
      const round = d.status as DebateRound;
      const words = content.trim().split(/\s+/).length;
      const readiness: ReadinessFlag =
        words < 18 ? 'thin' : words < 32 ? 'partial' : 'developed';

      const userIdx = d.turns.length + 1;
      const userPos =
        round === 'ROUND_1' ? d.assigned_round1_position : 'POSITION_B';
      const userTurn: TurnViewDTO = {
        id: `turn-${userIdx}`,
        debate_id: debateId,
        round,
        turn_index: userIdx,
        turn_code: `T${userIdx}`,
        speaker: 'user',
        position: userPos,
        content: content.trim(),
        word_count: words,
        created_at: new Date().toISOString(),
      };

      const aiIdx = userIdx + 1;
      const aiReply =
        round === 'ROUND_1'
          ? 'Interesting framing—if human curation justifies copyright, where exactly do you draw the line between a one-sentence prompt and substantial creative authorship?'
          : round === 'ROUND_2'
            ? 'You make a strong case for the public domain—how would you respond to independent studios arguing they cannot fund complex AI-assisted pipelines without some exclusivity?'
            : 'That captures the core incentive argument cleanly. Is there an even stronger version of their case around preserving transparent disclosure of AI workflows?';

      const aiTurn: TurnViewDTO = {
        id: `turn-${aiIdx}`,
        debate_id: debateId,
        round,
        turn_index: aiIdx,
        turn_code: `T${aiIdx}`,
        speaker: 'ai',
        position: userPos === 'POSITION_A' ? 'POSITION_B' : 'POSITION_A',
        content: aiReply,
        word_count: aiReply.split(/\s+/).length,
        created_at: new Date().toISOString(),
      };

      const nextTurns = [...d.turns, userTurn, aiTurn];
      debates.set(debateId, {
        ...d,
        turns: nextTurns,
        round1_readiness: round === 'ROUND_1' ? readiness : d.round1_readiness,
        round2_readiness: round === 'ROUND_2' ? readiness : d.round2_readiness,
        steelman_readiness:
          round === 'STEELMAN' ? readiness : d.steelman_readiness,
      });

      const roundUserWords = nextTurns
        .filter((t) => t.round === round && t.speaker === 'user')
        .reduce((s, t) => s + t.word_count, 0);

      return {
        userTurn,
        aiTurn,
        reply: aiReply,
        readiness_flag: readiness,
        safetyCeilingReached: false,
        softWarningPreview: {
          shouldWarn: roundUserWords < 25 || readiness === 'thin',
          reasons: roundUserWords < 25 ? ['SHORT_ROUND_CONTENT'] : [],
          overlapScore: 0,
          message:
            roundUserWords < 25
              ? 'Your argument is still light, which may limit how much evidence the Thinking Report can evaluate.'
              : null,
        },
      };
    },
    async finishRound(debateId, forceEarly): Promise<FinishRoundResponse> {
      const d = debates.get(debateId);
      if (!d) throw new ApiClientError(404, 'NOT_FOUND', 'Debate not found.');

      const nextMap: Partial<Record<DebateStatus, DebateStatus>> = {
        ROUND_1: 'SWITCH',
        SWITCH: 'ROUND_2',
        ROUND_2: 'STEELMAN',
        STEELMAN: 'EVALUATING',
      };
      const target = nextMap[d.status];
      if (!target) {
        throw new ApiClientError(409, 'INVALID_STATUS', 'Cannot finish round.');
      }

      if (
        d.status === 'ROUND_1' ||
        d.status === 'ROUND_2' ||
        d.status === 'STEELMAN'
      ) {
        const roundWords = d.turns
          .filter((t) => t.round === d.status && t.speaker === 'user')
          .reduce((s, t) => s + t.word_count, 0);
        if (roundWords < 25 && !forceEarly) {
          return {
            transitioned: false,
            requiresConfirmation: true,
            warning: {
              shouldWarn: true,
              reasons: ['SHORT_ROUND_CONTENT'],
              overlapScore: 0,
              message:
                'Your argument is still light. Adding one more substantive turn gives the Thinking Report much stronger evidence to evaluate.',
            },
          };
        }
      }

      const exitReason = forceEarly ? 'user_early_after_warning' : 'user_normal';
      debates.set(debateId, {
        ...d,
        status: target,
        round1_exit_reason:
          d.status === 'ROUND_1' ? exitReason : d.round1_exit_reason,
        round2_exit_reason:
          d.status === 'ROUND_2' ? exitReason : d.round2_exit_reason,
        steelman_exit_reason:
          d.status === 'STEELMAN' ? exitReason : d.steelman_exit_reason,
      });

      return {
        transitioned: true,
        requiresConfirmation: false,
        status: target,
        exit_reason: exitReason,
      };
    },
    async abandonDebate(debateId) {
      const d = debates.get(debateId);
      if (!d) throw new ApiClientError(404, 'NOT_FOUND', 'Debate not found.');
      const from = d.status;
      debates.set(debateId, {
        ...d,
        status: 'ABANDONED',
        abandoned_from_status: from,
        abandoned_at: new Date().toISOString(),
      });
      return { status: 'ABANDONED', abandoned_from_status: from };
    },
    async resumeDebate(debateId) {
      const d = debates.get(debateId);
      if (!d || !d.abandoned_from_status) {
        throw new ApiClientError(409, 'INVALID_STATUS', 'Cannot resume debate.');
      }
      const target = d.abandoned_from_status;
      debates.set(debateId, {
        ...d,
        status: target,
        abandoned_at: null,
        abandoned_from_status: null,
      });
      return { status: target };
    },
    async evaluateDebate(debateId, options): Promise<EvaluateDebateResponse> {
      await delay(180, options?.signal);
      const d = debates.get(debateId);
      if (!d) throw new ApiClientError(404, 'NOT_FOUND', 'Debate not found.');
      const existing = reports.get(debateId);
      if (existing) {
        if (d.status === 'EVALUATING') {
          debates.set(debateId, { ...d, status: 'REFLECTION' });
        }
        return {
          status: 'completed',
          idempotent_hit: true,
          idempotentHit: true,
          evaluation: existing,
          report: existing,
          newly_unlocked_achievements: [],
          job_id: evalJobs.get(debateId)?.id ?? null,
        };
      }
      let job = evalJobs.get(debateId);
      if (!job) {
        job = { id: `mock-job-${Date.now()}`, completedCount: 0 };
        evalJobs.set(debateId, job);
      }
      return buildMockSnapshot(debateId, job);
    },
    async getEvaluationStatus(
      debateId,
      options,
    ): Promise<EvaluationJobSnapshot> {
      await delay(120, options?.signal);
      const d = debates.get(debateId);
      if (!d) throw new ApiClientError(404, 'NOT_FOUND', 'Debate not found.');
      const existing = reports.get(debateId);
      const job = evalJobs.get(debateId);
      if (existing) {
        return {
          job_id: job?.id ?? null,
          debate_id: debateId,
          status: 'completed',
          current_stage: 'completed',
          completed_stages: [...MOCK_EVAL_STAGES],
          total_stages: MOCK_EVAL_STAGES.length,
          progress_pct: 100,
          is_leased: false,
          poll_after_ms: 0,
          retry_after_ms: null,
          next_action: 'done',
          error: null,
          evaluation: existing,
        };
      }
      if (!job) {
        throw new ApiClientError(
          404,
          'NOT_FOUND',
          'Evaluation job not found.',
        );
      }
      return buildMockSnapshot(debateId, job);
    },
    async advanceEvaluation(
      debateId,
      options,
    ): Promise<EvaluateDebateResponse> {
      await delay(200, options?.signal);
      const d = debates.get(debateId);
      if (!d) throw new ApiClientError(404, 'NOT_FOUND', 'Debate not found.');
      const existing = reports.get(debateId);
      if (existing) {
        return {
          status: 'completed',
          idempotent_hit: true,
          idempotentHit: true,
          evaluation: existing,
          report: existing,
          newly_unlocked_achievements: [],
          job_id: evalJobs.get(debateId)?.id ?? null,
        };
      }
      const job = evalJobs.get(debateId);
      if (!job) {
        throw new ApiClientError(
          404,
          'NOT_FOUND',
          'Evaluation job not found. Call POST /evaluate first.',
        );
      }
      job.completedCount = Math.min(
        MOCK_EVAL_STAGES.length,
        job.completedCount + 1,
      );
      if (job.completedCount < MOCK_EVAL_STAGES.length) {
        return buildMockSnapshot(debateId, job);
      }
      const report = makeSampleReport(debateId);
      reports.set(debateId, report);
      debates.set(debateId, { ...d, status: 'REFLECTION' });
      thinkingProfile = {
        ...thinkingProfile,
        completed_debates_count: thinkingProfile.completed_debates_count + 1,
        weekly_sessions_completed: thinkingProfile.weekly_sessions_completed + 1,
        total_xp: thinkingProfile.total_xp + report.xp_awarded,
      };
      return {
        status: 'completed',
        idempotent_hit: false,
        idempotentHit: false,
        evaluation: report,
        report,
        newly_unlocked_achievements: report.newly_unlocked_achievements,
        job_id: job.id,
      };
    },
    async getReport(debateId) {
      const d = debates.get(debateId);
      if (d && d.status !== 'REFLECTION' && d.status !== 'COMPLETE') {
        throw new ApiClientError(
          409,
          'REPORT_NOT_READY',
          'Thinking Report is only available after evaluation.',
        );
      }
      const report = reports.get(debateId);
      if (!report) throw new ApiClientError(404, 'NOT_FOUND', 'Report not found.');
      return { report };
    },
    async completeDebate(debateId) {
      const d = debates.get(debateId);
      if (!d) throw new ApiClientError(404, 'NOT_FOUND', 'Debate not found.');
      const completedAt = new Date().toISOString();
      debates.set(debateId, {
        ...d,
        status: 'COMPLETE',
        completed_at: completedAt,
      });
      return { status: 'COMPLETE', completed_at: completedAt };
    },
  };
}
