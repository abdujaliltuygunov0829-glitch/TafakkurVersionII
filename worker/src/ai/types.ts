// =============================================================================
// Project TAFAKKUR — AI Layer Contracts, Env Config & Usage Telemetry Types
// Pure Web/Workers compatible (zero `node:*` imports, zero hardcoded secrets).
// =============================================================================

import type {
  ClaimExtractionOutput,
  CrossSideOutput,
  DebateTurnOutput,
  EvalEvidenceOutput,
  EvalLogicOutput,
  EvalPerspectiveOutput,
  EvalPushbackOutput,
  ReflectionWriterOutput,
} from '../../../shared/schemas/ai.js';
import type {
  AICallStatus,
  DebatePosition,
  DebateRound,
  ExitReason,
  Locale,
  PipelineStage,
  SkillBand,
  SkillDimension,
} from '../../../shared/types/domain.js';
import type { PersistedAnnotationRecord } from '../engine/aggregator.js';
import type { IndexedTurn, PrePassResult } from '../engine/prePass.js';

export const AI_PROVIDER_NAMES = [
  'gemini',
  'groq',
  'openrouter',
  'ollama',
] as const;
export type AIProviderName = (typeof AI_PROVIDER_NAMES)[number];

export type EvalPipelineMode = 'parallel' | 'sequential_throttled';
export type GeminiEndpointMode = 'ai_studio' | 'express_mode';
export type GeminiThinkingLevel = 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH';

export interface AIEnvConfig {
  readonly GEMINI_API_KEY?: string;
  readonly GEMINI_ENDPOINT_MODE?: string;
  readonly GEMINI_BASE_URL?: string;
  readonly GEMINI_MODEL_DEBATE?: string;
  readonly GEMINI_MODEL_JUDGE?: string;
  readonly GEMINI_MODEL_FAST?: string;
  readonly GEMINI_FALLBACK_MODELS?: string;

  readonly GROQ_API_KEY?: string;
  readonly GROQ_BASE_URL?: string;
  readonly GROQ_MODEL_PRIMARY?: string;
  readonly GROQ_MODEL_FAST?: string;
  readonly GROQ_MODEL_ALT?: string;
  readonly GROQ_REASONING_EFFORT?: string;

  readonly OPENROUTER_API_KEY?: string;
  readonly OPENROUTER_BASE_URL?: string;
  readonly OPENROUTER_MODEL_PRIMARY?: string;
  readonly OPENROUTER_MODEL_FALLBACK?: string;
  readonly OPENROUTER_FALLBACK_MODELS?: string;
  readonly OPENROUTER_SITE_URL?: string;
  readonly OPENROUTER_APP_TITLE?: string;

  readonly OLLAMA_BASE_URL?: string;
  readonly OLLAMA_MODEL?: string;
  readonly OLLAMA_USE_NATIVE_CHAT?: boolean;

  readonly AI_PROVIDER_ORDER?: string;
  readonly EVAL_PIPELINE_MODE?: EvalPipelineMode;
  readonly AI_REQUEST_TIMEOUT_MS?: string;
  readonly AI_ATTEMPT_TIMEOUT_MS?: string;
}

export const DEFAULT_AI_CONFIG = {
  GEMINI_ENDPOINT_MODE: 'ai_studio' as GeminiEndpointMode,
  GEMINI_BASE_URL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
  GEMINI_MODEL_DEBATE: 'gemini-3.5-flash-lite',
  GEMINI_MODEL_JUDGE: 'gemini-3.5-flash-lite',
  GEMINI_MODEL_FAST: 'gemini-3.5-flash-lite',
  GEMINI_FALLBACK_MODELS: 'gemini-3.5-flash-lite,gemini-helium',

  GROQ_BASE_URL: 'https://api.groq.com/openai/v1',
  GROQ_MODEL_PRIMARY: 'openai/gpt-oss-120b',
  GROQ_MODEL_FAST: 'openai/gpt-oss-20b',
  GROQ_MODEL_ALT: 'qwen/qwen3.8-27b',

  OPENROUTER_BASE_URL: 'https://openrouter.ai/api/v1',
  OPENROUTER_MODEL_PRIMARY: 'openrouter/free',
  OPENROUTER_MODEL_FALLBACK: 'openrouter/free',
  OPENROUTER_APP_TITLE: 'Project TAFAKKUR',

  OLLAMA_MODEL: 'llama3.1:8b',
  AI_PROVIDER_ORDER: 'gemini,groq,openrouter',
  EVAL_PIPELINE_MODE: 'parallel' as EvalPipelineMode,
  AI_REQUEST_TIMEOUT_MS: 25_000,
  AI_ATTEMPT_TIMEOUT_MS: 8_000,
  AI_TURN_ATTEMPT_TIMEOUT_MS: 6_000,
} as const;

export interface AICallResult<T> {
  readonly data: T;
  readonly provider: AIProviderName;
  readonly model: string;
  readonly promptVersion: string;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly latencyMs: number;
  readonly retries: number;
  readonly status: AICallStatus;
  readonly finishReason?: string | null;
  readonly echoRetried?: boolean;
}

/**
 * Maps directly to `public.ai_usage_logs`.
 * STRICT PRIVACY RULE: Never include raw user transcript text, prompt bodies,
 * or API keys in this record.
 */
