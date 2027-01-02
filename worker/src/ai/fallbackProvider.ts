// =============================================================================
// Project TAFAKKUR — Fallback AIProvider Chain
// Ordered failover: gemini -> groq -> openrouter (+ optional ollama local dev).
// Emits privacy-safe `ai_usage_logs` records on every attempt (zero raw text).
// =============================================================================

import type { ZodType } from 'zod';
import { PROMPT_VERSIONS } from '../../../shared/config/versions.js';
import {
  claimExtractionOutputSchema,
  crossSideOutputSchema,
  debateTurnOutputSchema,
  evalEvidenceOutputSchema,
  evalLogicOutputSchema,
  evalPerspectiveOutputSchema,
  evalPushbackOutputSchema,
  reflectionWriterOutputSchema,
  type ClaimExtractionOutput,
  type CrossSideOutput,
  type DebateTurnOutput,
  type EvalEvidenceOutput,
  type EvalLogicOutput,
  type EvalPerspectiveOutput,
  type EvalPushbackOutput,
  type ReflectionWriterOutput,
} from '../../../shared/schemas/ai.js';
import type { AICallStatus, PipelineStage } from '../../../shared/types/domain.js';
import {
  callGeminiNative,
  defaultThinkingLevelForModel,
  parseGeminiFallbackModels,
  resolveGeminiEndpointMode,
} from './geminiNativeClient.js';
import {
  isEchoOfUserTurn,
  parseAndValidateStageOutput,
  validateCitationCodes,
} from './jsonGuard.js';
import {
  callOpenAICompat,
  CompatClientError,
  type ChatMessage,
  type FetchLike,
} from './openaiCompatClient.js';
import { buildClaimExtractionPrompt } from './prompts/claimExtraction.js';
import { buildCrossSidePrompt } from './prompts/crossSide.js';
import {
  buildDebateTurnPrompt,
  ECHO_CORRECTIVE_INSTRUCTION,
  MISSING_QUESTION_CORRECTIVE_INSTRUCTION,
} from './prompts/debateTurn.js';
import { buildEvalEvidencePrompt } from './prompts/evalEvidence.js';
import { buildEvalLogicPrompt } from './prompts/evalLogic.js';
import { buildEvalPerspectivePrompt } from './prompts/evalPerspective.js';
import { buildEvalPushbackPrompt } from './prompts/evalPushback.js';
import { buildReflectionWriterPrompt } from './prompts/reflectionWriter.js';
import {
  AI_PROVIDER_NAMES,
  DEFAULT_AI_CONFIG,
  type AICallContext,
  type AICallResult,
  type AIEnvConfig,
  type AIProvider,
  type AIProviderName,
  type AIUsageEmitter,
  type ClaimExtractionPromptInput,
  type CrossSidePromptInput,
  type DebateTurnPromptInput,
  type EvalEvidencePromptInput,
  type EvalLogicPromptInput,
  type EvalPerspectivePromptInput,
  type EvalPushbackPromptInput,
  type GeminiEndpointMode,
  type ReflectionWriterPromptInput,
} from './types.js';
import { WIRE_STAGE_SCHEMAS } from './wireSchemas.js';

export type SleepFn = (ms: number) => Promise<void>;

export interface FallbackProviderOptions {
  readonly env: AIEnvConfig;
  readonly fetchImpl?: FetchLike;
  readonly onUsage?: AIUsageEmitter;
  readonly onFlushUsage?: () => void | Promise<void>;
  readonly sleepFn?: SleepFn;
  readonly maxBackoffMs?: number;
  readonly stageCooldownMs?: number;
  readonly maxExternalRequests?: number;
  readonly timeoutMs?: number;
  readonly attemptTimeoutMs?: number;
}

export class AllProvidersFailedError extends Error {
  readonly stage: PipelineStage;
  readonly attempts: readonly {
    readonly provider: AIProviderName;
    readonly errorCode: string;
  }[];

  constructor(
    stage: PipelineStage,
    attempts: readonly {
      readonly provider: AIProviderName;
      readonly errorCode: string;
    }[],
  ) {
    super(
      `All configured AI providers failed for stage ${stage}: ${attempts
        .map((a) => `${a.provider}(${a.errorCode})`)
        .join(', ')}`,
    );
    this.name = 'AllProvidersFailedError';
    this.stage = stage;
    this.attempts = attempts;
  }
}

