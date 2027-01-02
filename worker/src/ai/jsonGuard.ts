// =============================================================================
// Project TAFAKKUR — Safe JSON Extraction, Zod Validation & Citation Grounding
// Pure TypeScript (zero `node:*` imports).
// =============================================================================

import type { ZodType } from 'zod';
import type {
  ClaimExtractionOutput,
  CrossSideOutput,
  EvalEvidenceOutput,
  EvalLogicOutput,
  EvalPerspectiveOutput,
  EvalPushbackOutput,
  ReflectionWriterOutput,
} from '../../../shared/schemas/ai.js';
import type { IndexedTurn } from '../engine/prePass.js';

export type JsonParseResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly errorCode: 'MALFORMED_JSON' | 'SCHEMA_MISMATCH'; readonly errorSummary: string };

export interface CitationValidationResult {
  readonly ok: boolean;
  readonly invalidTurnCodes: readonly string[];
  readonly invalidTurnIds: readonly string[];
  readonly summary: string | null;
}

/**
 * Strips accidental leading/trailing markdown code fences (e.g. ```json ... ```)
 * if present, then parses strictly into a plain JSON object.
 */
export function extractJsonObject(rawText: string): Record<string, unknown> {
  let cleaned = rawText.trim();
  if (!cleaned) {
    throw new Error('Empty model response');
  }

  // Strip a single wrapping markdown code fence if present
  const fenceMatch = /^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/i.exec(cleaned);
  if (fenceMatch && fenceMatch[1] !== undefined) {
    cleaned = fenceMatch[1].trim();
  }

  if (!cleaned.startsWith('{') || !cleaned.endsWith('}')) {
    throw new Error('Response is not a complete JSON object');
  }

  const parsed: unknown = JSON.parse(cleaned);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Parsed JSON root must be a plain object');
  }

  return parsed as Record<string, unknown>;
}

/**
 * Parses raw LLM text into JSON and validates against the target Zod schema.
 */
export function parseAndValidateStageOutput<T>(
  rawText: string,
  schema: ZodType<T>,
): JsonParseResult<T> {
  let parsedObj: Record<string, unknown>;
  try {
    parsedObj = extractJsonObject(rawText);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid JSON';
    return {
      ok: false,
      errorCode: 'MALFORMED_JSON',
      errorSummary: msg,
    };
  }

  const validated = schema.safeParse(parsedObj);
  if (!validated.success) {
    const issues = validated.error.issues
      .slice(0, 6)
      .map((i) => `${i.path.join('.') || '<root>'}: ${i.message}`)
      .join('; ');
    return {
      ok: false,
      errorCode: 'SCHEMA_MISMATCH',
      errorSummary: issues || 'Schema validation failed',
    };
  }

  return { ok: true, data: validated.data };
}

/**
 * Recursively verifies that every `turn_code`, `cited_turn_codes[]`, and
 * `turn_id` cited in an AI stage output exists in the Step 0 indexed transcript.
 */
export function validateCitationCodes(
  payload: unknown,
  validTurnCodes: readonly string[],
  validTurnIds?: readonly string[],
): CitationValidationResult {
  const validCodeSet = new Set(validTurnCodes);
  const validIdSet = validTurnIds ? new Set(validTurnIds) : null;

  const invalidCodes = new Set<string>();
  const invalidIds = new Set<string>();

  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (typeof node !== 'object' || node === null) return;

    const record = node as Record<string, unknown>;
    for (const [key, value] of Object.entries(record)) {
      if (key === 'turn_code' && typeof value === 'string') {
        if (!validCodeSet.has(value)) invalidCodes.add(value);
      } else if (key === 'cited_turn_codes' && Array.isArray(value)) {
        for (const entry of value) {
          if (typeof entry === 'string' && !validCodeSet.has(entry)) {
            invalidCodes.add(entry);
          }
        }
      } else if (key === 'turn_id' && typeof value === 'string' && validIdSet) {
        if (!validIdSet.has(value)) invalidIds.add(value);
      } else {
        walk(value);
      }
    }
  };

  walk(payload);

  const invalidTurnCodes = [...invalidCodes];
  const invalidTurnIds = [...invalidIds];
  if (invalidTurnCodes.length === 0 && invalidTurnIds.length === 0) {
    return {
      ok: true,
      invalidTurnCodes: [],
      invalidTurnIds: [],
      summary: null,
    };
  }

  const parts: string[] = [];
  if (invalidTurnCodes.length > 0) {
    parts.push(`Hallucinated turn_code(s): ${invalidTurnCodes.join(', ')}`);
  }
  if (invalidTurnIds.length > 0) {
    parts.push(`Hallucinated turn_id(s): ${invalidTurnIds.join(', ')}`);
  }

  return {
    ok: false,
    invalidTurnCodes,
    invalidTurnIds,
    summary: parts.join('; '),
  };
}

