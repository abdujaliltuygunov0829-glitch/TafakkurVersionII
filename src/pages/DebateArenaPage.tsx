// =============================================================================
// src/pages/DebateArenaPage.tsx
// Drives Screens 3 (INTRO), 4 (ROUND_1 / ROUND_2), 5 (SWITCH), 6 (STEELMAN),
// and 7 (EVALUATING) strictly from backend debate.status.
// =============================================================================

import { AlertTriangle, ArrowRight, Play, RotateCcw, Shield } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { DebateRound, ReadinessFlag } from '../../shared/types/domain.js';
import { Badge, Button, Card, Modal } from '../components/ui/primitives.js';
import { apiClient, isAbortError } from '../lib/api/client.js';
import { reconcileFailedTurnSend } from '../lib/api/turnRecovery.js';
import {
  ApiClientError,
  type ClientDebateView,
  type EvaluationJobSnapshot,
  type SoftWarningPreview,
} from '../lib/api/types.js';
import { EvaluationTheater } from '../visuals/EvaluationTheater.js';
import { SwitchSequence } from '../visuals/SwitchSequence.js';
import { TafakkurLogo, type TafakkurLogoMode } from '../visuals/TafakkurLogo.js';
import { ArgumentComposer } from '../visuals/typewriter/ArgumentComposer.js';
import type { ComposerStance } from '../visuals/typewriter/composerPrefs.js';

