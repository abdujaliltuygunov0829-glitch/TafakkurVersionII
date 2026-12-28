import { describe, expect, it } from 'vitest';
import {
  AllProvidersFailedError,
  FallbackAIProvider,
} from '../fallbackProvider.js';
import { isEchoOfUserTurn } from '../jsonGuard.js';
import type { FetchLike } from '../openaiCompatClient.js';
import type {
  AIEnvConfig,
  AIUsageLogRecord,
  ClaimExtractionPromptInput,
  DebateTurnPromptInput,
} from '../types.js';

function jsonResponse(
  body: unknown,
  status = 200,
  headers?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function openAIChatBody(content: string, model = 'mock-model') {
  return {
    model,
    choices: [{ message: { content } }],
    usage: { prompt_tokens: 120, completion_tokens: 45 },
  };
}

function geminiNativeBody(content: string, model = 'gemini-3.8-flash') {
  return {
    modelVersion: model,
    candidates: [{ content: { parts: [{ text: content }] } }],
    usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 45 },
  };
}

const sampleDebateTurnInput: DebateTurnPromptInput = {
  round: 'ROUND_1',
  assigned_round1_position: 'POSITION_A',
  user_current_position: 'POSITION_A',
  topic: {
    title: 'Should AI-generated art qualify for copyright?',
    neutral_context: 'Neutral context about human authorship and generative tools.',
    position_a_label: 'AI art with human direction should qualify',
    position_b_label: 'AI art should belong to the public domain',
  },
  history: [],
  incoming_user_message:
    'SECRET_USER_TRANSCRIPT_PHRASE_XYZ iterative prompting is creative control.',
  incoming_turn_code: 'T1',
  context: { userId: 'user-1', debateId: 'debate-1' },
};

const validDebateTurnPayload = {
  opponent_reply: 'How do you separate human curation from stochastic output?',
  readiness_flag: 'partial',
  missed_point: null,
  cited_turn_codes: ['T1'],
  probe_focus: 'authorship threshold',
};

const sampleClaimInput: ClaimExtractionPromptInput = {
  topic: sampleDebateTurnInput.topic,
  assigned_round1_position: 'POSITION_A',
  indexed_turns: [
    {
      id: 'turn-1',
      round: 'ROUND_1',
      turn_index: 1,
      turn_code: 'T1',
      speaker: 'user',
      position: 'POSITION_A',
      content: 'Iterative curation mirrors photography.',
      word_count: 5,
    },
  ],
  context: { userId: 'user-1', debateId: 'debate-1' },
};

