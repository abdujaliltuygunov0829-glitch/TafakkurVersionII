// =============================================================================
// Project TAFAKKUR — Workerd `globalThis.fetch` Binding Regression Tests
// Verifies repository and AI clients never invoke `fetch` with `this` bound
// to a class instance (which throws `TypeError: Illegal invocation` in workerd).
// =============================================================================

import { afterEach, describe, expect, it } from 'vitest';
import { FallbackAIProvider } from '../../ai/fallbackProvider.js';
import { callGeminiNative } from '../../ai/geminiNativeClient.js';
import { callOpenAICompat } from '../../ai/openaiCompatClient.js';
import { SupabaseRestRepository } from '../supabaseRest.js';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function createStrictThisFetch(
  responseFactory: () => Response,
): {
  fn: typeof globalThis.fetch;
  getCallCount: () => number;
} {
  let calls = 0;
  const fn = function (this: unknown, _input: unknown, _init?: unknown) {
    if (this !== undefined && this !== globalThis) {
      throw new TypeError(
        `Illegal invocation: fetch called with unexpected this (${Object.prototype.toString.call(this)})`,
      );
    }
    calls += 1;
    return Promise.resolve(responseFactory());
  } as unknown as typeof globalThis.fetch;

  return { fn, getCallCount: () => calls };
}

describe('Workerd globalThis.fetch this-binding safety', () => {
  it('SupabaseRestRepository does not bind `this` to the instance when using globalThis.fetch (restRequest and deleteAuthUser)', async () => {
    const strictFetch = createStrictThisFetch(
      () => new Response(JSON.stringify([]), { status: 200 }),
    );
    globalThis.fetch = strictFetch.fn;

    const repo = new SupabaseRestRepository({
      supabaseUrl: 'https://test-project.supabase.co',
      serviceRoleKey: 'test-service-role-key',
    });

    const topics = await repo.listActiveTopics();
    expect(topics).toEqual([]);

    await repo.deleteAuthUser('11111111-1111-4111-8111-111111111111');
    await repo.getEvaluationJob(
      '22222222-2222-4222-8222-222222222222',
      '11111111-1111-4111-8111-111111111111',
    );
    await repo.claimEvaluationJobStep({
      debateId: '22222222-2222-4222-8222-222222222222',
      userId: '11111111-1111-4111-8111-111111111111',
      leaseToken: '33333333-3333-4333-8333-333333333333',
      leaseSeconds: 45,
    });
    await repo.saveEvaluationJobStage({
      jobId: '44444444-4444-4444-8444-444444444444',
      leaseToken: '33333333-3333-4333-8333-333333333333',
      stage: 'claim_extraction',
      output: { claims: [] },
      nextStage: 'eval_logic',
      completedStages: ['claim_extraction'],
    });
    await repo.failEvaluationJobStage({
      jobId: '44444444-4444-4444-8444-444444444444',
      leaseToken: '33333333-3333-4333-8333-333333333333',
      stage: 'eval_logic',
      errorCode: 'RATE_LIMITED',
      errorMessage: '429',
      permanent: false,
    });
    await repo.completeEvaluationJob({
      jobId: '44444444-4444-4444-8444-444444444444',
      leaseToken: '33333333-3333-4333-8333-333333333333',
      evaluationId: '55555555-5555-4555-8555-555555555555',
    });
    expect(strictFetch.getCallCount()).toBe(7);
  });

  it('SupabaseRestRepository does not bind `this` to the instance when custom fetchImpl is provided', async () => {
    const strictFetch = createStrictThisFetch(
      () => new Response(JSON.stringify([]), { status: 200 }),
    );

    const repo = new SupabaseRestRepository({
      supabaseUrl: 'https://test-project.supabase.co',
      serviceRoleKey: 'test-service-role-key',
      fetchImpl: strictFetch.fn,
    });

    const topics = await repo.listActiveTopics();
    expect(topics).toEqual([]);
    expect(strictFetch.getCallCount()).toBe(1);
  });

  it('FallbackAIProvider does not bind `this` to the instance when using globalThis.fetch or custom fetchImpl', async () => {
    const validTurnPayload = JSON.stringify({
      opponent_reply: 'How do you separate human curation from stochastic output in this case?',
      readiness_flag: 'developed',
      missed_point: null,
      cited_turn_codes: ['T1'],
      probe_focus: 'premise',
    });

    const makeOpenAIResponse = () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: validTurnPayload } }],
          usage: { prompt_tokens: 10, completion_tokens: 10 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );

    const turnInput = {
      round: 'ROUND_1' as const,
      assigned_round1_position: 'POSITION_A' as const,
      user_current_position: 'POSITION_A' as const,
      topic: {
        title: 'Test topic',
        neutral_context: 'Neutral context.',
        position_a_label: 'Position A',
        position_b_label: 'Position B',
      },
      history: [],
      incoming_user_message: 'My concrete argument with clear reasoning.',
      incoming_turn_code: 'T1',
      context: { userId: 'user-1', debateId: 'debate-1' },
    };

    // Default globalThis.fetch path
    const globalStrict = createStrictThisFetch(makeOpenAIResponse);
    globalThis.fetch = globalStrict.fn;

    const providerDefault = new FallbackAIProvider({
      env: {
        GROQ_API_KEY: 'test-groq-key',
        AI_PROVIDER_ORDER: 'groq',
      },
      sleepFn: async () => {},
    });
    const resDefault = await providerDefault.generateDebateTurn(turnInput);
    expect(resDefault.data.opponent_reply).toBe(
      'How do you separate human curation from stochastic output in this case?',
    );
    expect(globalStrict.getCallCount()).toBeGreaterThanOrEqual(1);

    // Custom fetchImpl path
    const customStrict = createStrictThisFetch(makeOpenAIResponse);
    const providerCustom = new FallbackAIProvider({
      env: {
        GROQ_API_KEY: 'test-groq-key',
        AI_PROVIDER_ORDER: 'groq',
      },
      fetchImpl: customStrict.fn,
      sleepFn: async () => {},
    });
    const resCustom = await providerCustom.generateDebateTurn(turnInput);
    expect(resCustom.data.opponent_reply).toBe(
      'How do you separate human curation from stochastic output in this case?',
    );
    expect(customStrict.getCallCount()).toBeGreaterThanOrEqual(1);
  });

  it('callGeminiNative and callOpenAICompat invoke default globalThis.fetch with valid `this`', async () => {
    const geminiStrict = createStrictThisFetch(
      () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: { parts: [{ text: '{"ok":true}' }] },
                finishReason: 'STOP',
              },
            ],
            usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 5 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    );
    globalThis.fetch = geminiStrict.fn;

    const geminiRes = await callGeminiNative({
      apiKey: 'test-gemini-key',
      model: 'gemini-2.5-flash',
      wireSchema: { type: 'object', properties: { ok: { type: 'boolean' } } },
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(geminiRes.content).toBe('{"ok":true}');
    expect(geminiStrict.getCallCount()).toBe(1);

    const compatStrict = createStrictThisFetch(
      () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"ok":true}' } }],
            usage: { prompt_tokens: 5, completion_tokens: 5 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    );
    globalThis.fetch = compatStrict.fn;

    const compatRes = await callOpenAICompat({
      provider: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: 'test-groq-key',
      model: 'openai/gpt-oss-120b',
      schemaName: 'test_schema',
      wireSchema: { type: 'object', properties: { ok: { type: 'boolean' } } },
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(compatRes.content).toBe('{"ok":true}');
    expect(compatStrict.getCallCount()).toBe(1);
  });
});