export interface AIUsageLogRecord {
  readonly user_id: string | null;
  readonly debate_id: string | null;
  readonly stage: PipelineStage;
  readonly provider: AIProviderName;
  readonly model: string;
  readonly prompt_version: string;
  readonly status: AICallStatus;
  readonly cache_hit: boolean;
  readonly input_tokens: number | null;
  readonly output_tokens: number | null;
  readonly latency_ms: number;
  readonly error_code: string | null;
}

export type AIUsageEmitter = (
  record: AIUsageLogRecord,
) => void | Promise<void>;

export interface AICallContext {
  readonly userId?: string | null;
  readonly debateId?: string | null;
  readonly validTurnCodes?: readonly string[];
  readonly validTurnIds?: readonly string[];
  readonly lastUserText?: string;
  readonly is_closing_turn?: boolean;
}

export interface TopicPromptContext {
  readonly title: string;
  readonly neutral_context: string;
  readonly position_a_label: string;
  readonly position_b_label: string;
  readonly common_args_json?: Readonly<
    Partial<Record<DebatePosition, readonly string[]>>
  >;
  readonly counterargs_json?: Readonly<
    Partial<Record<DebatePosition, readonly string[]>>
  >;
  readonly eval_guidance_json?: Readonly<Record<string, unknown>>;
}

export interface DebateTurnPromptInput {
  readonly round: DebateRound;
  readonly assigned_round1_position: DebatePosition;
  readonly user_current_position: DebatePosition;
  readonly topic: TopicPromptContext;
  readonly history: readonly IndexedTurn[];
  readonly incoming_user_message: string;
  readonly incoming_turn_code: string;
  readonly locale?: Locale;
  readonly is_echo_retry?: boolean;
  readonly is_closing_turn?: boolean;
  readonly context?: AICallContext;
}

export interface ClaimExtractionPromptInput {
  readonly topic: TopicPromptContext;
  readonly assigned_round1_position: DebatePosition;
  readonly indexed_turns: readonly IndexedTurn[];
  readonly locale?: Locale;
  readonly context?: AICallContext;
}

export interface EvalLogicPromptInput {
  readonly topic: TopicPromptContext;
  readonly assigned_round1_position: DebatePosition;
  readonly indexed_turns: readonly IndexedTurn[];
  readonly claims: ClaimExtractionOutput;
  readonly locale?: Locale;
  readonly context?: AICallContext;
}

export interface EvalEvidencePromptInput {
  readonly topic: TopicPromptContext;
  readonly assigned_round1_position?: DebatePosition;
  readonly indexed_turns: readonly IndexedTurn[];
  readonly claims: ClaimExtractionOutput;
  readonly locale?: Locale;
  readonly context?: AICallContext;
}

export interface EvalPushbackPromptInput {
  readonly topic: TopicPromptContext;
  readonly assigned_round1_position: DebatePosition;
  readonly indexed_turns: readonly IndexedTurn[];
  readonly claims: ClaimExtractionOutput;
  readonly locale?: Locale;
  readonly context?: AICallContext;
}

export interface EvalPerspectivePromptInput {
  readonly topic: TopicPromptContext;
  readonly assigned_round1_position: DebatePosition;
  readonly indexed_turns: readonly IndexedTurn[];
  readonly claims: ClaimExtractionOutput;
  readonly locale?: Locale;
  readonly context?: AICallContext;
}

export interface CrossSidePromptInput {
  readonly topic: TopicPromptContext;
  readonly assigned_round1_position: DebatePosition;
  readonly indexed_turns: readonly IndexedTurn[];
  readonly claims: ClaimExtractionOutput;
  readonly locale?: Locale;
  readonly context?: AICallContext;
}

export interface ReflectionWriterPromptInput {
  readonly topic: TopicPromptContext;
  readonly assigned_round1_position: DebatePosition;
  readonly pre_pass: PrePassResult;
  readonly bands: Readonly<Record<SkillDimension, SkillBand>>;
  readonly annotations: readonly PersistedAnnotationRecord[];
  readonly round_exit_reasons: Readonly<Record<DebateRound, ExitReason | null>>;
  readonly cross_side: CrossSideOutput;
  readonly locale?: Locale;
  readonly context?: AICallContext;
}

export interface AIProvider {
  generateDebateTurn(
    input: DebateTurnPromptInput,
  ): Promise<AICallResult<DebateTurnOutput>>;
  extractClaims(
    input: ClaimExtractionPromptInput,
  ): Promise<AICallResult<ClaimExtractionOutput>>;
  evaluateLogic(
    input: EvalLogicPromptInput,
  ): Promise<AICallResult<EvalLogicOutput>>;
  evaluateEvidence(
    input: EvalEvidencePromptInput,
  ): Promise<AICallResult<EvalEvidenceOutput>>;
  evaluatePushback(
    input: EvalPushbackPromptInput,
  ): Promise<AICallResult<EvalPushbackOutput>>;
  evaluatePerspective(
    input: EvalPerspectivePromptInput,
  ): Promise<AICallResult<EvalPerspectiveOutput>>;
  compareSides(
    input: CrossSidePromptInput,
  ): Promise<AICallResult<CrossSideOutput>>;
  generateReflection(
    input: ReflectionWriterPromptInput,
  ): Promise<AICallResult<ReflectionWriterOutput>>;
  /** Optional hook to flush buffered `ai_usage_logs` in a single batched write. */
  flushUsageLogs?(): Promise<void>;
}