describe('FallbackAIProvider', () => {
  it('fails over immediately (0ms sleep) on Gemini 429 when Groq is next, and backs off only on the last provider', async () => {
    const calledUrls: string[] = [];
    const sleepCalls: number[] = [];
    const usageLogs: AIUsageLogRecord[] = [];

    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes('generativelanguage.googleapis.com')) {
        return jsonResponse({ error: 'rate limited' }, 429, {
          'retry-after': '1',
        });
      }
      return jsonResponse(
        openAIChatBody(JSON.stringify(validDebateTurnPayload), 'openai/gpt-oss-120b'),
      );
    };

    const env: AIEnvConfig = {
      GEMINI_API_KEY: 'secret-gemini-key-999',
      GROQ_API_KEY: 'secret-groq-key-888',
      AI_PROVIDER_ORDER: 'gemini,groq,openrouter',
    };

    const provider = new FallbackAIProvider({
      env,
      fetchImpl: mockFetch,
      sleepFn: async (ms) => {
        sleepCalls.push(ms);
      },
      onUsage: (rec) => {
        usageLogs.push(rec);
      },
    });

    const result = await provider.generateDebateTurn(sampleDebateTurnInput);

    expect(result.provider).toBe('groq');
    expect(result.data.readiness_flag).toBe('partial');
    // 2 Gemini models (3.5-flash-lite -> helium) on 429 + 1 Groq call = 3
    expect(calledUrls.length).toBe(3);
    // Immediate 0ms failover because Groq was next in AI_PROVIDER_ORDER
    expect(sleepCalls).toEqual([]);
    expect(usageLogs.map((u) => `${u.provider}:${u.status}`)).toEqual([
      'gemini:rate_limited',
      'gemini:rate_limited',
      'groq:retry',
    ]);

    // When it is the LAST configured provider, 429 triggers 1 bounded stage cooldown retry then backs off on final pass
    const lastProviderSleeps: number[] = [];
    const singleProvider = new FallbackAIProvider({
      env: {
        GEMINI_API_KEY: 'only-gemini-key',
        GEMINI_FALLBACK_MODELS: '',
        AI_PROVIDER_ORDER: 'gemini',
      },
      fetchImpl: async () =>
        jsonResponse({ error: 'rate limited' }, 429, { 'retry-after': '1' }),
      sleepFn: async (ms) => {
        lastProviderSleeps.push(ms);
      },
      stageCooldownMs: 2000,
    });
    await expect(
      singleProvider.generateDebateTurn(sampleDebateTurnInput),
    ).rejects.toThrow(AllProvidersFailedError);
    // Pass 0 saw Retry-After=1s (1000ms) -> bounded stage cooldown retry used 1000ms; Pass 1 backed off 1000ms
    expect(lastProviderSleeps).toEqual([1000, 1000]);
  });

  it('skips retry on Gemini 401 and fails over immediately to Groq', async () => {
    const sleepCalls: number[] = [];
    const calledUrls: string[] = [];

    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes('generativelanguage.googleapis.com')) {
        return jsonResponse({ error: 'unauthorized' }, 401);
      }
      return jsonResponse(
        openAIChatBody(JSON.stringify(validDebateTurnPayload)),
      );
    };

    const provider = new FallbackAIProvider({
      env: {
        GEMINI_API_KEY: 'bad-key',
        GROQ_API_KEY: 'good-groq-key',
      },
      fetchImpl: mockFetch,
      sleepFn: async (ms) => {
        sleepCalls.push(ms);
      },
    });

    const res = await provider.generateDebateTurn(sampleDebateTurnInput);
    expect(res.provider).toBe('groq');
    expect(calledUrls.length).toBe(2);
    expect(sleepCalls).toEqual([]);
  });

  it('skips unconfigured providers and enforces Groq payload hygiene', async () => {
    let capturedGroqBody: Record<string, unknown> | null = null;
    const calledUrls: string[] = [];

    const mockFetch: FetchLike = async (input, init) => {
      calledUrls.push(String(input));
      capturedGroqBody = JSON.parse(String(init?.body ?? '{}')) as Record<
        string,
        unknown
      >;
      return jsonResponse(
        openAIChatBody(
          JSON.stringify({
            claims: [
              {
                claim_id: 'c1',
                round: 'ROUND_1',
                position: 'POSITION_A',
                turn_id: 'turn-1',
                turn_code: 'T1',
                claim_text: 'Iterative curation mirrors photography.',
                is_central_thesis: true,
                matches_common_argument: true,
              },
            ],
            cited_turn_codes: ['T1'],
            confidence: 'high',
          }),
        ),
      );
    };

    const provider = new FallbackAIProvider({
      env: {
        // GEMINI_API_KEY intentionally omitted -> must be skipped
        GROQ_API_KEY: 'groq-key',
        AI_PROVIDER_ORDER: 'gemini,groq',
      },
      fetchImpl: mockFetch,
    });

    const res = await provider.extractClaims(sampleClaimInput);
    expect(res.provider).toBe('groq');
    expect(calledUrls.length).toBe(1);
    expect(calledUrls[0]).toContain('api.groq.com');

    expect(capturedGroqBody).not.toBeNull();
    expect(capturedGroqBody!['logprobs']).toBeUndefined();
    expect(capturedGroqBody!['logit_bias']).toBeUndefined();
    expect(capturedGroqBody!['top_logprobs']).toBeUndefined();
    expect(capturedGroqBody!['temperature']).toBeGreaterThan(0);

    const msgs = capturedGroqBody!['messages'] as Array<Record<string, unknown>>;
    for (const msg of msgs) {
      expect(msg['name']).toBeUndefined();
    }
  });

  it('repairs code-fenced JSON, retries once on schema error, and fails over if still invalid', async () => {
    const fencedJson = '```json\n' + JSON.stringify(validDebateTurnPayload) + '\n```';

    // 1. Code-fenced JSON succeeds immediately on Gemini (native REST)
    const fencedProvider = new FallbackAIProvider({
      env: { GEMINI_API_KEY: 'gem-key' },
      fetchImpl: async () => jsonResponse(geminiNativeBody(fencedJson)),
    });
    const fencedRes = await fencedProvider.generateDebateTurn(sampleDebateTurnInput);
    expect(fencedRes.provider).toBe('gemini');
    expect(fencedRes.retries).toBe(0);

    // 2. Invalid schema on Gemini triggers 1 corrective retry then fails over to Groq
    const requestsByHost: string[] = [];
    let geminiCalls = 0;
    const failoverProvider = new FallbackAIProvider({
      env: { GEMINI_API_KEY: 'gem-key', GROQ_API_KEY: 'groq-key' },
      fetchImpl: async (input) => {
        const url = String(input);
        requestsByHost.push(url);
        if (url.includes('generativelanguage.googleapis.com')) {
          geminiCalls += 1;
          return jsonResponse(geminiNativeBody('{"bad_field": true}'));
        }
        return jsonResponse(
          openAIChatBody(JSON.stringify(validDebateTurnPayload)),
        );
      },
    });

    const res = await failoverProvider.generateDebateTurn(sampleDebateTurnInput);
    expect(geminiCalls).toBe(2); // 1 initial + 1 corrective retry
    expect(res.provider).toBe('groq');
    expect(requestsByHost.length).toBe(3);
  });

  it('catches hallucinated T99 citation and retries with valid turn code guidance', async () => {
    let callCount = 0;
    let secondCallBody = '';

    const mockFetch: FetchLike = async (_input, init) => {
      callCount += 1;
      if (callCount === 1) {
        return jsonResponse(
          geminiNativeBody(
            JSON.stringify({
              claims: [
                {
                  claim_id: 'c1',
                  round: 'ROUND_1',
                  position: 'POSITION_A',
                  turn_id: 'turn-1',
                  turn_code: 'T99', // Hallucinated!
                  claim_text: 'Claim',
                  is_central_thesis: true,
                  matches_common_argument: false,
                },
              ],
              cited_turn_codes: ['T99'],
              confidence: 'high',
            }),
          ),
        );
      }
      secondCallBody = String(init?.body ?? '');
      return jsonResponse(
        geminiNativeBody(
          JSON.stringify({
            claims: [
              {
                claim_id: 'c1',
                round: 'ROUND_1',
                position: 'POSITION_A',
                turn_id: 'turn-1',
                turn_code: 'T1',
                claim_text: 'Claim',
                is_central_thesis: true,
                matches_common_argument: false,
              },
            ],
            cited_turn_codes: ['T1'],
            confidence: 'high',
          }),
        ),
      );
    };

    const provider = new FallbackAIProvider({
      env: { GEMINI_API_KEY: 'gem-key' },
      fetchImpl: mockFetch,
    });

    const res = await provider.extractClaims(sampleClaimInput);
    expect(callCount).toBe(2);
    expect(secondCallBody).toContain('Hallucinated turn_code(s): T99');
    expect(res.data.cited_turn_codes).toEqual(['T1']);
  });

  it('never leaks raw transcript text, prompt bodies, or API keys into ai_usage_logs', async () => {
    const usageLogs: AIUsageLogRecord[] = [];
    const env: AIEnvConfig = {
      GEMINI_API_KEY: 'SUPER_SECRET_GEMINI_TOKEN_123',
      GROQ_API_KEY: 'SUPER_SECRET_GROQ_TOKEN_456',
    };

    const provider = new FallbackAIProvider({
      env,
      sleepFn: async () => {},
      onUsage: (rec) => {
        usageLogs.push(rec);
      },
      fetchImpl: async (input) => {
        if (String(input).includes('generativelanguage.googleapis.com')) {
          return jsonResponse({ error: 'server failure' }, 503);
        }
        return jsonResponse(
          openAIChatBody(JSON.stringify(validDebateTurnPayload)),
        );
      },
    });

    await provider.generateDebateTurn(sampleDebateTurnInput);

    // 2 failed Gemini models (primary + intra-Gemini fallback) + 1 Groq retry = 3
    expect(usageLogs.length).toBe(3);
    const serialized = JSON.stringify(usageLogs);
    expect(serialized).not.toContain('SECRET_USER_TRANSCRIPT_PHRASE_XYZ');
    expect(serialized).not.toContain('SUPER_SECRET_GEMINI_TOKEN_123');
    expect(serialized).not.toContain('SUPER_SECRET_GROQ_TOKEN_456');
    expect(serialized).not.toContain('Socratic debate coach');
  });

  it('tries GEMINI_FALLBACK_MODELS on HTTP 503 before failing over to Groq', async () => {
    const calledUrls: string[] = [];

    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes('generativelanguage.googleapis.com')) {
        return jsonResponse({ error: { code: 503, status: 'UNAVAILABLE' } }, 503);
      }
      return jsonResponse(
        openAIChatBody(JSON.stringify(validDebateTurnPayload), 'openai/gpt-oss-120b'),
      );
    };

    const provider = new FallbackAIProvider({
      env: {
        GEMINI_API_KEY: 'AQ.GemKey',
        GEMINI_MODEL_DEBATE: 'gemini-3.8-flash',
        GEMINI_FALLBACK_MODELS: 'gemini-3.5-flash-lite,gemini-helium',
        GROQ_API_KEY: 'gsk_test_groq',
        AI_PROVIDER_ORDER: 'gemini,groq',
        AI_REQUEST_TIMEOUT_MS: '25000',
      },
      fetchImpl: mockFetch,
      sleepFn: async () => {},
    });

    const res = await provider.generateDebateTurn(sampleDebateTurnInput);
    expect(res.provider).toBe('groq');
    expect(calledUrls.map((u) => u.split('?')[0])).toEqual([
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-helium:generateContent',
      'https://api.groq.com/openai/v1/chat/completions',
    ]);
  });

  it('detects exact/near-exact user echoes while allowing normal counterarguments that briefly quote the user', () => {
    const userText =
      'Iterative prompting, composition choices, and post-editing involve genuine creative direction similar to photography.';

    // Exact echo
    expect(isEchoOfUserTurn(userText, userText)).toBe(true);
    // Near-exact echo (punctuation/case tweaks)
    expect(
      isEchoOfUserTurn(
        `"${userText.toLowerCase()}"`,
        userText,
      ),
    ).toBe(true);
    // Normal counterargument briefly quoting a phrase
    expect(
      isEchoOfUserTurn(
        'You claim iterative prompting involves "genuine creative direction similar to photography", yet a photographer captures a deterministic optical scene whereas diffusion weights synthesize unseen pixel distributions. What threshold of human control should separate curation from authorship?',
        userText,
      ),
    ).toBe(false);
  });

  it('retries once with anti-echo corrective instruction on Groq gpt-oss-120b, sends reasoning_effort=low and max_tokens>=2048, and handles finish_reason=length', async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    let callNum = 0;

    const mockFetch: FetchLike = async (_input, init) => {
      callNum += 1;
      capturedBodies.push(
        JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
      );

      if (callNum === 1) {
        // Simulate finish_reason="length" truncation
        return jsonResponse({
          model: 'openai/gpt-oss-120b',
          choices: [{ message: { content: '{"opponent_reply":"trunc' }, finish_reason: 'length' }],
          usage: { prompt_tokens: 100, completion_tokens: 2048 },
        });
      }
      if (callNum === 2) {
        // Simulate echoing the user's exact argument
        return jsonResponse({
          model: 'openai/gpt-oss-120b',
          choices: [
            {
              message: {
                content: JSON.stringify({
                  ...validDebateTurnPayload,
                  opponent_reply: sampleDebateTurnInput.incoming_user_message,
                }),
              },
              finish_reason: 'stop',
            },
          ],
          usage: { prompt_tokens: 120, completion_tokens: 50 },
        });
      }
      // Attempt 3: genuine counterargument after corrective anti-echo retry
      return jsonResponse({
        model: 'openai/gpt-oss-120b',
        choices: [
          {
            message: { content: JSON.stringify(validDebateTurnPayload) },
            finish_reason: 'stop',
          },
        ],
        usage: { prompt_tokens: 150, completion_tokens: 60 },
      });
    };

    const provider = new FallbackAIProvider({
      env: {
        GROQ_API_KEY: 'gsk_test_key',
        AI_PROVIDER_ORDER: 'groq',
      },
      fetchImpl: mockFetch,
    });

    const res = await provider.generateDebateTurn(sampleDebateTurnInput);
    expect(callNum).toBe(3);
    expect(res.provider).toBe('groq');
    expect(res.echoRetried).toBe(true);
    expect(res.finishReason).toBe('stop');
    expect(res.data.opponent_reply).toBe(validDebateTurnPayload.opponent_reply);

    // Verify Groq gpt-oss-120b request hygiene
    expect(Number(capturedBodies[0]!['max_tokens'])).toBeGreaterThanOrEqual(2048);
    expect(capturedBodies[0]!['reasoning_effort']).toBe('low');

    // Verify attempt 3 included the explicit anti-echo corrective instruction
    const thirdMessages = capturedBodies[2]!['messages'] as Array<{ content: string }>;
    expect(thirdMessages[thirdMessages.length - 1]!.content).toContain(
      "echoed the user's argument instead of countering it",
    );

    // Double echo fails with ECHO_USER_TURN so debateEngine returns 503 AI_INVALID_RESPONSE
    const alwaysEchoProvider = new FallbackAIProvider({
      env: {
        GROQ_API_KEY: 'gsk_test_key',
        AI_PROVIDER_ORDER: 'groq',
      },
      fetchImpl: async () =>
        jsonResponse({
          model: 'openai/gpt-oss-120b',
          choices: [
            {
              message: {
                content: JSON.stringify({
                  ...validDebateTurnPayload,
                  opponent_reply: sampleDebateTurnInput.incoming_user_message,
                }),
              },
              finish_reason: 'stop',
            },
          ],
        }),
    });

    await expect(
      alwaysEchoProvider.generateDebateTurn(sampleDebateTurnInput),
    ).rejects.toThrow(AllProvidersFailedError);
  });

  it('retries once when debate_turn omits a closing question and gracefully accepts if attempt 2 still lacks ?', async () => {
    let calls = 0;
    const providerFixedOnRetry = new FallbackAIProvider({
      env: { GROQ_API_KEY: 'gsk_test_q', AI_PROVIDER_ORDER: 'groq' },
      fetchImpl: async () => {
        calls += 1;
        const reply =
          calls === 1
            ? 'Your claim overlooks algorithmic curation as a distinct design risk.'
            : 'Your claim overlooks algorithmic curation as a distinct design risk. How would you draw the legal line between hosting and amplification?';
        return jsonResponse(
          openAIChatBody(
            JSON.stringify({ ...validDebateTurnPayload, opponent_reply: reply }),
            'openai/gpt-oss-120b',
          ),
        );
      },
    });

    const res1 = await providerFixedOnRetry.generateDebateTurn(sampleDebateTurnInput);
    expect(calls).toBe(2);
    expect(res1.data.opponent_reply).toContain('?');

    // If attempt 2 still omits '?', accept gracefully (no 503 crash)
    let calls2 = 0;
    const providerStillNoQ = new FallbackAIProvider({
      env: { GROQ_API_KEY: 'gsk_test_q2', AI_PROVIDER_ORDER: 'groq' },
      fetchImpl: async () => {
        calls2 += 1;
        return jsonResponse(
          openAIChatBody(
            JSON.stringify({
              ...validDebateTurnPayload,
              opponent_reply: 'Statement without a question mark.',
            }),
            'openai/gpt-oss-120b',
          ),
        );
      },
    });

    const res2 = await providerStillNoQ.generateDebateTurn(sampleDebateTurnInput);
    expect(calls2).toBe(2);
    expect(res2.data.opponent_reply).toBe('Statement without a question mark.');
  });

  it('uses hedged attemptTimeoutMs when another provider is queued and full timeoutMs on the final provider', async () => {
    const errorMessages: string[] = [];

    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error(`Aborted ${url}`);
          err.name = 'AbortError';
          reject(err);
        });
      });
    };

    const provider = new FallbackAIProvider({
      env: {
        GROQ_API_KEY: 'gsk_slow',
        GEMINI_API_KEY: 'AQ.Slow',
        GEMINI_FALLBACK_MODELS: '',
        AI_PROVIDER_ORDER: 'groq,gemini',
      },
      fetchImpl: mockFetch,
      sleepFn: async () => {},
      attemptTimeoutMs: 20,
      timeoutMs: 80,
      onUsage: (rec) => {
        errorMessages.push(`${rec.provider}:${rec.error_code}:${rec.latency_ms}`);
      },
    });

    const started = Date.now();
    await expect(
      provider.generateDebateTurn(sampleDebateTurnInput),
    ).rejects.toThrow(AllProvidersFailedError);
    const totalMs = Date.now() - started;

    // Groq timed out at ~20ms (hedged) and Gemini timed out at ~80ms (final) -> total ~100ms, well under 2x80ms
    expect(errorMessages.length).toBe(2);
    expect(errorMessages[0]).toMatch(/^groq:TIMEOUT:/);
    expect(errorMessages[1]).toMatch(/^gemini:TIMEOUT:/);
    expect(totalMs).toBeGreaterThanOrEqual(70);
  });

  it('supports OPENROUTER_FALLBACK_MODELS on HTTP 429 and recovers via 1 bounded stage-level cooldown retry', async () => {
    const calledModels: string[] = [];
    const sleepCalls: number[] = [];
    let attempt = 0;

    const mockFetch: FetchLike = async (_input, init) => {
      attempt += 1;
      const body = JSON.parse(String(init?.body ?? '{}')) as { model: string };
      calledModels.push(body.model);

      // Pass 1: primary and fallback both hit 429; Pass 2 (after stage cooldown): primary succeeds
      if (attempt <= 2) {
        return jsonResponse({ error: 'rate limited' }, 429);
      }
      return jsonResponse(
        openAIChatBody(JSON.stringify(validDebateTurnPayload), body.model),
      );
    };

    const provider = new FallbackAIProvider({
      env: {
        OPENROUTER_API_KEY: 'or_test_key',
        OPENROUTER_MODEL_PRIMARY: 'google/gemma-4-31b-it:free',
        OPENROUTER_FALLBACK_MODELS: 'openrouter/free',
        AI_PROVIDER_ORDER: 'openrouter',
      },
      fetchImpl: mockFetch,
      stageCooldownMs: 1500,
      sleepFn: async (ms) => {
        sleepCalls.push(ms);
      },
    });

    const res = await provider.generateDebateTurn(sampleDebateTurnInput);
    expect(res.provider).toBe('openrouter');
    expect(calledModels).toEqual([
      'google/gemma-4-31b-it:free',
      'openrouter/free',
      'google/gemma-4-31b-it:free',
    ]);
    expect(sleepCalls).toEqual([1500]);
  });

  it('enforces maxExternalRequests budget cap to stay strictly under Cloudflare Workers 50-subrequest limit', async () => {
    let fetchCount = 0;
    const provider = new FallbackAIProvider({
      env: {
        GEMINI_API_KEY: 'AQ.CapKey',
        GEMINI_FALLBACK_MODELS: 'gemini-3.5-flash-lite,gemini-helium',
        GROQ_API_KEY: 'gsk_cap_key',
        AI_PROVIDER_ORDER: 'gemini,groq',
      },
      maxExternalRequests: 2,
      stageCooldownMs: 10,
      sleepFn: async () => {},
      fetchImpl: async () => {
        fetchCount += 1;
        return jsonResponse({ error: 'rate limited' }, 429);
      },
    });

    await expect(
      provider.generateDebateTurn(sampleDebateTurnInput),
    ).rejects.toThrow(AllProvidersFailedError);
    expect(fetchCount).toBe(2);
  });
});
