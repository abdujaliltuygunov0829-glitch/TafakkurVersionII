// =============================================================================
// src/pages/DebateArenaPage.tsx
// Drives Screens 3 (INTRO), 4 (ROUND_1 / ROUND_2), 5 (SWITCH), 6 (STEELMAN),
// and 7 (EVALUATING) strictly from backend debate.status.
// =============================================================================

import { AlertTriangle, ArrowRight, RotateCcw, Send, Shield } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { DebateRound, ReadinessFlag } from '../../shared/types/domain.js';
import { Badge, Button, Card, Modal } from '../components/ui/primitives.js';
import { apiClient } from '../lib/api/client.js';
import {
  ApiClientError,
  type ClientDebateView,
  type SoftWarningPreview,
} from '../lib/api/types.js';
import { EvaluationTheater } from '../visuals/EvaluationTheater.js';
import { SwitchSequence } from '../visuals/SwitchSequence.js';

const MAX_CHARS = 3000;

export const DebateArenaPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [debate, setDebate] = useState<ClientDebateView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [retryDraft, setRetryDraft] = useState<string | null>(null);
  const [latestReadiness, setLatestReadiness] = useState<ReadinessFlag | null>(
    null,
  );
  const [warningModal, setWarningModal] = useState<SoftWarningPreview | null>(
    null,
  );
  const [transitioning, setTransitioning] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);

  const refreshDebate = useCallback(async () => {
    if (!id) return;
    try {
      const { debate: next } = await apiClient.getDebate(id);
      setDebate(next);
      if (next.status === 'REFLECTION' || next.status === 'COMPLETE') {
        navigate(`/debates/${next.id}/report`, { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load debate.');
    } finally {
      setLoading(false);
    }
  }, [id, navigate]);

  useEffect(() => {
    void refreshDebate();
  }, [refreshDebate]);

  // Trigger evaluation automatically upon entering EVALUATING
  const triggerEvaluation = useCallback(async () => {
    if (!id) return;
    setEvalError(null);
    try {
      await apiClient.evaluateDebate(id);
      navigate(`/debates/${id}/report`, { replace: true });
    } catch (err) {
      setEvalError(
        err instanceof Error
          ? err.message
          : 'Evaluation temporarily unavailable. Please retry.',
      );
    }
  }, [id, navigate]);

  useEffect(() => {
    if (debate?.status === 'EVALUATING') {
      void triggerEvaluation();
    }
  }, [debate?.status, triggerEvaluation]);

  const handleStart = async () => {
    if (!id) return;
    setTransitioning(true);
    setError(null);
    try {
      await apiClient.startDebate(id);
      await refreshDebate();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start round.');
    } finally {
      setTransitioning(false);
    }
  };

  const handleSendTurn = async (overrideText?: string) => {
    if (!id || !debate) return;
    const text = (overrideText ?? draft).trim();
    if (!text) return;

    setSending(true);
    setError(null);
    setRetryDraft(null);
    try {
      const res = await apiClient.submitTurn(id, text);
      setLatestReadiness(res.readiness_flag);
      setDraft('');
      await refreshDebate();
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 503) {
        setError(err.message);
        setRetryDraft(text);
        await refreshDebate();
      } else {
        setError(err instanceof Error ? err.message : 'Failed to send turn.');
      }
    } finally {
      setSending(false);
    }
  };

  const handleFinishRound = async (forceEarly = false) => {
    if (!id) return;
    setTransitioning(true);
    setError(null);
    try {
      const res = await apiClient.finishRound(id, forceEarly);
      if (res.requiresConfirmation && res.warning) {
        setWarningModal(res.warning);
        return;
      }
      setWarningModal(null);
      setLatestReadiness(null);
      await refreshDebate();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to finish round.');
    } finally {
      setTransitioning(false);
    }
  };

  const handleAbandon = async () => {
    if (!id) return;
    await apiClient.abandonDebate(id);
    navigate('/profile');
  };

  if (loading) {
    return (
      <div className="py-20 text-center text-sm text-[#878279]">
        Loading debate arena…
      </div>
    );
  }

  if (!debate) {
    return (
      <Card className="mx-auto max-w-lg text-center">
        <p className="text-sm text-red-200">{error ?? 'Debate not found.'}</p>
        <Button className="mt-4" onClick={() => navigate('/')}>
          Return Home
        </Button>
      </Card>
    );
  }

  // -------------------------------------------------------------------------
  // Screen 3: Challenge Intro (INTRO) — Opposing side strictly hidden
  // -------------------------------------------------------------------------
  if (debate.status === 'INTRO') {
    const assignedLabel =
      debate.assigned_round1_position === 'POSITION_A'
        ? debate.topic.position_a_label
        : debate.topic.position_b_label;

    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex items-center justify-between">
          <Badge tone="violet">Challenge Intro</Badge>
          <span className="font-mono-code text-xs text-[#878279]">
            Round 1 → Switch → Steelman
          </span>
        </div>

        <Card className="p-6 sm:p-8">
          <h1 className="font-display text-3xl font-semibold text-[#f3efe6] sm:text-4xl">
            {debate.topic.question}
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-[#c6c0b4]">
            {debate.topic.neutral_context}
          </p>

          <div className="mt-6 rounded-2xl border border-amber-300/30 bg-amber-400/[0.08] p-5">
            <div className="font-mono-code text-[11px] font-semibold tracking-wider text-amber-200 uppercase">
              Your Assigned Round 1 Position (
              {debate.assigned_round1_position === 'POSITION_A'
                ? 'FOR'
                : 'AGAINST'}
              )
            </div>
            <p className="mt-2 text-base font-medium text-[#f3efe6]">
              {assignedLabel}
            </p>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            {[
              ['01', 'Round 1', 'Defend your assigned side under Socratic pushback.'],
              ['02', 'The Switch', 'Flip sides and argue the opposite case rigorously.'],
              ['03', 'Steelman', 'Strengthen the strongest opposing mechanism.'],
            ].map(([num, title, desc]) => (
              <div
                key={num}
                className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5"
              >
                <span className="font-mono-code text-[11px] text-violet-300">
                  {num}
                </span>
                <div className="mt-1 text-sm font-medium text-[#f3efe6]">
                  {title}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#878279]">
                  {desc}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-7 flex justify-end">
            <Button size="lg" onClick={handleStart} disabled={transitioning}>
              {transitioning ? 'Entering Round 1…' : 'Begin Round 1'}
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Screen 5: The Switch (SWITCH)
  // -------------------------------------------------------------------------
  if (debate.status === 'SWITCH') {
    const wasFor = debate.assigned_round1_position === 'POSITION_A';
    const prevLabel = wasFor
      ? (debate.topic.position_a_label ?? 'Position A')
      : (debate.topic.position_b_label ?? 'Position B');
    const nextLabel = wasFor
      ? (debate.topic.position_b_label ?? 'Position B')
      : (debate.topic.position_a_label ?? 'Position A');

    return (
      <SwitchSequence
        previousSideLabel={prevLabel}
        nextSideLabel={nextLabel}
        wasForPosition={wasFor}
        onContinue={() => void handleFinishRound(false)}
        loading={transitioning}
      />
    );
  }

  // -------------------------------------------------------------------------
  // Screen 7: Evaluating (EVALUATING)
  // -------------------------------------------------------------------------
  if (debate.status === 'EVALUATING') {
    return (
      <EvaluationTheater
        errorMessage={evalError}
        onRetry={() => void triggerEvaluation()}
      />
    );
  }

  // -------------------------------------------------------------------------
  // Screens 4 & 6: Active Debate Chat (ROUND_1, ROUND_2) & STEELMAN
  // -------------------------------------------------------------------------
  const activeRound = (
    debate.status === 'ROUND_1' ||
    debate.status === 'ROUND_2' ||
    debate.status === 'STEELMAN'
      ? debate.status
      : 'ROUND_1'
  ) as DebateRound;

  const isSteelman = activeRound === 'STEELMAN';
  const roundTurns = debate.turns.filter((t) => t.round === activeRound);
  const userTurnCount = roundTurns.filter((t) => t.speaker === 'user').length;

  const currentPositionLabel =
    activeRound === 'ROUND_1'
      ? debate.assigned_round1_position === 'POSITION_A'
        ? debate.topic.position_a_label
        : debate.topic.position_b_label
      : debate.assigned_round1_position === 'POSITION_A'
        ? debate.topic.position_b_label
        : debate.topic.position_a_label;

  const readinessDisplay =
    latestReadiness ??
    (activeRound === 'ROUND_1'
      ? debate.round1_readiness
      : activeRound === 'ROUND_2'
        ? debate.round2_readiness
        : debate.steelman_readiness);

  const readinessDotColor =
    readinessDisplay === 'developed'
      ? 'bg-emerald-400'
      : readinessDisplay === 'partial'
        ? 'bg-amber-300'
        : 'bg-slate-400';

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {/* Top Arena Banner */}
      <Card subtle className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Badge tone={isSteelman ? 'emerald' : 'violet'}>
              {activeRound.replace('_', ' ')}
            </Badge>
            {readinessDisplay && (
              <span className="inline-flex items-center gap-1.5 text-xs text-[#c6c0b4]">
                <span className={`h-2 w-2 rounded-full ${readinessDotColor}`} />
                Depth: <span className="capitalize">{readinessDisplay}</span>
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleAbandon()}
            className="text-xs text-[#878279] hover:text-[#f3efe6] cursor-pointer"
          >
            Pause &amp; Save
          </button>
        </div>

        <h1 className="font-display mt-2.5 text-2xl font-semibold text-[#f3efe6]">
          {debate.topic.question}
        </h1>

        <div className="mt-2 flex items-start gap-2 text-xs text-[#c6c0b4]">
          <Shield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
          <span>
            {isSteelman ? (
              <>
                <strong className="text-[#f3efe6]">Steelman Mission:</strong>{' '}
                Strengthen (do not attack) the best possible argument for:{' '}
                <em>{currentPositionLabel}</em>
              </>
            ) : (
              <>
                <strong className="text-[#f3efe6]">Defending:</strong>{' '}
                {currentPositionLabel}
              </>
            )}
          </span>
        </div>
      </Card>

      {/* Conversational Transcript */}
      <div className="space-y-3">
        {roundTurns.length === 0 && (
          <Card subtle className="py-10 text-center">
            <p className="text-sm text-[#c6c0b4]">
              {isSteelman
                ? 'State the strongest, most charitable version of the opposing case—as if you wanted it to persuade a thoughtful skeptic.'
                : 'Open with your sharpest premise and supporting mechanism.'}
            </p>
          </Card>
        )}

        {roundTurns.map((turn) => {
          const isUser = turn.speaker === 'user';
          return (
            <div
              key={turn.id}
              className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-2xl px-4 py-3.5 text-sm leading-relaxed sm:max-w-[80%] ${
                  isUser
                    ? 'border border-violet-300/25 bg-violet-500/15 text-[#f3efe6]'
                    : 'glass-subtle text-[#e2ddd3]'
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between gap-4">
                  <span className="text-[11px] font-medium text-[#878279]">
                    {isUser ? 'You' : 'Tafakkur Coach'}
                  </span>
                  <span className="font-mono-code text-[10px] text-[#878279]">
                    {turn.turn_code}
                  </span>
                </div>
                <p className="whitespace-pre-wrap">{turn.content}</p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Outage Recovery Banner */}
      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/35 bg-amber-500/12 px-4 py-3 text-xs text-amber-100">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
            <span>{error}</span>
          </div>
          {retryDraft && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleSendTurn(retryDraft)}
              disabled={sending}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Retry Coach Reply
            </Button>
          )}
        </div>
      )}

      {/* Composer */}
      <Card className="p-4">
        <textarea
          rows={3}
          value={draft}
          maxLength={MAX_CHARS}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            isSteelman
              ? 'Articulate the opposing case at its absolute strongest…'
              : 'Make your point clearly and directly…'
          }
          className="w-full resize-none bg-transparent text-sm leading-relaxed text-[#f3efe6] placeholder:text-[#878279] focus:outline-none"
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-3">
          <span className="font-mono-code text-[11px] text-[#878279]">
            {draft.length}/{MAX_CHARS}
          </span>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={userTurnCount < 1 || transitioning || sending}
              onClick={() => void handleFinishRound(false)}
            >
              {activeRound === 'STEELMAN'
                ? 'Finish & Evaluate'
                : 'Finish Round'}
            </Button>
            <Button
              size="sm"
              disabled={!draft.trim() || sending}
              onClick={() => void handleSendTurn()}
            >
              <Send className="h-3.5 w-3.5" />
              {sending ? 'Sending…' : 'Send'}
            </Button>
          </div>
        </div>
      </Card>

      {/* Soft Sufficiency Warning Modal */}
      <Modal
        open={Boolean(warningModal)}
        onClose={() => setWarningModal(null)}
        title="Your argument is still light"
        description={
          warningModal?.message ??
          'Adding one more substantive turn gives the Thinking Report stronger evidence to evaluate.'
        }
      >
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setWarningModal(null)}>
            Keep Arguing
          </Button>
          <Button
            onClick={() => void handleFinishRound(true)}
            disabled={transitioning}
          >
            Finish Anyway
          </Button>
        </div>
      </Modal>
    </div>
  );
};