interface ResolvedProviderTarget {
  readonly provider: AIProviderName;
  readonly baseUrl: string;
  readonly apiKey?: string;
  readonly model: string;
  readonly geminiEndpointMode?: GeminiEndpointMode;
  readonly geminiFallbackModels?: readonly string[];
  readonly openRouterFallbackModels?: readonly string[];
  readonly groqReasoningEffort?: string;
  readonly openRouterSiteUrl?: string;
  readonly openRouterAppTitle?: string;
  readonly ollamaUseNativeChat?: boolean;
}

const defaultSleep: SleepFn = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

function resolveRequestTimeoutMs(
  overrideMs: number | undefined,
  envVal: string | undefined,
  fallbackDefault: number = DEFAULT_AI_CONFIG.AI_REQUEST_TIMEOUT_MS,
): number {
  if (typeof overrideMs === 'number' && Number.isFinite(overrideMs) && overrideMs > 0) {
    return Math.round(overrideMs);
  }
  if (envVal?.trim()) {
    const parsed = Number(envVal.trim());
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.round(parsed);
    }
  }
  return fallbackDefault;
}

function parseProviderOrder(orderStr: string | undefined): AIProviderName[] {
  const raw = (orderStr ?? DEFAULT_AI_CONFIG.AI_PROVIDER_ORDER)
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const valid = new Set<string>(AI_PROVIDER_NAMES);
  const unique: AIProviderName[] = [];
  for (const name of raw) {
    if (valid.has(name) && !unique.includes(name as AIProviderName)) {
      unique.push(name as AIProviderName);
    }
  }
  return unique.length > 0 ? unique : ['gemini', 'groq', 'openrouter'];
}

export function selectModelForStage(
  provider: AIProviderName,
  stage: PipelineStage,
  env: AIEnvConfig,
): string {
  switch (provider) {
    case 'gemini':
      if (stage === 'debate_turn') {
        return env.GEMINI_MODEL_DEBATE ?? DEFAULT_AI_CONFIG.GEMINI_MODEL_DEBATE;
      }
      if (
        stage === 'claim_extraction' ||
        stage === 'eval_logic' ||
        stage === 'eval_perspective'
      ) {
        return env.GEMINI_MODEL_FAST ?? DEFAULT_AI_CONFIG.GEMINI_MODEL_FAST;
      }
      return env.GEMINI_MODEL_JUDGE ?? DEFAULT_AI_CONFIG.GEMINI_MODEL_JUDGE;

    case 'groq':
      if (stage === 'claim_extraction') {
        return env.GROQ_MODEL_FAST ?? DEFAULT_AI_CONFIG.GROQ_MODEL_FAST;
      }
      return env.GROQ_MODEL_PRIMARY ?? DEFAULT_AI_CONFIG.GROQ_MODEL_PRIMARY;

    case 'openrouter':
      return (
        env.OPENROUTER_MODEL_PRIMARY ??
        DEFAULT_AI_CONFIG.OPENROUTER_MODEL_PRIMARY
      );

    case 'ollama':
      return env.OLLAMA_MODEL ?? DEFAULT_AI_CONFIG.OLLAMA_MODEL;
  }
}

