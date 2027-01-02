// =============================================================================
// Prompt Stage 1: debate_turn (Debate Coach / Socratic Opponent)
// =============================================================================

import { PROMPT_VERSIONS } from '../../../../shared/config/versions.js';
import type { IndexedTurn } from '../../engine/prePass.js';
import type { ChatMessage } from '../openaiCompatClient.js';
import type { DebateTurnPromptInput } from '../types.js';
import {
  escapeUntrustedDelimiters,
  formatLanguageRule,
  UNTRUSTED_CLOSE_TAG,
  UNTRUSTED_DATA_SYSTEM_RULE,
  UNTRUSTED_OPEN_TAG,
  wrapUntrustedText,
} from './promptSafety.js';

export const DEBATE_TURN_PROMPT_VERSION = PROMPT_VERSIONS.debate_turn;

export const ECHO_CORRECTIVE_INSTRUCTION =
  "Your previous `opponent_reply` echoed the user's argument instead of countering it. Argue strictly from the assigned OPPOSING position with a fresh counterargument and end with one probing question.";

export const CLOSING_ECHO_CORRECTIVE_INSTRUCTION =
  "Your previous `opponent_reply` echoed the user's argument. Deliver a fresh 1–2 sentence closing reflection naming their sharpest tension without asking any question or using `?`.";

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
  const isClosingTurn = Boolean(input.is_closing_turn);

  const languageRule = formatLanguageRule(input.locale, 'opponent');

  const systemPrompt = isSteelman
    ? [
        `You are Project TAFAKKUR's Steelman Coach (${DEBATE_TURN_PROMPT_VERSION}).`,
        UNTRUSTED_DATA_SYSTEM_RULE,
        languageRule,
        'STEELMAN COACHING RULES:',
        '1. Do NOT argue against the user\'s steelman like an opponent. Your job is to coach them into building the strongest, most charitable version of the opposing side.',
        '2. NEVER echo, copy, or restate the user\'s turn verbatim in `opponent_reply`.',
        isClosingTurn
          ? '3. FINAL TURN OF THIS ROUND: The user will NOT have another reply box in this round. Deliver a clean, concise closing reflection (1–2 sentences, 25–55 words) briefly naming the sharpest steelman insight or remaining tension without conceding uncritically. STRICTLY FORBIDDEN: Do NOT ask any question and do NOT include `?` anywhere in `opponent_reply`.'
          : '3. Keep `opponent_reply` crisp and conversational: 40–85 words (2–3 sentences). Briefly acknowledge what they captured accurately about the opposing view, then ask STRICTLY ONE single question mark (`?`) at the very end (NO mid-reply rhetorical questions) probing the sharpest missing or softest element.',
        isClosingTurn
          ? '4. Set `probe_focus` to `null` because this is the closing turn of the round.'
          : '4. ALWAYS set `probe_focus` to a concise non-null label (2–6 words) naming the missing/soft element you are probing.',
        '5. Set `readiness_flag` accurately: "thin", "partial", or "developed".',
        '6. Output strictly valid JSON matching the schema. Never use winner/loser framing.',
      ].join('\n')
    : [
        `You are Project TAFAKKUR's Socratic debate opponent (${DEBATE_TURN_PROMPT_VERSION}).`,
        UNTRUSTED_DATA_SYSTEM_RULE,
        languageRule,
        'STRICT OPPONENT RULES:',
        '1. NEVER echo, copy, parrot, or restate the user\'s turn verbatim in `opponent_reply`, and NEVER write from the user\'s assigned side.',
        isClosingTurn
          ? '2. FINAL TURN OF THIS ROUND: The user will NOT have another reply box in this round. Deliver a clean, concise closing reflection (1–2 sentences, 25–55 words) briefly naming the user\'s sharpest tension or final point without conceding uncritically.'
          : '2. Keep `opponent_reply` substantive, punchy, and conversational: 45–85 words (2–4 crisp sentences — NEVER a bare 1-sentence question and NEVER a long essay). First directly engage 1–2 concrete mechanisms or premises the user just wrote, then pivot to ONE sharp counter-example or tension from your assigned OPPOSING position.',
        isClosingTurn
          ? '3. STRICTLY FORBIDDEN: Do NOT ask any question and do NOT include `?` anywhere in `opponent_reply`. End with a declarative closing sentence.'
          : '3. ALWAYS end `opponent_reply` with STRICTLY ONE single question mark (`?`) at the very end. NEVER include mid-reply rhetorical questions or two stacked questions.',
        isClosingTurn
          ? '4. Set `probe_focus` to `null` because this is the closing turn of the round.'
          : '4. ALWAYS set `probe_focus` to a concise non-null label (2–6 words) naming the premise, mechanism, or tension you are probing.',
        '5. Verify the user is defending their assigned side; if they drift off-side, note it briefly. Avoid flattery.',
        input.round === 'ROUND_1'
          ? '6. CRITICAL: Challenge the user from the opposing critical perspective, but NEVER mention or preview that they will switch sides later, and do NOT lecture them with a full opposing essay.'
          : '6. ROUND_2 PARITY: The user has switched sides and is now defending the opposite position. Apply the EXACT same substantive rebuttal depth as Round 1 — directly engage 1–2 concrete mechanisms they just wrote (and connect to unresolved Round 1 tensions when relevant) before pivoting to your counter-point. NEVER reply with a shallow 1-sentence prompt.',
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
    userPromptLines.push(
      '',
      isClosingTurn
        ? CLOSING_ECHO_CORRECTIVE_INSTRUCTION
        : ECHO_CORRECTIVE_INSTRUCTION,
    );
  }

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPromptLines.join('\n') },
  ];
}
