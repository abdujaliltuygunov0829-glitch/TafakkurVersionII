// =============================================================================
// Manual Live AI Smoke Helper (NOT run by `npm test`)
// Run with:
//   npx tsx scripts/smoke_ai.ts
//   npx tsx scripts/smoke_ai.ts --provider=groq
//   npx tsx scripts/smoke_ai.ts --provider=gemini
// Auto-loads `.dev.vars` (simple parser, zero extra dependencies), respects
// `AI_PROVIDER_ORDER` (or `--provider=<name>`) and `AI_REQUEST_TIMEOUT_MS`,
// and prints provider, model, HTTP status, latency ms, and parsed JSON
// (NEVER printing any API key).
// =============================================================================

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { debateTurnOutputSchema } from '../shared/schemas/ai.ts';
import {
  callGeminiNative,
  defaultThinkingLevelForModel,
  parseGeminiFallbackModels,
  resolveGeminiEndpointMode,
} from '../worker/src/ai/geminiNativeClient.ts';
import { parseAndValidateStageOutput } from '../worker/src/ai/jsonGuard.ts';
import {
  callOpenAICompat,
  type ChatMessage,
  type CompatCompletionResponse,
  type FetchLike,
} from '../worker/src/ai/openaiCompatClient.ts';
import {
  AI_PROVIDER_NAMES,
  DEFAULT_AI_CONFIG,
  type AIProviderName,
} from '../worker/src/ai/types.ts';
import { debateTurnWireSchema } from '../worker/src/ai/wireSchemas.ts';

function loadDevVars(filePath: string): void {
  if (!existsSync(filePath)) return;
  const raw = readFileSync(filePath, 'utf8');
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

function isRealSecret(val: string | undefined): val is string {
  const trimmed = val?.trim();
  if (!trimmed) return false;
  return (
    !trimmed.startsWith('REPLACE_WITH_') && !trimmed.startsWith('YOUR_')
  );
}

function parseProviderFlag(argv: readonly string[]): AIProviderName | null {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (arg.startsWith('--provider=')) {
      const val = arg.slice('--provider='.length).trim().toLowerCase();
      if ((AI_PROVIDER_NAMES as readonly string[]).includes(val)) {
        return val as AIProviderName;
      }
      throw new Error(
        `Unsupported --provider="${val}". Valid options: ${AI_PROVIDER_NAMES.join(', ')}`,
      );
    }
    if (arg === '--provider' && argv[i + 1]) {
      const val = argv[i + 1]!.trim().toLowerCase();
      if ((AI_PROVIDER_NAMES as readonly string[]).includes(val)) {
        return val as AIProviderName;
      }
      throw new Error(
        `Unsupported --provider="${val}". Valid options: ${AI_PROVIDER_NAMES.join(', ')}`,
      );
    }
  }
  return null;
}

function resolveProviderList(explicit: AIProviderName | null): AIProviderName[] {
  if (explicit) return [explicit];
  const raw =
    process.env.AI_PROVIDER_ORDER?.trim() || DEFAULT_AI_CONFIG.AI_PROVIDER_ORDER;
  const valid = new Set<string>(AI_PROVIDER_NAMES);
  const ordered: AIProviderName[] = [];
  for (const part of raw.split(',')) {
    const name = part.trim().toLowerCase();
    if (valid.has(name) && !ordered.includes(name as AIProviderName)) {
      ordered.push(name as AIProviderName);
    }
  }
  return ordered.length > 0 ? ordered : ['gemini', 'groq', 'openrouter'];
}

function resolveTimeoutMs(): number {
  const raw = process.env.AI_REQUEST_TIMEOUT_MS?.trim();
  if (raw) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) return Math.round(parsed);
  }
  return DEFAULT_AI_CONFIG.AI_REQUEST_TIMEOUT_MS;
}

loadDevVars(resolve(process.cwd(), '.dev.vars'));

const smokeMessages: readonly ChatMessage[] = [
  {
    role: 'system',
    content:
      'You are a Socratic debate opponent. Reply ONLY with valid JSON matching the required schema.',
  },
  {
    role: 'user',
    content:
      'Topic: Should AI-generated art qualify for copyright?\nTurn T1 (user): Iterative prompting and curation involve genuine creative direction similar to photography.\nChallenge this claim concisely and cite T1.',
  },
];