function resolveConfiguredProviders(
  env: AIEnvConfig,
  stage: PipelineStage,
): ResolvedProviderTarget[] {
  const order = parseProviderOrder(env.AI_PROVIDER_ORDER);
  const targets: ResolvedProviderTarget[] = [];

  for (const provider of order) {
    if (provider === 'gemini') {
      if (!env.GEMINI_API_KEY?.trim()) continue;
      targets.push({
        provider,
        baseUrl: env.GEMINI_BASE_URL ?? DEFAULT_AI_CONFIG.GEMINI_BASE_URL,
        apiKey: env.GEMINI_API_KEY.trim(),
        model: selectModelForStage(provider, stage, env),
        geminiEndpointMode: resolveGeminiEndpointMode(env.GEMINI_ENDPOINT_MODE),
        geminiFallbackModels: parseGeminiFallbackModels(
          env.GEMINI_FALLBACK_MODELS,
        ),
      });
    } else if (provider === 'groq') {
      if (!env.GROQ_API_KEY?.trim()) continue;
      const model = selectModelForStage(provider, stage, env);
      targets.push({
        provider,
        baseUrl: env.GROQ_BASE_URL ?? DEFAULT_AI_CONFIG.GROQ_BASE_URL,
        apiKey: env.GROQ_API_KEY,
        model,
        groqReasoningEffort:
          env.GROQ_REASONING_EFFORT?.trim() ||
          (model.toLowerCase().includes('gpt-oss') ? 'low' : undefined),
      });
    } else if (provider === 'openrouter') {
      if (!env.OPENROUTER_API_KEY?.trim()) continue;
      const primaryModel = selectModelForStage(provider, stage, env);
      const rawFallbacks = [
        ...(env.OPENROUTER_FALLBACK_MODELS ?? '')
          .split(',')
          .map((m) => m.trim())
          .filter(Boolean),
        ...(env.OPENROUTER_MODEL_FALLBACK?.trim()
          ? [env.OPENROUTER_MODEL_FALLBACK.trim()]
          : []),
      ];
      const openRouterFallbackModels: string[] = [];
      for (const m of rawFallbacks) {
        if (m !== primaryModel && !openRouterFallbackModels.includes(m)) {
          openRouterFallbackModels.push(m);
        }
      }
      targets.push({
        provider,
        baseUrl:
          env.OPENROUTER_BASE_URL ?? DEFAULT_AI_CONFIG.OPENROUTER_BASE_URL,
        apiKey: env.OPENROUTER_API_KEY,
        model: primaryModel,
        openRouterFallbackModels,
        openRouterSiteUrl: env.OPENROUTER_SITE_URL,
        openRouterAppTitle:
          env.OPENROUTER_APP_TITLE ?? DEFAULT_AI_CONFIG.OPENROUTER_APP_TITLE,
      });
    } else if (provider === 'ollama') {
      if (!env.OLLAMA_BASE_URL?.trim()) continue;
      targets.push({
        provider,
        baseUrl: env.OLLAMA_BASE_URL,
        model: selectModelForStage(provider, stage, env),
        ollamaUseNativeChat: env.OLLAMA_USE_NATIVE_CHAT === true,
      });
    }
  }

  return targets;
}

export class FallbackAIProvider implements AIProvider {
  private readonly env: AIEnvConfig;
  private readonly fetchImpl: FetchLike;
  private readonly onUsage?: AIUsageEmitter;
  private readonly onFlushUsage?: () => void | Promise<void>;
  private readonly sleepFn: SleepFn;
  private readonly maxBackoffMs: number;
  private readonly stageCooldownMs: number;
  private readonly maxExternalRequests: number;
  private readonly timeoutMs: number;
  private readonly attemptTimeoutMs: number;
  private readonly turnAttemptTimeoutMs: number;
  private externalRequestsUsed = 0;

  constructor(options: FallbackProviderOptions) {
    this.env = options.env;
    const providedFetch = options.fetchImpl;
    this.fetchImpl = (input, init) =>
      providedFetch && providedFetch !== globalThis.fetch
        ? providedFetch(input, init)
        : globalThis.fetch(input, init);
    this.onUsage = options.onUsage;
    this.onFlushUsage = options.onFlushUsage;
    this.sleepFn = options.sleepFn ?? defaultSleep;
    this.maxBackoffMs = options.maxBackoffMs ?? 2_500;
    this.stageCooldownMs = Math.min(options.stageCooldownMs ?? 6_000, 10_000);
    this.maxExternalRequests = Math.max(1, options.maxExternalRequests ?? 30);
    this.timeoutMs = resolveRequestTimeoutMs(
      options.timeoutMs,
      options.env.AI_REQUEST_TIMEOUT_MS,
      DEFAULT_AI_CONFIG.AI_REQUEST_TIMEOUT_MS,
    );
    const hasExplicitAttemptTimeout =
      (typeof options.attemptTimeoutMs === 'number' &&
        Number.isFinite(options.attemptTimeoutMs) &&
        options.attemptTimeoutMs > 0) ||
      Boolean(options.env.AI_ATTEMPT_TIMEOUT_MS?.trim());
    this.attemptTimeoutMs = Math.min(
      resolveRequestTimeoutMs(
        options.attemptTimeoutMs,
        options.env.AI_ATTEMPT_TIMEOUT_MS,
        DEFAULT_AI_CONFIG.AI_ATTEMPT_TIMEOUT_MS,
      ),
      this.timeoutMs,
    );
    this.turnAttemptTimeoutMs = hasExplicitAttemptTimeout
      ? this.attemptTimeoutMs
      : Math.min(DEFAULT_AI_CONFIG.AI_TURN_ATTEMPT_TIMEOUT_MS, this.timeoutMs);
  }

