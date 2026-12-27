import { describe, expect, it } from 'vitest';
import {
  buildGeminiNativeUrl,
  callGeminiNative,
} from '../geminiNativeClient.js';
import { CompatClientError, type FetchLike } from '../openaiCompatClient.js';
import { debateTurnWireSchema } from '../wireSchemas.js';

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

const sampleMessages = [
  { role: 'system' as const, content: 'You are a debate opponent.' },
  { role: 'user' as const, content: 'Argue against my claim.' },
];

describe('geminiNativeClient', () => {
  it('always sends x-goog-api-key header and NEVER sends Authorization: Bearer', async () => {
    let capturedHeaders: Record<string, string> = {};
    let capturedUrl = '';
    let capturedBody: Record<string, unknown> = {};

    const mockFetch: FetchLike = async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = (init?.headers as Record<string, string>) ?? {};
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<
        string,
        unknown
      >;
      return jsonResponse({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    opponent_reply: 'Counterpoint.',
                    readiness_flag: 'partial',
                    missed_point: null,
                    cited_turn_codes: ['T1'],
                    probe_focus: null,
                  }),
                },
              ],
            },
          },
        ],
        usageMetadata: {
          promptTokenCount: 111,
          candidatesTokenCount: 42,
        },
        modelVersion: 'gemini-3.8-flash',
      });
    };

    const res = await callGeminiNative(
      {
        apiKey: 'AQ.Ab8RN6TestModernKey123',
        model: 'gemini-3.8-flash',
        endpointMode: 'ai_studio',
        wireSchema: debateTurnWireSchema,
        messages: sampleMessages,
      },
      mockFetch,
    );

    expect(capturedUrl).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
    );
    expect(capturedHeaders['x-goog-api-key']).toBe('AQ.Ab8RN6TestModernKey123');
    expect(capturedHeaders['Authorization']).toBeUndefined();
    expect(capturedHeaders['authorization']).toBeUndefined();

    expect(capturedBody['systemInstruction']).toEqual({
      parts: [{ text: 'You are a debate opponent.' }],
    });
    expect(capturedBody['contents']).toEqual([
      { role: 'user', parts: [{ text: 'Argue against my claim.' }] },
    ]);

    expect(res.inputTokens).toBe(111);
    expect(res.outputTokens).toBe(42);
    expect(res.model).toBe('gemini-3.8-flash');
  });

  it('builds ai_studio vs express_mode URLs cleanly', async () => {
    expect(buildGeminiNativeUrl('gemini-3.8-flash', 'ai_studio')).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
    );
    expect(buildGeminiNativeUrl('gemini-4-hydrogen', 'express_mode')).toBe(
      'https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-4-hydrogen:generateContent',
    );

    let capturedUrl = '';
    const mockFetch: FetchLike = async (input) => {
      capturedUrl = String(input);
      return jsonResponse({
        candidates: [{ content: { parts: [{ text: '{}' }] } }],
      });
    };

    await callGeminiNative(
      {
        apiKey: 'AQ.ExpressModeKey',
        model: 'gemini-3.5-flash-lite',
        endpointMode: 'express_mode',
        wireSchema: debateTurnWireSchema,
        messages: sampleMessages,
      },
      mockFetch,
    );

    expect(capturedUrl).toBe(
      'https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-3.5-flash-lite:generateContent',
    );
  });

  it('sends responseJsonSchema (never responseSchema) and falls back to responseMimeType-only on HTTP 400', async () => {
    const sentGenConfigs: Array<Record<string, unknown>> = [];

    const mockFetch: FetchLike = async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        generationConfig: Record<string, unknown>;
      };
      sentGenConfigs.push(body.generationConfig);

      if (sentGenConfigs.length === 1) {
        return jsonResponse(
          {
            error: {
              code: 400,
              status: 'INVALID_ARGUMENT',
              message: 'Schema compilation failed',
            },
          },
          400,
        );
      }

      return jsonResponse({
        candidates: [
          {
            content: {
              parts: [{ text: '{"ok":true}' }],
            },
          },
        ],
      });
    };

    const res = await callGeminiNative(
      {
        apiKey: 'AQ.SchemaFallbackKey',
        model: 'gemini-3.8-flash',
        wireSchema: debateTurnWireSchema,
        messages: sampleMessages,
      },
      mockFetch,
    );

    expect(sentGenConfigs.length).toBe(2);

    // Attempt 1: responseMimeType + responseJsonSchema, NEVER responseSchema
    expect(sentGenConfigs[0]!['responseMimeType']).toBe('application/json');
    expect(sentGenConfigs[0]!['responseJsonSchema']).toEqual(
      debateTurnWireSchema,
    );
    expect(sentGenConfigs[0]!['responseSchema']).toBeUndefined();
    expect(Number(sentGenConfigs[0]!['maxOutputTokens'])).toBeGreaterThanOrEqual(
      4096,
    );

    // Attempt 2 (after HTTP 400): responseMimeType only, no responseJsonSchema/responseSchema
    expect(sentGenConfigs[1]!['responseMimeType']).toBe('application/json');
    expect(sentGenConfigs[1]!['responseJsonSchema']).toBeUndefined();
    expect(sentGenConfigs[1]!['responseSchema']).toBeUndefined();

    expect(res.content).toBe('{"ok":true}');
  });

  it('ignores thought: true parts when extracting visible JSON text', async () => {
    const mockFetch: FetchLike = async () =>
      jsonResponse({
        candidates: [
          {
            content: {
              parts: [
                {
                  thought: true,
                  text: 'Internal chain-of-thought reasoning {"not":"visible"}',
                },
                {
                  text: '{"opponent_reply":"Visible JSON only"}',
                },
              ],
            },
          },
        ],
        usageMetadata: {
          promptTokenCount: 200,
          candidatesTokenCount: 150,
        },
      });

    const res = await callGeminiNative(
      {
        apiKey: 'AQ.ThoughtFilterKey',
        model: 'gemini-3.8-flash',
        wireSchema: debateTurnWireSchema,
        messages: sampleMessages,
      },
      mockFetch,
    );

    expect(res.content).toBe('{"opponent_reply":"Visible JSON only"}');
    expect(res.content).not.toContain('Internal chain-of-thought');
  });

  it('surfaces safe error.details[].reason on HTTP 401 without leaking the API key', async () => {
    const secretKey = 'AQ.SUPER_SECRET_KEY_NEVER_LEAK_987654';
    const mockFetch: FetchLike = async () =>
      jsonResponse(
        {
          error: {
            code: 401,
            status: 'UNAUTHENTICATED',
            message: `Invalid key ${secretKey}`,
            details: [
              {
                '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
                reason: 'API_KEY_INVALID',
                domain: 'googleapis.com',
              },
            ],
          },
        },
        401,
      );

    let caught: unknown;
    try {
      await callGeminiNative(
        {
          apiKey: secretKey,
          model: 'gemini-3.8-flash',
          wireSchema: debateTurnWireSchema,
          messages: sampleMessages,
        },
        mockFetch,
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(CompatClientError);
    const err = caught as CompatClientError;
    expect(err.kind).toBe('AUTH');
    expect(err.statusCode).toBe(401);
    expect(err.message).toContain('code=401');
    expect(err.message).toContain('status=UNAUTHENTICATED');
    expect(err.message).toContain('reasons=API_KEY_INVALID');
    expect(err.message).not.toContain(secretKey);
  });

  it('omits deprecated temperature/top_p/top_k on Gemini 3.5/3.6/3.8/4/Helium and sends uppercase thinkingConfig.thinkingLevel without thinkingBudget', async () => {
    const capturedConfigs: Array<Record<string, unknown>> = [];

    const mockFetch: FetchLike = async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        generationConfig: Record<string, unknown>;
      };
      capturedConfigs.push(body.generationConfig);
      return jsonResponse({
        candidates: [{ content: { parts: [{ text: '{}' }] } }],
      });
    };

    const models: Array<{
      model: string;
      thinkingLevel: 'MINIMAL' | 'LOW';
      expectedLevel: 'MINIMAL' | 'LOW';
    }> = [
      { model: 'gemini-3.5-flash-lite', thinkingLevel: 'MINIMAL', expectedLevel: 'MINIMAL' },
      { model: 'gemini-3.6-flash', thinkingLevel: 'LOW', expectedLevel: 'LOW' },
      { model: 'gemini-3.8-flash', thinkingLevel: 'LOW', expectedLevel: 'LOW' },
      { model: 'gemini-4-hydrogen', thinkingLevel: 'MINIMAL', expectedLevel: 'LOW' },
      { model: 'gemini-helium', thinkingLevel: 'LOW', expectedLevel: 'LOW' },
    ];

    for (const item of models) {
      await callGeminiNative(
        {
          apiKey: 'AQ.TestKey',
          model: item.model,
          wireSchema: debateTurnWireSchema,
          messages: sampleMessages,
          temperature: 0.7,
          thinkingLevel: item.thinkingLevel,
        },
        mockFetch,
      );
    }

    expect(capturedConfigs.length).toBe(models.length);
    for (let i = 0; i < models.length; i += 1) {
      const cfg = capturedConfigs[i]!;
      expect(cfg['temperature']).toBeUndefined();
      expect(cfg['topP']).toBeUndefined();
      expect(cfg['top_p']).toBeUndefined();
      expect(cfg['topK']).toBeUndefined();
      expect(cfg['top_k']).toBeUndefined();
      expect(cfg['thinkingConfig']).toEqual({
        thinkingLevel: models[i]!.expectedLevel,
      });
      expect(
        (cfg['thinkingConfig'] as Record<string, unknown>)['thinkingBudget'],
      ).toBeUndefined();
    }
  });

  it('falls back across intra-Gemini fallbackModels on HTTP 503 and timeout', async () => {
    const calledUrls: string[] = [];

    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes('gemini-3.8-flash')) {
        return jsonResponse(
          { error: { code: 503, status: 'UNAVAILABLE' } },
          503,
        );
      }
      if (url.includes('gemini-3.5-flash-lite')) {
        const abortErr = new Error('The operation was aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      return jsonResponse({
        candidates: [{ content: { parts: [{ text: '{"ok":"helium"}' }] } }],
        modelVersion: 'gemini-helium',
      });
    };

    const res = await callGeminiNative(
      {
        apiKey: 'AQ.FallbackKey',
        model: 'gemini-3.8-flash',
        fallbackModels: ['gemini-3.5-flash-lite', 'gemini-helium'],
        wireSchema: debateTurnWireSchema,
        messages: sampleMessages,
        thinkingLevel: 'LOW',
        timeoutMs: 50,
      },
      mockFetch,
    );

    expect(calledUrls).toEqual([
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-helium:generateContent',
    ]);
    expect(res.model).toBe('gemini-helium');
    expect(res.content).toBe('{"ok":"helium"}');
  });

  it('falls back across intra-Gemini fallbackModels on HTTP 429', async () => {
    const calledUrls: string[] = [];

    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes('gemini-3.8-flash')) {
        return jsonResponse(
          { error: { code: 429, status: 'RESOURCE_EXHAUSTED' } },
          429,
        );
      }
      return jsonResponse({
        candidates: [{ content: { parts: [{ text: '{"ok":"flash-lite"}' }] } }],
        modelVersion: 'gemini-3.5-flash-lite',
      });
    };

    const res = await callGeminiNative(
      {
        apiKey: 'AQ.RateLimitFallbackKey',
        model: 'gemini-3.8-flash',
        fallbackModels: ['gemini-3.5-flash-lite', 'gemini-helium'],
        wireSchema: debateTurnWireSchema,
        messages: sampleMessages,
      },
      mockFetch,
    );

    expect(calledUrls).toEqual([
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
    ]);
    expect(res.model).toBe('gemini-3.5-flash-lite');
  });
});