async function runForProvider(
  provider: AIProviderName,
  timeoutMs: number,
  fetchImpl: FetchLike,
): Promise<CompatCompletionResponse | null> {
  if (provider === 'gemini') {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!isRealSecret(apiKey)) return null;
    const model =
      process.env.GEMINI_MODEL_DEBATE?.trim() ||
      DEFAULT_AI_CONFIG.GEMINI_MODEL_DEBATE;
    const endpointMode = resolveGeminiEndpointMode(
      process.env.GEMINI_ENDPOINT_MODE,
    );
    const fallbackModels = parseGeminiFallbackModels(
      process.env.GEMINI_FALLBACK_MODELS,
    );
    return callGeminiNative(
      {
        apiKey: apiKey.trim(),
        model,
        fallbackModels,
        endpointMode,
        wireSchema: debateTurnWireSchema,
        thinkingLevel: defaultThinkingLevelForModel(model),
        maxOutputTokens: 4096,
        timeoutMs,
        messages: smokeMessages,
      },
      fetchImpl,
    );
  }

  if (provider === 'groq') {
    const apiKey = process.env.GROQ_API_KEY;
    if (!isRealSecret(apiKey)) return null;
    const model =
      process.env.GROQ_MODEL_PRIMARY?.trim() ||
      DEFAULT_AI_CONFIG.GROQ_MODEL_PRIMARY;
    return callOpenAICompat(
      {
        provider: 'groq',
        baseUrl:
          process.env.GROQ_BASE_URL?.trim() || DEFAULT_AI_CONFIG.GROQ_BASE_URL,
        apiKey: apiKey.trim(),
        model,
        schemaName: 'tafakkur_debate_turn',
        wireSchema: debateTurnWireSchema,
        messages: smokeMessages,
        temperature: 0.35,
        maxTokens: 1024,
        timeoutMs,
      },
      fetchImpl,
    );
  }

  if (provider === 'openrouter') {
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!isRealSecret(apiKey)) return null;
    const model =
      process.env.OPENROUTER_MODEL_PRIMARY?.trim() ||
      DEFAULT_AI_CONFIG.OPENROUTER_MODEL_PRIMARY;
    return callOpenAICompat(
      {
        provider: 'openrouter',
        baseUrl:
          process.env.OPENROUTER_BASE_URL?.trim() ||
          DEFAULT_AI_CONFIG.OPENROUTER_BASE_URL,
        apiKey: apiKey.trim(),
        model,
        schemaName: 'tafakkur_debate_turn',
        wireSchema: debateTurnWireSchema,
        messages: smokeMessages,
        temperature: 0.35,
        maxTokens: 1024,
        timeoutMs,
        openRouterSiteUrl: process.env.OPENROUTER_SITE_URL,
        openRouterAppTitle:
          process.env.OPENROUTER_APP_TITLE ||
          DEFAULT_AI_CONFIG.OPENROUTER_APP_TITLE,
      },
      fetchImpl,
    );
  }

  const ollamaUrl = process.env.OLLAMA_BASE_URL?.trim();
  if (!ollamaUrl) return null;
  const model =
    process.env.OLLAMA_MODEL?.trim() || DEFAULT_AI_CONFIG.OLLAMA_MODEL;
  return callOpenAICompat(
    {
      provider: 'ollama',
      baseUrl: ollamaUrl,
      model,
      schemaName: 'tafakkur_debate_turn',
      wireSchema: debateTurnWireSchema,
      messages: smokeMessages,
      temperature: 0.35,
      maxTokens: 1024,
      timeoutMs,
    },
    fetchImpl,
  );
}

async function main(): Promise<void> {
  const explicitProvider = parseProviderFlag(process.argv.slice(2));
  const providers = resolveProviderList(explicitProvider);
  const timeoutMs = resolveTimeoutMs();

  let attemptedAny = false;
  let lastError: unknown = null;

  for (const provider of providers) {
    let lastHttpStatus: number | null = null;
    const trackingFetch: FetchLike = async (input, init) => {
      const res = await globalThis.fetch(input, init);
      lastHttpStatus = res.status;
      return res;
    };

    try {
      const response = await runForProvider(provider, timeoutMs, trackingFetch);
      if (!response) {
        if (explicitProvider) {
          console.error(
            `Provider "${provider}" is not configured in .dev.vars or environment.`,
          );
          process.exit(1);
        }
        continue;
      }

      attemptedAny = true;
      const validated = parseAndValidateStageOutput(
        response.content,
        debateTurnOutputSchema,
      );

      console.log(`Provider:    ${provider}`);
      console.log(`Model:       ${response.model}`);
      console.log(`HTTP Status: ${String(lastHttpStatus)}`);
      console.log(`Latency:     ${response.latencyMs}ms`);
      console.log(
        `Tokens:      in=${String(response.inputTokens ?? '-')}, out=${String(response.outputTokens ?? '-')}`,
      );

      if (validated.ok) {
        console.log('Parsed JSON (Zod-validated):');
        console.log(JSON.stringify(validated.data, null, 2));
        return;
      }

      throw new Error(
        `Schema validation failed (${validated.errorCode}): ${validated.errorSummary}`,
      );
    } catch (err) {
      attemptedAny = true;
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(
        `[smoke] provider=${provider} http=${String(lastHttpStatus ?? '-')} failed: ${msg}`,
      );
    }
  }

  if (!attemptedAny) {
    console.error(
      `No configured AI providers found for order [${providers.join(', ')}]. Check .dev.vars.`,
    );
    process.exit(1);
  }

  const finalMsg =
    lastError instanceof Error ? lastError.message : String(lastError);
  console.error(`Smoke test failed across [${providers.join(', ')}]: ${finalMsg}`);
  process.exit(1);
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error('Smoke test failed:', msg);
  process.exit(1);
});