  async flushUsageLogs(): Promise<void> {
    if (this.onFlushUsage) {
      await this.onFlushUsage();
    }
  }

  private async emitUsage(
    stage: PipelineStage,
    target: ResolvedProviderTarget,
    status: AICallStatus,
    latencyMs: number,
    inputTokens: number | null,
    outputTokens: number | null,
    errorCode: string | null,
    context?: AICallContext,
    actualModel?: string,
  ): Promise<void> {
    if (!this.onUsage) return;
    // STRICT PRIVACY: metadata only — zero transcript text, prompt bodies, or API keys
    await this.onUsage({
      user_id: context?.userId ?? null,
      debate_id: context?.debateId ?? null,
      stage,
      provider: target.provider,
      model: actualModel ?? target.model,
      prompt_version: PROMPT_VERSIONS[stage],
      status,
      cache_hit: false,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      latency_ms: latencyMs,
      error_code: errorCode,
    });
  }

  private async runStage<T>(
    stage: PipelineStage,
    messages: readonly ChatMessage[],
    schema: ZodType<T>,
    context?: AICallContext,
  ): Promise<AICallResult<T>> {
    const targets = resolveConfiguredProviders(this.env, stage);
    if (targets.length === 0) {
      throw new AllProvidersFailedError(stage, []);
    }

    const attempts: { provider: AIProviderName; errorCode: string }[] = [];
    let totalRetries = 0;
    const stageStartedAt = Date.now();
    // Bound worst-case wall-clock duration on interactive debate turns so retries
    // and fallbacks never stack into a 30-50s hang on Cloudflare Workers.
    const stageWallBudgetMs =
      stage === 'debate_turn'
        ? Math.min(22_000, Math.max(this.timeoutMs * 2, this.timeoutMs))
        : null;
    const minWallFloorMs = Math.min(
      1_500,
      Math.max(10, Math.floor(this.turnAttemptTimeoutMs / 2)),
    );
    const getRemainingWallMs = (): number | null =>
      stageWallBudgetMs === null
        ? null
        : stageWallBudgetMs - (Date.now() - stageStartedAt);

    // Allow 1 bounded stage-level cooldown retry if all providers fail purely on HTTP_429
    for (let pass = 0; pass < 2; pass += 1) {
      let sawRateLimitInPass = false;
      let sawNonRateLimitFailureInPass = false;
      let maxRetryAfterMsInPass: number | null = null;

      for (let targetIdx = 0; targetIdx < targets.length; targetIdx += 1) {
        if (this.externalRequestsUsed >= this.maxExternalRequests) {
          attempts.push({
            provider: targets[targetIdx]!.provider,
            errorCode: 'SUBREQUEST_BUDGET_EXCEEDED',
          });
          sawNonRateLimitFailureInPass = true;
          break;
        }
        const target = targets[targetIdx]!;
        const hasNextProvider = targetIdx < targets.length - 1;
        const candidateModels =
          target.provider === 'openrouter' &&
          target.openRouterFallbackModels &&
          target.openRouterFallbackModels.length > 0
            ? [target.model, ...target.openRouterFallbackModels]
            : [target.model];

        for (let modelIdx = 0; modelIdx < candidateModels.length; modelIdx += 1) {
          if (this.externalRequestsUsed >= this.maxExternalRequests) {
            sawNonRateLimitFailureInPass = true;
            break;
          }
          const activeModel = candidateModels[modelIdx]!;
          const hasNextModel = modelIdx < candidateModels.length - 1;
          let currentMessages: ChatMessage[] = [...messages];
          let correctiveAttempted = false;
          let echoRetried = false;
          let questionRetried = false;
          let truncatedRetried = false;
          let moveToNextModel = false;

          while (true) {
            if (this.externalRequestsUsed >= this.maxExternalRequests) {
              sawNonRateLimitFailureInPass = true;
              break;
            }
            const remainingWallMs = getRemainingWallMs();
            if (remainingWallMs !== null && remainingWallMs < minWallFloorMs) {
              attempts.push({
                provider: target.provider,
                errorCode: 'TURN_TIME_BUDGET_EXCEEDED',
              });
              sawNonRateLimitFailureInPass = true;
              break;
            }
            const remainingBudget =
              this.maxExternalRequests - this.externalRequestsUsed;
            const startedAt = Date.now();
            const stageAttemptTimeoutMs =
              stage === 'debate_turn'
                ? this.turnAttemptTimeoutMs
                : this.attemptTimeoutMs;
            const rawProviderTimeoutMs =
              hasNextProvider || hasNextModel
                ? stageAttemptTimeoutMs
                : this.timeoutMs;
            const providerTimeoutMs =
              remainingWallMs !== null
                ? Math.max(minWallFloorMs, Math.min(rawProviderTimeoutMs, remainingWallMs))
                : rawProviderTimeoutMs;
            const clampedAttemptTimeoutMs =
              remainingWallMs !== null
                ? Math.max(minWallFloorMs, Math.min(stageAttemptTimeoutMs, remainingWallMs))
                : stageAttemptTimeoutMs;
            const countedFetch: FetchLike = (url, init) => {
              this.externalRequestsUsed += 1;
              return this.fetchImpl(url, init);
            };
            let currentAttemptModel = activeModel;
            try {
              const allowedGeminiFallbacks =
                target.geminiFallbackModels?.slice(
                  0,
                  Math.max(0, remainingBudget - 1),
                ) ?? [];
              const resp =
                target.provider === 'gemini'
                  ? await callGeminiNative(
                      {
                        apiKey: target.apiKey ?? '',
                        model: activeModel,
                        fallbackModels: allowedGeminiFallbacks,
                        endpointMode: target.geminiEndpointMode ?? 'ai_studio',
                        wireSchema: WIRE_STAGE_SCHEMAS[stage],
                        messages: currentMessages,
                        thinkingLevel: defaultThinkingLevelForModel(activeModel),
                        maxOutputTokens: stage === 'debate_turn' ? 4096 : 8192,
                        timeoutMs: providerTimeoutMs,
                        attemptTimeoutMs: clampedAttemptTimeoutMs,
                        onAttemptStart: (m) => {
                          currentAttemptModel = m;
                        },
                        onAttemptFailure: async (ev) => {
                          await this.emitUsage(
                            stage,
                            target,
                            ev.status,
                            ev.latencyMs,
                            null,
                            null,
                            ev.errorCode,
                            context,
                            ev.model,
                          );
                        },
                      },
                      countedFetch,
                    )
                  : await callOpenAICompat(
                      {
                        provider: target.provider,
                        baseUrl: target.baseUrl,
                        apiKey: target.apiKey,
                        model: activeModel,
                        schemaName: `tafakkur_${stage}`,
                        wireSchema: WIRE_STAGE_SCHEMAS[stage],
                        messages: currentMessages,
                        temperature: stage === 'debate_turn' ? 0.35 : 0.01,
                        maxTokens: stage === 'debate_turn' ? 2048 : 4096,
                        reasoningEffort: target.groqReasoningEffort,
                        timeoutMs: providerTimeoutMs,
                        openRouterSiteUrl: target.openRouterSiteUrl,
                        openRouterAppTitle: target.openRouterAppTitle,
                        ollamaUseNativeChat: target.ollamaUseNativeChat,
                      },
                      countedFetch,
                    );

              const parsed = parseAndValidateStageOutput(resp.content, schema);
              if (!parsed.ok) {
                if (parsed.errorCode === 'SCHEMA_MISMATCH') {
                  console.warn(
                    `[ai_schema_mismatch] stage=${stage} provider=${target.provider} model=${resp.model} issues=${parsed.errorSummary}`,
                  );
                }
                await this.emitUsage(
                  stage,
                  target,
                  'malformed_json',
                  resp.latencyMs,
                  resp.inputTokens,
                  resp.outputTokens,
                  parsed.errorCode,
                  context,
                  resp.model,
                );

                if (!correctiveAttempted) {
                  correctiveAttempted = true;
                  totalRetries += 1;
                  currentMessages = [
                    ...messages,
                    { role: 'assistant', content: resp.content },
                    {
                      role: 'user',
                      content: `Your previous output failed JSON/schema validation (${parsed.errorSummary}). Return ONLY a single valid JSON object matching the exact required schema.`,
                    },
                  ];
                  continue;
                }

                attempts.push({
                  provider: target.provider,
                  errorCode: parsed.errorCode,
                });
                break;
              }

              // Citation grounding check when validTurnCodes are supplied
              if (
                context?.validTurnCodes &&
                context.validTurnCodes.length > 0
              ) {
                const grounding = validateCitationCodes(
                  parsed.data,
                  context.validTurnCodes,
                  context.validTurnIds,
                );
                if (!grounding.ok) {
                  await this.emitUsage(
                    stage,
                    target,
                    'malformed_json',
                    resp.latencyMs,
                    resp.inputTokens,
                    resp.outputTokens,
                    'HALLUCINATED_CITATION',
                    context,
                    resp.model,
                  );

                  if (!correctiveAttempted) {
                    correctiveAttempted = true;
                    totalRetries += 1;
                    currentMessages = [
                      ...messages,
                      { role: 'assistant', content: resp.content },
                      {
                        role: 'user',
                        content: `Citation grounding error: ${grounding.summary}. Valid turn codes are: ${context.validTurnCodes.join(', ')}. Fix all citations and return ONLY valid JSON.`,
                      },
                    ];
                    continue;
                  }

                  attempts.push({
                    provider: target.provider,
                    errorCode: 'HALLUCINATED_CITATION',
                  });
                  break;
                }
              }

              // Anti-echo guard for debate_turn: never accept a verbatim/near-verbatim parrot of the user's turn
              if (
                stage === 'debate_turn' &&
                context?.lastUserText &&
                isEchoOfUserTurn(
                  (parsed.data as DebateTurnOutput).opponent_reply,
                  context.lastUserText,
                )
              ) {
                await this.emitUsage(
                  stage,
                  target,
                  'malformed_json',
                  resp.latencyMs,
                  resp.inputTokens,
                  resp.outputTokens,
                  'ECHO_USER_TURN',
                  context,
                  resp.model,
                );

                if (!correctiveAttempted) {
                  correctiveAttempted = true;
                  echoRetried = true;
                  totalRetries += 1;
                  currentMessages = [
                    ...messages,
                    { role: 'assistant', content: resp.content },
                    {
                      role: 'user',
                      content: `${ECHO_CORRECTIVE_INSTRUCTION} Return ONLY valid JSON matching the exact schema.`,
                    },
                  ];
                  continue;
                }

                attempts.push({
                  provider: target.provider,
                  errorCode: 'ECHO_USER_TURN',
                });
                break;
              }

              // Lightweight 1-shot retry if debate_turn reply omitted a closing question
              // (gracefully accept without retrying if turn wall-clock budget is tight)
              const remainingForQuestionRetry = getRemainingWallMs();
              if (
                stage === 'debate_turn' &&
                !context?.is_closing_turn &&
                !questionRetried &&
                !correctiveAttempted &&
                !(parsed.data as DebateTurnOutput).opponent_reply.includes('?') &&
                (remainingForQuestionRetry === null ||
                  remainingForQuestionRetry >= 5_000)
              ) {
                questionRetried = true;
                totalRetries += 1;
                currentMessages = [
                  ...messages,
                  { role: 'assistant', content: resp.content },
                  {
                    role: 'user',
                    content: `${MISSING_QUESTION_CORRECTIVE_INSTRUCTION} Return ONLY valid JSON matching the exact schema.`,
                  },
                ];
                continue;
              }

              const finalStatus: AICallStatus = totalRetries > 0 ? 'retry' : 'ok';
              await this.emitUsage(
                stage,
                target,
                finalStatus,
                resp.latencyMs,
                resp.inputTokens,
                resp.outputTokens,
                null,
                context,
                resp.model,
              );

              return {
                data: parsed.data,
                provider: target.provider,
                model: resp.model,
                promptVersion: PROMPT_VERSIONS[stage],
                inputTokens: resp.inputTokens,
                outputTokens: resp.outputTokens,
                latencyMs: resp.latencyMs,
                retries: totalRetries,
                status: finalStatus,
                finishReason: resp.finishReason ?? null,
                echoRetried,
              };
            } catch (err) {
              const latencyMs = Math.max(0, Date.now() - startedAt);
              if (err instanceof CompatClientError) {
                if (err.kind === 'AUTH') {
                  sawNonRateLimitFailureInPass = true;
                  await this.emitUsage(
                    stage,
                    target,
                    'error',
                    latencyMs,
                    null,
                    null,
                    `HTTP_${err.statusCode ?? 'AUTH'}`,
                    context,
                    currentAttemptModel,
                  );
                  attempts.push({
                    provider: target.provider,
                    errorCode: `HTTP_${err.statusCode ?? 'AUTH'}`,
                  });
                  // Immediate failover on 401/403 without retrying other models on same provider
                  break;
                }

                if (err.kind === 'RATE_LIMITED') {
                  sawRateLimitInPass = true;
                  if (err.retryAfterMs !== null) {
                    maxRetryAfterMsInPass = Math.max(
                      maxRetryAfterMsInPass ?? 0,
                      err.retryAfterMs,
                    );
                  }
                  await this.emitUsage(
                    stage,
                    target,
                    'rate_limited',
                    latencyMs,
                    null,
                    null,
                    'HTTP_429',
                    context,
                    currentAttemptModel,
                  );
                  if (hasNextModel) {
                    moveToNextModel = true;
                    totalRetries += 1;
                    break;
                  }
                  // Immediate 0ms failover when another configured provider remains;
                  // only wait (capped <= 4000ms) if this is the last provider on the final pass.
                  if (!hasNextProvider && pass === 1) {
                    const delayMs = Math.min(
                      err.retryAfterMs ?? 500,
                      Math.min(this.maxBackoffMs, 4_000),
                    );
                    if (delayMs > 0) {
                      await this.sleepFn(delayMs);
                    }
                  }
                  attempts.push({
                    provider: target.provider,
                    errorCode: 'HTTP_429',
                  });
                  totalRetries += 1;
                  break;
                }

                if (err.kind === 'TRUNCATED' && !truncatedRetried) {
                  truncatedRetried = true;
                  totalRetries += 1;
                  await this.emitUsage(
                    stage,
                    target,
                    'retry',
                    latencyMs,
                    null,
                    null,
                    'FINISH_REASON_LENGTH',
                    context,
                    currentAttemptModel,
                  );
                  continue;
                }

                sawNonRateLimitFailureInPass = true;
                await this.emitUsage(
                  stage,
                  target,
                  'error',
                  latencyMs,
                  null,
                  null,
                  err.kind,
                  context,
                  currentAttemptModel,
                );
                if (
                  hasNextModel &&
                  (err.kind === 'TIMEOUT' ||
                    (err.kind === 'SERVER_ERROR' && err.statusCode === 503))
                ) {
                  moveToNextModel = true;
                  totalRetries += 1;
                  break;
                }
                const delayMs = Math.min(300, this.maxBackoffMs);
                if (delayMs > 0) {
                  await this.sleepFn(delayMs);
                }
                attempts.push({ provider: target.provider, errorCode: err.kind });
                totalRetries += 1;
                break;
              }

              await this.emitUsage(
                stage,
                target,
                'error',
                latencyMs,
                null,
                null,
                'UNKNOWN_ERROR',
                context,
                currentAttemptModel,
              );
              attempts.push({
                provider: target.provider,
                errorCode: 'UNKNOWN_ERROR',
              });
              totalRetries += 1;
              break;
            }
          }

          if (!moveToNextModel) {
            break;
          }
        }
      }

      // Bounded single stage-level cooldown retry when all providers failed purely on HTTP_429
      // (wait Retry-After capped at 10000ms, default 6000ms) while staying under subrequest & wall budgets.
      const remainingForPass2 = getRemainingWallMs();
      if (
        pass === 0 &&
        sawRateLimitInPass &&
        !sawNonRateLimitFailureInPass &&
        this.externalRequestsUsed < this.maxExternalRequests &&
        (remainingForPass2 === null || remainingForPass2 >= 6_000)
      ) {
        const cooldownMs = Math.min(
          maxRetryAfterMsInPass ?? this.stageCooldownMs,
          10_000,
        );
        if (cooldownMs > 0) {
          await this.sleepFn(cooldownMs);
        }
        continue;
      }
      break;
    }

    throw new AllProvidersFailedError(stage, attempts);
  }