const APOSTROPHE_VARIANTS_RE = /['\u2018\u2019\u02BB\u02BC`\u02B9\u02CA\u00B4]/g;

function normalizeForEchoCheck(text: string): string {
  return text
    .toLowerCase()
    .replace(APOSTROPHE_VARIANTS_RE, "'")
    .replace(/[^\p{L}\p{N}'\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Detects whether an AI opponent reply is a verbatim or near-verbatim echo of
 * the user's last turn (>= 0.90 normalized containment/token overlap with
 * virtually no new wording). Normal counterarguments that briefly quote a
 * phrase while adding substantive rebuttal return `false`.
 */
export function isEchoOfUserTurn(reply: string, lastUserText: string): boolean {
  const normReply = normalizeForEchoCheck(reply);
  const normUser = normalizeForEchoCheck(lastUserText);
  if (!normReply || !normUser) return false;

  if (normReply === normUser) return true;

  // High-containment check (e.g., verbatim copy with minor wrapper/punctuation)
  if (
    normReply.includes(normUser) &&
    normUser.length / normReply.length >= 0.9
  ) {
    return true;
  }
  if (
    normUser.includes(normReply) &&
    normReply.length / normUser.length >= 0.9
  ) {
    return true;
  }

  // Multiset token precision + recall check (both >= 0.90 means virtually no new wording)
  const replyTokens = normReply.split(' ');
  const userTokens = normUser.split(' ');
  const userCounts = new Map<string, number>();
  for (const tok of userTokens) {
    userCounts.set(tok, (userCounts.get(tok) ?? 0) + 1);
  }

  let shared = 0;
  for (const tok of replyTokens) {
    const remaining = userCounts.get(tok) ?? 0;
    if (remaining > 0) {
      shared += 1;
      userCounts.set(tok, remaining - 1);
    }
  }

  const precision = shared / replyTokens.length;
  const recall = shared / userTokens.length;
  return precision >= 0.9 && recall >= 0.9;
}

/**
 * Deterministic helper: keeps only turn codes belonging to `speaker === 'user'`.
 */
export function filterUserTurnCodes(
  codes: readonly string[],
  transcript: readonly Pick<IndexedTurn, 'turn_code' | 'speaker'>[],
): string[] {
  const userCodes = new Set(
    transcript.filter((t) => t.speaker === 'user').map((t) => t.turn_code),
  );
  const seen = new Set<string>();
  const out: string[] = [];
  for (const code of codes) {
    if (userCodes.has(code) && !seen.has(code)) {
      seen.add(code);
      out.push(code);
    }
  }
  return out;
}

function buildUserTurnLookup(
  transcript: readonly Pick<IndexedTurn, 'id' | 'turn_code' | 'speaker'>[],
): { readonly userCodes: Set<string>; readonly userIds: Set<string> } {
  const userCodes = new Set<string>();
  const userIds = new Set<string>();
  for (const t of transcript) {
    if (t.speaker === 'user') {
      userCodes.add(t.turn_code);
      userIds.add(t.id);
    }
  }
  return { userCodes, userIds };
}

export function sanitizeClaimExtractionUserCitations(
  output: ClaimExtractionOutput,
  transcript: readonly Pick<IndexedTurn, 'id' | 'turn_code' | 'speaker'>[],
): ClaimExtractionOutput {
  const { userCodes, userIds } = buildUserTurnLookup(transcript);
  return {
    ...output,
    claims: output.claims.filter(
      (c) => userCodes.has(c.turn_code) && userIds.has(c.turn_id),
    ),
    cited_turn_codes: filterUserTurnCodes(output.cited_turn_codes, transcript),
  };
}

export function sanitizeEvalLogicUserCitations(
  output: EvalLogicOutput,
  transcript: readonly Pick<
    IndexedTurn,
    'id' | 'turn_code' | 'speaker' | 'content'
  >[],
): EvalLogicOutput {
  const { userCodes, userIds } = buildUserTurnLookup(transcript);
  const contentByCode = new Map<string, string>();
  const contentById = new Map<string, string>();
  for (const t of transcript) {
    if (t.speaker === 'user') {
      contentByCode.set(t.turn_code, t.content);
      contentById.set(t.id, t.content);
    }
  }
  return {
    ...output,
    move_observations: output.move_observations
      .filter((m) => userCodes.has(m.turn_code) && userIds.has(m.turn_id))
      .map((m) => {
        const body =
          contentByCode.get(m.turn_code) ?? contentById.get(m.turn_id) ?? '';
        return {
          ...m,
          quote_excerpt: groundQuoteExcerpt(m.quote_excerpt, body),
        };
      }),
    cited_turn_codes: filterUserTurnCodes(output.cited_turn_codes, transcript),
  };
}

export function sanitizeEvalEvidenceUserCitations(
  output: EvalEvidenceOutput,
  transcript: readonly Pick<IndexedTurn, 'id' | 'turn_code' | 'speaker'>[],
): EvalEvidenceOutput {
  const { userCodes, userIds } = buildUserTurnLookup(transcript);
  return {
    ...output,
    unsupported_claim_citations: output.unsupported_claim_citations.filter(
      (c) => userCodes.has(c.turn_code) && userIds.has(c.turn_id),
    ),
    strong_evidence_citations: output.strong_evidence_citations.filter(
      (c) => userCodes.has(c.turn_code) && userIds.has(c.turn_id),
    ),
    cited_turn_codes: filterUserTurnCodes(output.cited_turn_codes, transcript),
  };
}

/**
 * For `eval_pushback`, if an omission (`miss`) cites an AI_OPPONENT turn code,
 * remap `turn_id` and `turn_code` to `null` (debate-level omission) rather than
 * attaching a user miss to an AI turn.
 */
export function sanitizeEvalPushbackUserCitations(
  output: EvalPushbackOutput,
  transcript: readonly Pick<IndexedTurn, 'id' | 'turn_code' | 'speaker'>[],
): EvalPushbackOutput {
  const { userCodes, userIds } = buildUserTurnLookup(transcript);
  return {
    ...output,
    omissions: output.omissions.map((o) => {
      const hasValidUserCode = o.turn_code !== null && userCodes.has(o.turn_code);
      const hasValidUserId = o.turn_id !== null && userIds.has(o.turn_id);
      if (hasValidUserCode && hasValidUserId) {
        return o;
      }
      return {
        ...o,
        turn_id: null,
        turn_code: null,
      };
    }),
    cited_turn_codes: filterUserTurnCodes(output.cited_turn_codes, transcript),
  };
}

export function sanitizeEvalPerspectiveUserCitations(
  output: EvalPerspectiveOutput,
  transcript: readonly Pick<IndexedTurn, 'id' | 'turn_code' | 'speaker'>[],
): EvalPerspectiveOutput {
  const { userCodes, userIds } = buildUserTurnLookup(transcript);
  return {
    ...output,
    steelman_citations: output.steelman_citations.filter(
      (c) => userCodes.has(c.turn_code) && userIds.has(c.turn_id),
    ),
    cited_turn_codes: filterUserTurnCodes(output.cited_turn_codes, transcript),
  };
}

export function sanitizeCrossSideUserCitations(
  output: CrossSideOutput,
  transcript: readonly Pick<IndexedTurn, 'id' | 'turn_code' | 'speaker'>[],
): CrossSideOutput {
  const { userCodes, userIds } = buildUserTurnLookup(transcript);
  return {
    ...output,
    double_standard_citations: output.double_standard_citations.filter(
      (c) => userCodes.has(c.turn_code) && userIds.has(c.turn_id),
    ),
    cited_turn_codes: filterUserTurnCodes(output.cited_turn_codes, transcript),
  };
}

export function sanitizeReflectionUserCitations(
  output: ReflectionWriterOutput,
  transcript: readonly Pick<IndexedTurn, 'id' | 'turn_code' | 'speaker'>[],
): ReflectionWriterOutput {
  return {
    ...output,
    cited_turn_codes: filterUserTurnCodes(output.cited_turn_codes, transcript),
  };
}

function normalizeForQuoteMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(APOSTROPHE_VARIANTS_RE, "'")
    .replace(/[\u201C\u201D\u00AB\u00BB]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripOuterQuotes(text: string): string {
  return text
    .trim()
    .replace(/^["'\u201C\u2018\u00AB]+/, '')
    .replace(/["'\u201D\u2019\u00BB]+$/, '')
    .replace(/^\.{3}|…/, '')
    .replace(/\.{3}$|…$/, '')
    .trim();
}

/**
 * Extracts the exact verbatim slice from `userTurnBody` corresponding to a
 * normalized match, preserving the user's original apostrophes and casing
 * without mutating their authored text.
 */
function sliceOriginalSubstring(
  userTurnBody: string,
  normExcerpt: string,
): string | null {
  const indexMap: number[] = [];
  let norm = '';
  let prevWasSpace = false;

  for (let i = 0; i < userTurnBody.length; i += 1) {
    const rawCh = userTurnBody[i]!;
    if (/\s/.test(rawCh)) {
      if (norm.length > 0 && !prevWasSpace) {
        norm += ' ';
        indexMap.push(i);
        prevWasSpace = true;
      }
      continue;
    }
    prevWasSpace = false;
    let mapped = rawCh.toLowerCase();
    if (APOSTROPHE_VARIANTS_RE.test(mapped)) {
      mapped = "'";
    }
    APOSTROPHE_VARIANTS_RE.lastIndex = 0;
    if (mapped === '\u201C' || mapped === '\u201D' || mapped === '\u00AB' || mapped === '\u00BB') {
      mapped = '"';
    } else if (mapped === '\u2013' || mapped === '\u2014') {
      mapped = '-';
    }
    for (let j = 0; j < mapped.length; j += 1) {
      norm += mapped[j]!;
      indexMap.push(i);
    }
  }

  const trimmedNorm = norm.trimEnd();
  const matchIdx = trimmedNorm.indexOf(normExcerpt);
  if (matchIdx < 0) return null;

  const startOrig = indexMap[matchIdx];
  const endOrig = indexMap[matchIdx + normExcerpt.length - 1];
  if (startOrig === undefined || endOrig === undefined) return null;

  return userTurnBody.slice(startOrig, endOrig + 1).trim();
}

/**
 * Deterministically verifies that a model-supplied `quote_excerpt` appears as
 * a normalized case-insensitive substring inside the cited user turn's body
 * (normalizing apostrophe variants ', ’, ʻ, ʼ, `, ʹ ONLY for matching, while
 * returning the user's original verbatim slice so user text is never mutated).
 */
export function groundQuoteExcerpt(
  excerpt: string | null | undefined,
  userTurnBody: string,
): string | null {
  if (!excerpt || !userTurnBody) return null;
  const cleaned = stripOuterQuotes(excerpt);
  if (!cleaned) return null;

  const normExcerpt = normalizeForQuoteMatch(cleaned);
  const normBody = normalizeForQuoteMatch(userTurnBody);
  if (!normExcerpt || !normBody) return null;

  if (normBody.includes(normExcerpt)) {
    const originalSlice = sliceOriginalSubstring(userTurnBody, normExcerpt);
    if (
      originalSlice &&
      originalSlice.toLowerCase() !== cleaned.toLowerCase()
    ) {
      return originalSlice;
    }
    return cleaned;
  }

  // Secondary check: punctuation-insensitive normalized substring match
  const looseExcerpt = normalizeForEchoCheck(cleaned);
  const looseBody = normalizeForEchoCheck(userTurnBody);
  if (looseExcerpt.length >= 6 && looseBody.includes(looseExcerpt)) {
    return cleaned;
  }

  return null;
}