const MAX_CHARS = 3000;
const MAX_EVAL_POLL_STEPS = 28;
const MAX_EVAL_CONSECUTIVE_ERRORS = 3;

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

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
  const [safetyCeilingReached, setSafetyCeilingReached] = useState(false);
  const [transitioning, setTransitioning] = useState(false);
  const [evalJob, setEvalJob] = useState<EvaluationJobSnapshot | null>(null);
  const [evalRetryingMsg, setEvalRetryingMsg] = useState<string | null>(null);
  const [evalError, setEvalError] = useState<string | null>(null);

  const evalRunIdRef = useRef(0);
  const evalAbortRef = useRef<AbortController | null>(null);
  const debateLoadRunRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const refreshDebate = useCallback(
    async (signal?: AbortSignal) => {
      if (!id) return;
      const runId = ++debateLoadRunRef.current;
      try {
        const { debate: next } = await apiClient.getDebate(id, { signal });
        if (signal?.aborted || debateLoadRunRef.current !== runId) return;
        setDebate(next);
        setError(null);
        if (next.status === 'REFLECTION' || next.status === 'COMPLETE') {
          navigate(`/debates/${next.id}/report`, { replace: true });
        }
      } catch (err) {
        if (isAbortError(err) || signal?.aborted || debateLoadRunRef.current !== runId) {
          return;
        }
        setError(err instanceof Error ? err.message : 'Could not load debate.');
      } finally {
        if (!signal?.aborted && debateLoadRunRef.current === runId) {
          setLoading(false);
        }
      }
    },
    [id, navigate],
  );

  useEffect(() => {
    const controller = new AbortController();
    void refreshDebate(controller.signal);
    return () => controller.abort();
  }, [refreshDebate]);

  // Async checkpointed evaluation loop (StrictMode-safe with AbortController + run-id)
  const runEvaluationLoop = useCallback(
    async (options: { forceEnqueue?: boolean } = {}) => {
      if (!id) return;

      evalAbortRef.current?.abort();
      const controller = new AbortController();
      evalAbortRef.current = controller;
      const runId = ++evalRunIdRef.current;
      const { signal } = controller;

      setEvalError(null);
      setEvalRetryingMsg(null);

      const isStale = () => signal.aborted || evalRunIdRef.current !== runId;

      try {
        let current: EvaluationJobSnapshot | null = null;

        if (!options.forceEnqueue) {
          try {
            const existing = await apiClient.getEvaluationStatus(id, { signal });
            if (isStale()) return;
            if (existing.status === 'completed') {
              navigate(`/debates/${id}/report`, { replace: true });
              return;
            }
            if (existing.status === 'failed') {
              setEvalJob(existing);
              setEvalError(
                existing.error?.message ??
                  'Previous evaluation paused on a stage. Click Retry to resume from the last checkpoint.',
              );
              return;
            }
            current = existing;
            setEvalJob(existing);
          } catch (statusErr) {
            if (isAbortError(statusErr) || isStale()) return;
            if (
              !(statusErr instanceof ApiClientError && statusErr.status === 404)
            ) {
              throw statusErr;
            }
          }
        }

        if (!current) {
          const started = await apiClient.evaluateDebate(id, { signal });
          if (isStale()) return;
          if (started.status === 'completed') {
            navigate(`/debates/${id}/report`, { replace: true });
            return;
          }
          current = started;
          setEvalJob(started);
        }

        let consecutiveErrors = 0;
        for (let step = 0; step < MAX_EVAL_POLL_STEPS; step++) {
          if (isStale()) return;

          if (current.status === 'completed') {
            navigate(`/debates/${id}/report`, { replace: true });
            return;
          }

          if (current.status === 'failed' || current.next_action === 'retry') {
            setEvalError(
              current.error?.message ??
                'Evaluation stage failed. Click Retry to resume from your saved checkpoint.',
            );
            return;
          }

          const waitMs = Math.max(
            150,
            Math.min(
              15_000,
              current.retry_after_ms ?? current.poll_after_ms ?? 250,
            ),
          );

          if (current.retry_after_ms && current.retry_after_ms > 0) {
            setEvalRetryingMsg(
              `Stage busy — retrying in ${Math.max(1, Math.ceil(current.retry_after_ms / 1000))}s…`,
            );
          } else if (current.next_action === 'poll_status' || current.is_leased) {
            setEvalRetryingMsg('Syncing active evaluation step…');
          } else {
            setEvalRetryingMsg(null);
          }

          await abortableSleep(waitMs, signal);
          if (isStale()) return;

          try {
            if (current.next_action === 'poll_status' || current.is_leased) {
              const polled = await apiClient.getEvaluationStatus(id, { signal });
              if (isStale()) return;
              consecutiveErrors = 0;
              if (polled.status === 'completed') {
                navigate(`/debates/${id}/report`, { replace: true });
                return;
              }
              current = polled;
              setEvalJob(polled);
            } else {
              const advanced = await apiClient.advanceEvaluation(id, { signal });
              if (isStale()) return;
              consecutiveErrors = 0;
              if (advanced.status === 'completed') {
                navigate(`/debates/${id}/report`, { replace: true });
                return;
              }
              current = advanced;
              setEvalJob(advanced);
            }
          } catch (stepErr) {
            if (isAbortError(stepErr) || isStale()) return;
            consecutiveErrors++;

            const retryMs =
              stepErr instanceof ApiClientError && stepErr.retryAfterMs
                ? stepErr.retryAfterMs
                : 1500 * consecutiveErrors;

            const isTerminal =
              stepErr instanceof ApiClientError &&
              (stepErr.status === 401 ||
                stepErr.status === 403 ||
                stepErr.status === 404 ||
                stepErr.status === 409 ||
                stepErr.status === 503);

            if (isTerminal || consecutiveErrors >= MAX_EVAL_CONSECUTIVE_ERRORS) {
              setEvalError(
                stepErr instanceof Error
                  ? stepErr.message
                  : 'Evaluation temporarily unavailable. Click Retry to resume.',
              );
              return;
            }

            setEvalRetryingMsg(
              `Temporary network hiccup — retrying stage in ${Math.max(1, Math.ceil(retryMs / 1000))}s…`,
            );
            await abortableSleep(Math.min(retryMs, 10_000), signal);
          }
        }

        if (!isStale()) {
          setEvalError(
            'Evaluation is taking longer than expected. Click Retry to resume from your saved checkpoint.',
          );
        }
      } catch (err) {
        if (isAbortError(err) || isStale()) return;
        setEvalError(
          err instanceof Error
            ? err.message
            : 'Evaluation temporarily unavailable. Please retry.',
        );
      }
    },
    [id, navigate],
  );

  useEffect(() => {
    if (debate?.status === 'EVALUATING') {
      void runEvaluationLoop({ forceEnqueue: false });
    }
    return () => {
      evalAbortRef.current?.abort();
    };
  }, [debate?.status, runEvaluationLoop]);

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
    if (!id || !debate || sending) return;
    const text = (overrideText ?? draft).trim();
    if (!text) return;

    const currentRound = (
      debate.status === 'ROUND_1' ||
      debate.status === 'ROUND_2' ||
      debate.status === 'STEELMAN'
        ? debate.status
        : 'ROUND_1'
    ) as DebateRound;
    const previousTurnCount = debate.turns.length;

    setSending(true);
    setError(null);
    setRetryDraft(null);
    try {
      const res = await apiClient.submitTurn(id, text);
      if (!isMountedRef.current) return;
      setLatestReadiness(res.readiness_flag);
      setSafetyCeilingReached(Boolean(res.safetyCeilingReached));
      setDraft('');
      // Append returned turns directly to avoid a redundant GET /api/debates/:id round-trip
      setDebate((prev) => {
        if (!prev) return prev;
        const existingIds = new Set(prev.turns.map((t) => t.id));
        const nextTurns = [...prev.turns];
        if (!existingIds.has(res.userTurn.id)) nextTurns.push(res.userTurn);
        if (!existingIds.has(res.aiTurn.id)) nextTurns.push(res.aiTurn);
        return {
          ...prev,
          turns: nextTurns,
          round1_readiness:
            prev.status === 'ROUND_1' ? res.readiness_flag : prev.round1_readiness,
          round2_readiness:
            prev.status === 'ROUND_2' ? res.readiness_flag : prev.round2_readiness,
          steelman_readiness:
            prev.status === 'STEELMAN'
              ? res.readiness_flag
              : prev.steelman_readiness,
        };
      });
    } catch (err) {
      if (!isMountedRef.current) return;

      // On network TypeError, do a single read-only GET reconciliation before letting user resend
      if (err instanceof ApiClientError && err.code === 'NETWORK_ERROR') {
        const reconciled = await reconcileFailedTurnSend(apiClient, {
          debateId: id,
          round: currentRound,
          submittedContent: text,
          previousTurnCount,
        });
        if (!isMountedRef.current) return;

        if (reconciled.outcome === 'saved_with_reply') {
          setDebate(reconciled.debate);
          setDraft('');
          setError(null);
          return;
        }
        if (reconciled.outcome === 'saved_without_reply') {
          setDebate(reconciled.debate);
          setDraft('');
          setError(
            'Your argument was saved safely, but the coach reply did not finish loading. Continue with another point or finish the round.',
          );
          return;
        }
        if (reconciled.debate) {
          setDebate(reconciled.debate);
        }
        // Turn was NOT saved: keep user's typed draft intact and show friendly error
        setDraft((prev) => (prev.trim() ? prev : text));
        setError(err.message);
        return;
      }

      if (err instanceof ApiClientError && err.status === 503) {
        if (err.savedUserTurn) {
          setDraft('');
          setError(err.message);
          await refreshDebate();
        } else {
          setError(err.message);
          setRetryDraft(text);
        }
      } else {
        setError(err instanceof Error ? err.message : 'Failed to send turn.');
      }
    } finally {
      if (isMountedRef.current) {
        setSending(false);
      }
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
      setSafetyCeilingReached(false);
      await refreshDebate();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to finish round.');
    } finally {
      setTransitioning(false);
    }
  };

  const handleAbandon = async () => {
    if (!id) return;
    setError(null);
    try {
      await apiClient.abandonDebate(id);
      navigate('/profile');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not pause and save this debate.',
      );
    }
  };

  const handleResume = async () => {
    if (!id) return;
    setTransitioning(true);
    setError(null);
    try {
      await apiClient.resumeDebate(id);
      await refreshDebate();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not resume this debate.',
      );
    } finally {
      setTransitioning(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl animate-pulse space-y-5" aria-label="Loading debate arena">
        <Card subtle className="h-32" />
        <Card className="h-44" />
        <Card className="h-32" />
      </div>
    );
  }

  if (!debate) {
    return (
      <Card className="mx-auto max-w-lg text-center">
        <p className="text-sm text-rose-200">{error ?? 'Debate not found.'}</p>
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
    const isForRound1 = debate.assigned_round1_position === 'POSITION_A';
    const assignedLabel = isForRound1
      ? debate.topic.position_a_label
      : debate.topic.position_b_label;

    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Badge tone={isForRound1 ? 'for' : 'against'}>Challenge Intro</Badge>
            <TafakkurLogo mode={isForRound1 ? 'for' : 'against'} size="sm" />
          </div>
          <span className="font-mono-code text-xs text-[#9589bd]">
            Round 1 → Switch → Steelman
          </span>
        </div>

        <Card className="p-6 sm:p-8">
          <h1 className="font-display text-3xl font-semibold text-white sm:text-4xl">
            {debate.topic.question}
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-[#cdc5e8]">
            {debate.topic.neutral_context}
          </p>

          <div
            className={`mt-6 rounded-2xl border p-5 ${
              isForRound1
                ? 'border-[#60a5fa]/40 bg-[#2f7bff]/14 shadow-[0_0_28px_rgba(47,123,255,0.16)]'
                : 'border-[#fb7185]/40 bg-[#ef233c]/14 shadow-[0_0_28px_rgba(239,35,60,0.16)]'
            }`}
          >
            <div
              className={`font-mono-code text-[11px] font-semibold tracking-wider uppercase ${
                isForRound1 ? 'text-[#93c5fd]' : 'text-[#fda4af]'
              }`}
            >
              Your Assigned Round 1 Position ({isForRound1 ? 'FOR' : 'AGAINST'})
            </div>
            <p className="mt-2 text-base font-medium text-white">
              {assignedLabel}
            </p>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            {[
              ['01', 'Round 1', 'Defend your assigned side under Socratic pushback.', 'text-[#60a5fa]'],
              ['02', 'The Switch', 'Flip sides and argue the opposite case rigorously.', 'text-[#fb7185]'],
              ['03', 'Steelman', 'Strengthen the strongest opposing mechanism.', 'text-[#e879f9]'],
            ].map(([num, title, desc, colorClass]) => (
              <div
                key={num}
                className="rounded-xl border border-[#c4b5fd]/14 bg-[#0f0430]/35 p-3.5"
              >
                <span className={`font-mono-code text-[11px] ${colorClass}`}>
                  {num}
                </span>
                <div className="mt-1 text-sm font-medium text-white">
                  {title}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#9589bd]">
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
  // Paused / Abandoned state recovery
  // -------------------------------------------------------------------------
  if (debate.status === 'ABANDONED') {
    return (
      <Card className="mx-auto max-w-lg text-center">
        <Badge tone="default">Paused Session</Badge>
        <h2 className="font-display mt-3 text-2xl font-semibold text-white">
          {debate.topic.question}
        </h2>
        <p className="mt-2 text-sm text-[#cdc5e8]">
          This debate is currently paused. Resume where you left off to continue.
        </p>
        {error && (
          <p className="mt-3 rounded-lg border border-[#fb7185]/40 bg-[#ef233c]/18 px-3 py-2 text-xs text-rose-100">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-center gap-2.5">
          <Button variant="secondary" onClick={() => navigate('/profile')}>
            Back to Profile
          </Button>
          <Button onClick={() => void handleResume()} disabled={transitioning}>
            <Play className="h-4 w-4" />
            {transitioning ? 'Resuming…' : 'Resume Debate'}
          </Button>
        </div>
      </Card>
    );
  }

  // -------------------------------------------------------------------------
  // Screen 7: Evaluating (EVALUATING)
  // -------------------------------------------------------------------------
  if (debate.status === 'EVALUATING') {
    return (
      <EvaluationTheater
        status={evalJob?.status ?? 'queued'}
        currentStage={evalJob?.current_stage ?? 'claim_extraction'}
        completedStages={evalJob?.completed_stages ?? []}
        progressPct={evalJob?.progress_pct ?? 0}
        retryingMessage={evalRetryingMsg}
        errorMessage={evalError}
        onRetry={() => void runEvaluationLoop({ forceEnqueue: true })}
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

  const userCurrentIsFor =
    activeRound === 'ROUND_1'
      ? debate.assigned_round1_position === 'POSITION_A'
      : debate.assigned_round1_position !== 'POSITION_A';

  const activeStance: ComposerStance = isSteelman
    ? 'steelman'
    : userCurrentIsFor
      ? 'for'
      : 'against';

  const activeLogoMode: TafakkurLogoMode = activeStance;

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
        ? 'bg-[#60a5fa]'
        : 'bg-[#9589bd]';

  const userBubbleStyle = isSteelman
    ? 'border border-[#e879f9]/35 bg-[#9333ea]/24 text-white'
    : userCurrentIsFor
      ? 'border border-[#60a5fa]/35 bg-[#2f7bff]/22 text-white'
      : 'border border-[#fb7185]/35 bg-[#ef233c]/22 text-white';

  const shieldColor = isSteelman
    ? 'text-[#e879f9]'
    : userCurrentIsFor
      ? 'text-[#60a5fa]'
      : 'text-[#fb7185]';

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {/* Top Arena Banner */}
      <Card subtle className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <Badge
              tone={
                isSteelman
                  ? 'steelman'
                  : userCurrentIsFor
                    ? 'for'
                    : 'against'
              }
            >
              {activeRound.replace('_', ' ')}
              {!isSteelman && ` · ${userCurrentIsFor ? 'FOR' : 'AGAINST'}`}
            </Badge>
            <TafakkurLogo mode={activeLogoMode} size="sm" />
            {readinessDisplay && (
              <span className="inline-flex items-center gap-1.5 text-xs text-[#cdc5e8]">
                <span className={`h-2 w-2 rounded-full ${readinessDotColor}`} />
                Depth: <span className="capitalize">{readinessDisplay}</span>
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleAbandon()}
            className="text-xs text-[#9589bd] hover:text-white cursor-pointer"
          >
            Pause &amp; Save
          </button>
        </div>

        <h1 className="font-display mt-2.5 text-2xl font-semibold text-white">
          {debate.topic.question}
        </h1>

        <div className="mt-2 flex items-start gap-2 text-xs text-[#cdc5e8]">
          <Shield className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${shieldColor}`} />
          <span>
            {isSteelman ? (
              <>
                <strong className="text-white">Steelman Mission:</strong>{' '}
                Strengthen (do not attack) the best possible argument for:{' '}
                <em>{currentPositionLabel}</em>
              </>
            ) : (
              <>
                <strong className="text-white">Defending:</strong>{' '}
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
            <p className="text-sm text-[#cdc5e8]">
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
                  isUser ? userBubbleStyle : 'glass-subtle text-[#f4f1fc]'
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between gap-4">
                  <span className="text-[11px] font-medium text-[#cdc5e8]">
                    {isUser ? 'You' : 'tafakkur coach'}
                  </span>
                  <span className="font-mono-code text-[10px] text-[#9589bd]">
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
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#fb7185]/40 bg-[#ef233c]/18 px-4 py-3 text-xs text-rose-100">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#fb7185]" />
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

      {/* Safety Ceiling Banner */}
      {safetyCeilingReached && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#a855f7]/45 bg-[#9333ea]/20 px-4 py-3 text-xs text-[#f4f1fc]">
          <span>
            You have reached the maximum turns for this round. Finish this round
            to advance{activeRound === 'STEELMAN' ? ' to your Thinking Report' : ''}.
          </span>
          <Button
            size="sm"
            onClick={() => void handleFinishRound(false)}
            disabled={transitioning}
          >
            {activeRound === 'STEELMAN' ? 'Finish & Evaluate' : 'Finish Round'}
          </Button>
        </div>
      )}

      {/* Dual-Mode Argument Composer (Typewriter | Standard) */}
      <ArgumentComposer
        value={draft}
        onChange={setDraft}
        onSubmit={() => void handleSendTurn()}
        stance={activeStance}
        disabled={safetyCeilingReached}
        submitting={sending}
        maxLength={MAX_CHARS}
        placeholder={
          safetyCeilingReached
            ? 'Round turn limit reached — click Finish Round to continue.'
            : isSteelman
              ? 'Articulate the opposing case at its absolute strongest…'
              : 'Make your point clearly and directly…'
        }
        secondaryAction={
          <Button
            variant="secondary"
            size="sm"
            disabled={userTurnCount < 1 || transitioning || sending}
            onClick={() => void handleFinishRound(false)}
          >
            {activeRound === 'STEELMAN' ? 'Finish & Evaluate' : 'Finish Round'}
          </Button>
        }
      />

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