  generateDebateTurn(
    input: DebateTurnPromptInput,
  ): Promise<AICallResult<DebateTurnOutput>> {
    const validCodes = [
      ...input.history.map((t) => t.turn_code),
      input.incoming_turn_code,
    ];
    return this.runStage(
      'debate_turn',
      buildDebateTurnPrompt(input),
      debateTurnOutputSchema,
      {
        ...input.context,
        validTurnCodes: input.context?.validTurnCodes ?? validCodes,
        lastUserText: input.incoming_user_message,
        is_closing_turn: input.is_closing_turn,
      },
    );
  }

  extractClaims(
    input: ClaimExtractionPromptInput,
  ): Promise<AICallResult<ClaimExtractionOutput>> {
    return this.runStage(
      'claim_extraction',
      buildClaimExtractionPrompt(input),
      claimExtractionOutputSchema,
      {
        ...input.context,
        validTurnCodes:
          input.context?.validTurnCodes ??
          input.indexed_turns.map((t) => t.turn_code),
        validTurnIds:
          input.context?.validTurnIds ?? input.indexed_turns.map((t) => t.id),
      },
    );
  }

  evaluateLogic(
    input: EvalLogicPromptInput,
  ): Promise<AICallResult<EvalLogicOutput>> {
    return this.runStage(
      'eval_logic',
      buildEvalLogicPrompt(input),
      evalLogicOutputSchema,
      {
        ...input.context,
        validTurnCodes:
          input.context?.validTurnCodes ??
          input.indexed_turns.map((t) => t.turn_code),
        validTurnIds:
          input.context?.validTurnIds ?? input.indexed_turns.map((t) => t.id),
      },
    );
  }

