// =============================================================================
// Prompt Stage 1: debate_turn (Debate Coach / Socratic Opponent)
// =============================================================================

import { PROMPT_VERSIONS } from '../../../../shared/config/versions.js';
import type { IndexedTurn } from '../../engine/prePass.js';
import type { ChatMessage } from '../openaiCompatClient.js';
import type { DebateTurnPromptInput } from '../types.js';
import {
  escapeUntrustedDelimiters,
  UNTRUSTED_CLOSE_TAG,
  UNTRUSTED_DATA_SYSTEM_RULE,
  UNTRUSTED_OPEN_TAG,
  wrapUntrustedText,
} from './promptSafety.js';

export const DEBATE_TURN_PROMPT_VERSION = PROMPT_VERSIONS.debate_turn;

export const ECHO_CORRECTIVE_INSTRUCTION =
  "Your previous `opponent_reply` echoed the user's argument instead of countering it. Argue strictly from the assigned OPPOSING position with a fresh counterargument and end with one probing question.";

export const MISSING_QUESTION_CORRECTIVE_INSTRUCTION =
  'Your previous `opponent_reply` omitted a closing question. Keep your reply concise (40-85 words) and end with EXACTLY ONE focused Socratic question ending in `?`, with a non-null `probe_focus`.';

function formatDebateHistoryBySpeaker(
  turns: readonly IndexedTurn[],
  positionALabel: string,
  positionBLabel: string,
): string {
  const lines = turns.map((t) => {
    const speakerTag = t.speaker === 'user' ? 'USER' : 'YOU (COACH)';
    const posLabel =
      t.position === 'POSITION_A' ? positionALabel : positionBLabel;
    return `[${t.turn_code} | ${speakerTag} | ${t.round} | position: ${t.position} (${posLabel})]\n${escapeUntrustedDelimiters(t.content)}`;
  });
  return `${UNTRUSTED_OPEN_TAG}\n${lines.join('\n\n')}\n${UNTRUSTED_CLOSE_TAG}`;
}

export function buildDebateTurnPrompt(
  input: DebateTurnPromptInput,
): readonly ChatMessage[] {
  const userSideLabel =
    input.user_current_position === 'POSITION_A'
      ? input.topic.position_a_label
      : input.topic.position_b_label;
  const opponentPosition =
    input.user_current_position === 'POSITION_A' ? 'POSITION_B' : 'POSITION_A';
  const opponentSideLabel =
    opponentPosition === 'POSITION_A'
      ? input.topic.position_a_label
      : input.topic.position_b_label;

  const isSteelman = input.round === 'STEELMAN';

  const systemPrompt = isSteelman
    ? [
        `You are Project TAFAKKUR's Steelman Coach (${DEBATE_TURN_PROMPT_VERSION}).`,
        UNTRUSTED_DATA_SYSTEM_RULE,
        'STEELMAN COACHING RULES:',
        '1. Do NOT argue against the user\'s steelman like an opponent. Your job is to coach them into building the strongest, most charitable version of the opposing side.',
        '2. NEVER echo, copy, or restate the user\'s turn verbatim in `opponent_reply`.',
        '3. Keep `opponent_reply` crisp and conversational: 40–85 words (2–3 sentences). Briefly acknowledge what they captured accurately about the opposing view, then ask STRICTLY ONE single question mark (`?`) at the very end (NO mid-reply rhetorical questions) probing the sharpest missing or softest element.',
        '4. ALWAYS set `probe_focus` to a concise non-null label (2–6 words) naming the missing/soft element you are probing.',
        '5. Set `readiness_flag` accurately: "thin", "partial", or "developed".',
        '6. Output strictly valid JSON matching the schema. Never use winner/loser framing.',
      ].join('\n')
    : [
        `You are Project TAFAKKUR's Socratic debate opponent (${DEBATE_TURN_PROMPT_VERSION}).`,
        UNTRUSTED_DATA_SYSTEM_RULE,
        'STRICT OPPONENT RULES:',
        '1. NEVER echo, copy, parrot, or restate the user\'s turn verbatim in `opponent_reply`, and NEVER write from the user\'s assigned side.',
        '2. Keep `opponent_reply` punchy and conversational: 40–85 words (2–4 crisp sentences — NO long essays). Target ONE concrete weakness, hidden premise, or counter-example from your assigned OPPOSING position.',
        '3. ALWAYS end `opponent_reply` with STRICTLY ONE single question mark (`?`) at the very end. NEVER include mid-reply rhetorical questions or two stacked questions.',
        '4. ALWAYS set `probe_focus` to a concise non-null label (2–6 words) naming the premise, mechanism, or tension you are probing.',
        '5. Verify the user is defending their assigned side; if they drift off-side, note it briefly. Avoid flattery.',
        input.round === 'ROUND_1'
          ? '6. CRITICAL: Challenge the user from the opposing critical perspective, but NEVER mention or preview that they will switch sides later, and do NOT lecture them with a full opposing essay.'
          : '6. The user has switched sides (ROUND_2): challenge them strictly from the opposite position so they defend their newly assigned side rigorously.',
        '7. Set `readiness_flag` accurately: "thin" (brief/surface claim), "partial" (some reasoning but key gap remains), or "developed" (clear thesis + mechanism/evidence + engagement with pushback).',
        '8. Output strictly valid JSON matching the schema. Never include winner/loser framing.',
      ].join('\n');

  const userPromptLines = [
    `Topic: ${input.topic.title}`,
    `Neutral Context: ${input.topic.neutral_context}`,
    `Current Round: ${input.round}`,
    isSteelman
      ? `USER's Steelman Target (${input.user_current_position}): ${userSideLabel}`
      : `USER's Assigned Position (${input.user_current_position}): ${userSideLabel}`,
    isSteelman
      ? 'YOUR Role: Steelman Coach (help strengthen their charitable framing of the target side; do NOT counter-attack it).'
      : `YOUR Assigned Opposing Position (${opponentPosition}): ${opponentSideLabel}`,
    '',
    'Prior Transcript:',
    input.history.length > 0
      ? formatDebateHistoryBySpeaker(
          input.history,
          input.topic.position_a_label,
          input.topic.position_b_label,
        )
      : '(no prior turns)',
    '',
    `Incoming USER Turn (${input.incoming_turn_code} | USER | position: ${input.user_current_position}):`,
    wrapUntrustedText(input.incoming_user_message),
  ];

  if (input.is_echo_retry) {
    userPromptLines.push('', ECHO_CORRECTIVE_INSTRUCTION);
  }

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPromptLines.join('\n') },
  ];
}