  evaluateEvidence(
    input: EvalEvidencePromptInput,
  ): Promise<AICallResult<EvalEvidenceOutput>> {
    return this.runStage(
      'eval_evidence',
      buildEvalEvidencePrompt(input),
      evalEvidenceOutputSchema,
      {
        ...input.context,
        validTurnCodes:
          input.context?.validTurnCodes ??
          input.indexed_turns.map((t) => t.turn_code),
        validTurnIds:
          input.context?.validTurnIds ?? input.indexed_turns.map((t) => t.id),
      },
    );
  }

  evaluatePushback(
    input: EvalPushbackPromptInput,
  ): Promise<AICallResult<EvalPushbackOutput>> {
    return this.runStage(
      'eval_pushback',
      buildEvalPushbackPrompt(input),
      evalPushbackOutputSchema,
      {
        ...input.context,
        validTurnCodes:
          input.context?.validTurnCodes ??
          input.indexed_turns.map((t) => t.turn_code),
        validTurnIds:
          input.context?.validTurnIds ?? input.indexed_turns.map((t) => t.id),
      },
    );
  }

  evaluatePerspective(
    input: EvalPerspectivePromptInput,
  ): Promise<AICallResult<EvalPerspectiveOutput>> {
    return this.runStage(
      'eval_perspective',
      buildEvalPerspectivePrompt(input),
      evalPerspectiveOutputSchema,
      {
        ...input.context,
        validTurnCodes:
          input.context?.validTurnCodes ??
          input.indexed_turns.map((t) => t.turn_code),
        validTurnIds:
          input.context?.validTurnIds ?? input.indexed_turns.map((t) => t.id),
      },
    );
  }

  compareSides(
    input: CrossSidePromptInput,
  ): Promise<AICallResult<CrossSideOutput>> {
    return this.runStage(
      'cross_side',
      buildCrossSidePrompt(input),
      crossSideOutputSchema,
      {
        ...input.context,
        validTurnCodes:
          input.context?.validTurnCodes ??
          input.indexed_turns.map((t) => t.turn_code),
        validTurnIds:
          input.context?.validTurnIds ?? input.indexed_turns.map((t) => t.id),
      },
    );
  }

  generateReflection(
    input: ReflectionWriterPromptInput,
  ): Promise<AICallResult<ReflectionWriterOutput>> {
    return this.runStage(
      'reflection_writer',
      buildReflectionWriterPrompt(input),
      reflectionWriterOutputSchema,
      {
        ...input.context,
        validTurnCodes:
          input.context?.validTurnCodes ??
          input.pre_pass.indexed_turns.map((t) => t.turn_code),
        validTurnIds:
          input.context?.validTurnIds ??
          input.pre_pass.indexed_turns.map((t) => t.id),
      },
    );
  }
}
