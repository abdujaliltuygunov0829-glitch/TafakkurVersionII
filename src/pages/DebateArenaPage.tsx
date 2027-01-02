// =============================================================================
// src/pages/DebateArenaPage.tsx
// Full-viewport distraction-free editorial arena driving Screens:
//   INTRO -> ROUND_1 -> SWITCH -> ROUND_2 -> STEELMAN -> EVALUATING
// strictly from backend debate.status.
//
// PROTECTED INTEGRATIONS:
//   - Mounts `<ArgumentComposer />` (`Typewriter` | `Standard`) with ZERO
//     `transform`, `filter`, `will-change: transform`, `contain: paint`, or
//     `backdrop-filter` on ANY ancestor so Focus Desk `position: fixed` works cleanly.
//   - Floating top-left `X` button opens `<OriginMenu>` `LeaveSheet` directly from
//     `top left` out of `X` and collapses right back into `X`!
//   - Leaving returns via `navigateBackToCard(...)` back to the originating card.
// =============================================================================

import { AlertTriangle, ArrowRight, Play, RotateCcw, X } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type {
  DebateRound,
  DebateStatus,
  ReadinessFlag,
} from '../../shared/types/domain.js';
import { OriginMenu, useSpatialNav } from '../components/SpatialMotion.js';
import { Button, Modal } from '../components/ui/primitives.js';
import { useI18n } from '../i18n/I18nProvider.js';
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
import { TafakkurLogo } from '../visuals/TafakkurLogo.js';
import { ArgumentComposer } from '../visuals/typewriter/ArgumentComposer.js';
import type { ComposerStance } from '../visuals/typewriter/composerPrefs.js';

const MAX_CHARS = 3000;
const MAX_EVAL_POLL_STEPS = 28;
const MAX_EVAL_CONSECUTIVE_ERRORS = 3;

const PROGRESS_STAGES: readonly DebateStatus[] = [
  'INTRO',
  'ROUND_1',
  'SWITCH',
  'ROUND_2',
  'STEELMAN',
  'EVALUATING',
];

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

const SessionProgressBar: React.FC<{
  status: DebateStatus;
  ariaLabel: string;
}> = ({ status, ariaLabel }) => {
  const idx = PROGRESS_STAGES.indexOf(status);
  if (idx < 0) return null;
  return (
    <div
      className="session-progress"
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={1}
      aria-valuemax={PROGRESS_STAGES.length}
      aria-valuenow={idx + 1}
    >
      {PROGRESS_STAGES.map((stage, i) => (
        <i
          key={stage}
          className={i < idx ? 'done' : i === idx ? 'active' : ''}
        />
      ))}
    </div>
  );
};

export const DebateArenaPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { t } = useI18n();
  const { navigateBackToCard } = useSpatialNav();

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
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [abandoning, setAbandoning] = useState(false);
  const [evalJob, setEvalJob] = useState<EvaluationJobSnapshot | null>(null);
  const [evalRetryingMsg, setEvalRetryingMsg] = useState<string | null>(null);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [evalInsufficientMsg, setEvalInsufficientMsg] = useState<string | null>(
    null,
  );

  const evalRunIdRef = useRef(0);
  const evalAbortRef = useRef<AbortController | null>(null);
  const debateLoadRunRef = useRef(0);
  const isMountedRef = useRef(true);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const leaveBtnRef = useRef<HTMLButtonElement | null>(null);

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
        if (
          isAbortError(err) ||
          signal?.aborted ||
          debateLoadRunRef.current !== runId
        ) {
          return;
        }
        setError(err instanceof Error ? err.message : t.arena.notFound);
      } finally {
        if (!signal?.aborted && debateLoadRunRef.current === runId) {
          setLoading(false);
        }
      }
    },
    [id, navigate, t.arena.notFound],
  );

  useEffect(() => {
    const controller = new AbortController();
    void refreshDebate(controller.signal);
    return () => controller.abort();
  }, [refreshDebate]);

  const currentTurnCount = debate?.turns.length ?? 0;
  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [currentTurnCount, sending]);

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
      setEvalInsufficientMsg(null);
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
                existing.error?.message ?? t.arena.evalPausedFallback,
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
              current.error?.message ?? t.arena.evalStageFailedFallback,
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
              t.arena.evalRetryInSec(
                Math.max(1, Math.ceil(current.retry_after_ms / 1000)),
              ),
            );
          } else if (
            current.next_action === 'poll_status' ||
            current.is_leased
          ) {
            setEvalRetryingMsg(t.arena.evalSyncingStep);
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
                stepErr.status === 422 ||
                stepErr.status === 503);

            if (
              stepErr instanceof ApiClientError &&
              (stepErr.status === 422 ||
                stepErr.code === 'INSUFFICIENT_ARGUMENT')
            ) {
              setEvalInsufficientMsg(stepErr.message);
              return;
            }

            if (
              isTerminal ||
              consecutiveErrors >= MAX_EVAL_CONSECUTIVE_ERRORS
            ) {
              setEvalError(
                stepErr instanceof Error
                  ? stepErr.message
                  : t.arena.evalUnavailableFallback,
              );
              return;
            }

            setEvalRetryingMsg(
              t.arena.evalNetworkHiccup(
                Math.max(1, Math.ceil(retryMs / 1000)),
              ),
            );
            await abortableSleep(Math.min(retryMs, 10_000), signal);
          }
        }

        if (!isStale()) {
          setEvalError(t.arena.evalTakingLonger);
        }
      } catch (err) {
        if (isAbortError(err) || isStale()) return;
        if (
          err instanceof ApiClientError &&
          (err.status === 422 || err.code === 'INSUFFICIENT_ARGUMENT')
        ) {
          setEvalInsufficientMsg(err.message);
          return;
        }
        setEvalError(
          err instanceof Error ? err.message : t.arena.evalUnavailableFallback,
        );
      }
    },
    [id, navigate, t.arena],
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
      setError(err instanceof Error ? err.message : t.arena.startRoundError);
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
      setDebate((prev) => {
        if (!prev) return prev;
        const existingIds = new Set(prev.turns.map((item) => item.id));
        const nextTurns = [...prev.turns];
        if (!existingIds.has(res.userTurn.id)) nextTurns.push(res.userTurn);
        if (!existingIds.has(res.aiTurn.id)) nextTurns.push(res.aiTurn);
        return {
          ...prev,
          turns: nextTurns,
          round1_readiness:
            prev.status === 'ROUND_1'
              ? res.readiness_flag
              : prev.round1_readiness,
          round2_readiness:
            prev.status === 'ROUND_2'
              ? res.readiness_flag
              : prev.round2_readiness,
          steelman_readiness:
            prev.status === 'STEELMAN'
              ? res.readiness_flag
              : prev.steelman_readiness,
        };
      });
    } catch (err) {
      if (!isMountedRef.current) return;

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
          setError(t.arena.savedWithoutReply);
          return;
        }
        if (reconciled.debate) {
          setDebate(reconciled.debate);
        }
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
        setError(err instanceof Error ? err.message : t.arena.sendTurnError);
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
      setDraft('');
      setRetryDraft(null);
      await refreshDebate();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.arena.finishRoundError);
    } finally {
      setTransitioning(false);
    }
  };

  const handleAbandon = async () => {
    if (!id) return;
    setAbandoning(true);
    setError(null);
    try {
      await apiClient.abandonDebate(id);
      setLeaveOpen(false);
      navigateBackToCard('/journal', {
        spatialId: `journal-debate-${id}`,
        title: debate?.topic.question,
      });
    } catch (err) {
      setLeaveOpen(false);
      setError(err instanceof Error ? err.message : t.arena.abandonError);
    } finally {
      setAbandoning(false);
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
      setError(err instanceof Error ? err.message : t.arena.resumeError);
    } finally {
      setTransitioning(false);
    }
  };

  // Floating Leave Button + Origin-Anchored LeaveSheet ("Menus start at their button")
  // Expands cleanly from `top left` right out of `X` and collapses back into `X`.
  const leaveChrome = (
    <>
      <button
        ref={leaveBtnRef}
        type="button"
        aria-label={t.arena.leaveSessionAria}
        aria-haspopup="dialog"
        aria-expanded={leaveOpen}
        onClick={() => setLeaveOpen((v) => !v)}
        className="fixed top-[calc(10px+env(safe-area-inset-top))] left-3 z-40 grid h-11 w-11 place-items-center rounded-full text-[#cdc5e8] transition hover:bg-[#f3eee6]/10 hover:text-[#f3eee6] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3eee6]"
      >
        <X size={21} strokeWidth={1.6} />
      </button>

      <OriginMenu
        open={leaveOpen}
        onClose={() => setLeaveOpen(false)}
        anchorRef={leaveBtnRef}
        align="start"
        side="bottom"
        role="dialog"
        showBackdrop
        widthClass="w-[min(360px,calc(100vw-24px))]"
        ariaLabel={t.arena.leaveTitle}
        radiusClass="rounded-[16px]"
        className="p-6"
      >
        <h2 className="font-display text-3xl font-normal text-[#f3eee6]">
          {t.arena.leaveTitle}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[#cdc5e8]">
          {t.arena.leaveBody}
        </p>

        <button
          type="button"
          autoFocus
          onClick={() => setLeaveOpen(false)}
          className="btn-ivory mt-6 h-12 w-full text-sm"
        >
          {t.arena.leaveStay}
        </button>

        <button
          type="button"
          onClick={() => {
            setLeaveOpen(false);
            navigateBackToCard('/debate', {
              spatialId: debate ? `topic-card-${debate.topic.id}` : undefined,
              title: debate?.topic.question,
            });
          }}
          className="mt-3 block w-full py-2.5 text-center text-sm text-[#f3eee6] underline underline-offset-4 hover:opacity-85 cursor-pointer"
        >
          {t.arena.leaveForNow}
        </button>

        <button
          type="button"
          disabled={abandoning}
          onClick={() => void handleAbandon()}
          className="mt-1 block w-full py-2 text-center text-xs text-[#9e93c4] hover:text-[#fb7185] cursor-pointer disabled:opacity-45"
        >
          {abandoning ? t.arena.leavingAbandon : t.arena.leaveAbandon}
        </button>
      </OriginMenu>
    </>
  );

  if (loading) {
    return (
      <main className="editorial-canvas for-side">
        <div
          className="mx-auto flex min-h-[100svh] max-w-2xl flex-col justify-center px-6 animate-pulse space-y-5"
          aria-label={t.arena.loadingAria}
        >
          <div className="h-4 w-32 rounded bg-[#f3eee6]/12" />
          <div className="h-12 w-full rounded bg-[#f3eee6]/14" />
          <div className="h-4 w-2/3 rounded bg-[#f3eee6]/10" />
        </div>
      </main>
    );
  }

  if (!debate) {
    return (
      <main className="editorial-canvas for-side">
        <div className="mx-auto flex min-h-[100svh] max-w-lg flex-col items-center justify-center px-6 text-center">
          <p className="text-sm text-rose-200">{error ?? t.arena.notFound}</p>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="btn-ivory mt-5 h-11 px-6 text-sm"
          >
            {t.arena.returnHome}
          </button>
        </div>
      </main>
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
      <>
        <SessionProgressBar
          status={debate.status}
          ariaLabel={t.arena.sessionProgressAria}
        />
        {leaveChrome}
        <main
          className={`editorial-canvas ${isForRound1 ? 'for-side' : 'against-side'}`}
        >
          <div className="mx-auto flex min-h-[100svh] max-w-xl flex-col justify-between px-6 pt-16 pb-8 sm:px-8 sm:pt-14">
            <header className="pl-10">
              <TafakkurLogo mode={isForRound1 ? 'for' : 'against'} size="sm" />
            </header>

            <div className="my-10">
              <p className="text-sm text-[#cdc5e8]">{t.arena.todaysQuestion}</p>
              <h1 className="font-display mt-3 text-[clamp(2.15rem,7.5vw,3.3rem)] leading-[1.08] font-normal tracking-[-0.025em] text-[#f3eee6]">
                {debate.topic.question}
              </h1>

              <p className="mt-5 text-[18px] text-[#f3eee6]">
                {t.arena.startByArguingPrefix}{' '}
                <strong
                  className="font-semibold"
                  style={{ color: 'var(--stance-accent-soft)' }}
                >
                  {isForRound1 ? t.stances.for : t.stances.against}
                </strong>
                .
              </p>
              {assignedLabel && (
                <p
                  className="mt-1.5 border-l-2 pl-3.5 text-sm leading-relaxed text-[#cdc5e8]"
                  style={{ borderColor: 'var(--stance-accent)' }}
                >
                  {assignedLabel}
                </p>
              )}

              <ol className="mt-7 space-y-3 text-[15px] text-[#f3eee6]">
                {(
                  [
                    ['1', t.arena.step1],
                    ['2', t.arena.step2],
                    ['3', t.arena.step3],
                  ] as const
                ).map(([num, copy]) => (
                  <li key={num} className="flex items-baseline gap-4">
                    <span
                      className="font-display w-4 shrink-0 text-[22px] leading-none"
                      style={{ color: 'var(--stance-accent-soft)' }}
                    >
                      {num}
                    </span>
                    <span className="leading-relaxed text-[#cdc5e8]">{copy}</span>
                  </li>
                ))}
              </ol>

              <p className="mt-6 text-sm leading-relaxed text-[#9e93c4]">
                {t.arena.introNote}
              </p>

              {error && (
                <p className="mt-4 rounded border border-[#fb7185]/45 bg-[#ef233c]/16 px-3.5 py-2.5 text-xs text-rose-100">
                  {error}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={handleStart}
              disabled={transitioning}
              className="btn-ivory w-full"
            >
              <span>
                {transitioning ? t.arena.enteringRound1 : t.arena.beginRound1}
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </main>
      </>
    );
  }

  // -------------------------------------------------------------------------
  // Screen 5: The Switch (SWITCH)
  // -------------------------------------------------------------------------
  if (debate.status === 'SWITCH') {
    const wasFor = debate.assigned_round1_position === 'POSITION_A';
    const prevLabel = wasFor
      ? (debate.topic.position_a_label ?? t.stances.for)
      : (debate.topic.position_b_label ?? t.stances.against);
    const nextLabel = wasFor
      ? (debate.topic.position_b_label ?? t.stances.against)
      : (debate.topic.position_a_label ?? t.stances.for);

    return (
      <>
        <SessionProgressBar
          status={debate.status}
          ariaLabel={t.arena.sessionProgressAria}
        />
        {leaveChrome}
        <SwitchSequence
          topicQuestion={debate.topic.question}
          previousSideLabel={prevLabel}
          nextSideLabel={nextLabel}
          wasForPosition={wasFor}
          onContinue={() => void handleFinishRound(false)}
          loading={transitioning}
        />
      </>
    );
  }

  // -------------------------------------------------------------------------
  // Paused / Abandoned state recovery
  // -------------------------------------------------------------------------
  if (debate.status === 'ABANDONED') {
    return (
      <main className="editorial-canvas for-side">
        <div className="mx-auto flex min-h-[100svh] max-w-lg flex-col justify-center px-6 text-center">
          <p className="text-xs tracking-[0.2em] text-[#9e93c4] uppercase">
            {t.arena.pausedEyebrow}
          </p>
          <h1 className="font-display mt-3 text-3xl font-normal text-[#f3eee6]">
            {debate.topic.question}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[#cdc5e8]">
            {t.arena.pausedBody}
          </p>
          {error && (
            <p className="mt-4 rounded border border-[#fb7185]/45 bg-[#ef233c]/16 px-3.5 py-2 text-xs text-rose-100">
              {error}
            </p>
          )}
          <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:justify-center">
            <button
              type="button"
              onClick={() =>
                navigateBackToCard('/journal', {
                  spatialId: id ? `journal-debate-${id}` : undefined,
                  title: debate.topic.question,
                })
              }
              className="btn-editorial-outline px-6"
            >
              {t.arena.backToJournal}
            </button>
            <button
              type="button"
              onClick={() => void handleResume()}
              disabled={transitioning}
              className="btn-ivory h-11 px-6 text-sm"
            >
              <Play className="h-4 w-4" />
              <span>
                {transitioning ? t.arena.resuming : t.arena.resumeDebate}
              </span>
            </button>
          </div>
        </div>
      </main>
    );
  }

  // -------------------------------------------------------------------------
  // Screen 7: Evaluating (EVALUATING)
  // -------------------------------------------------------------------------
  if (debate.status === 'EVALUATING') {
    if (evalInsufficientMsg) {
      return (
        <>
          <SessionProgressBar
            status={debate.status}
            ariaLabel={t.arena.sessionProgressAria}
          />
          {leaveChrome}
          <main className="editorial-canvas steelman-side">
            <div className="mx-auto flex min-h-[100svh] max-w-lg flex-col justify-center px-6 text-center">
              <div className="mb-6 flex justify-center">
                <TafakkurLogo mode="steelman" size="sm" />
              </div>
              <p className="font-mono-code text-xs tracking-[0.2em] text-[#9e93c4] uppercase">
                {t.arena.insufficientEyebrow}
              </p>
              <h1 className="font-display mt-3 text-3xl font-normal text-[#f3eee6] sm:text-4xl">
                {t.arena.insufficientTitle}
              </h1>
              <p className="mt-4 text-sm leading-relaxed text-[#cdc5e8]">
                {evalInsufficientMsg}
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
                <button
                  type="button"
                  onClick={() => navigate('/debate')}
                  className="btn-ivory h-11 px-6 text-sm"
                >
                  {t.arena.startFreshSession}
                </button>
                <button
                  type="button"
                  onClick={() => navigateBackToCard('/journal')}
                  className="btn-editorial-outline px-6"
                >
                  {t.arena.openJournal}
                </button>
              </div>
            </div>
          </main>
        </>
      );
    }

    return (
      <>
        <SessionProgressBar
          status={debate.status}
          ariaLabel={t.arena.sessionProgressAria}
        />
        {leaveChrome}
        <EvaluationTheater
          status={evalJob?.status ?? 'queued'}
          currentStage={evalJob?.current_stage ?? 'claim_extraction'}
          completedStages={evalJob?.completed_stages ?? []}
          progressPct={evalJob?.progress_pct ?? 0}
          retryingMessage={evalRetryingMsg}
          errorMessage={evalError}
          onRetry={() => void runEvaluationLoop({ forceEnqueue: true })}
        />
      </>
    );
  }

  // -------------------------------------------------------------------------
  // Screens 4 & 6: Active Debate Arena (ROUND_1, ROUND_2, STEELMAN)
  // NOTE: Zero transform/filter/contain/backdrop-filter on any ancestor of
  // `<ArgumentComposer />` so Focus Desk `position: fixed` works cleanly.
  // -------------------------------------------------------------------------
  const activeRound = (
    debate.status === 'ROUND_1' ||
    debate.status === 'ROUND_2' ||
    debate.status === 'STEELMAN'
      ? debate.status
      : 'ROUND_1'
  ) as DebateRound;

  const isSteelman = activeRound === 'STEELMAN';
  const roundTurns = debate.turns.filter((item) => item.round === activeRound);
  const round1UserPoints =
    activeRound === 'ROUND_2'
      ? debate.turns
          .filter((item) => item.round === 'ROUND_1' && item.speaker === 'user')
          .map((item) => item.content)
      : [];
  const userTurnCount = roundTurns.filter(
    (item) => item.speaker === 'user',
  ).length;
  const hasStartedRound = userTurnCount > 0;

  const userCurrentIsFor =
    activeRound === 'ROUND_1'
      ? debate.assigned_round1_position === 'POSITION_A'
      : debate.assigned_round1_position !== 'POSITION_A';

  const activeStance: ComposerStance = isSteelman
    ? 'steelman'
    : userCurrentIsFor
      ? 'for'
      : 'against';

  const canvasSideClass = isSteelman
    ? 'steelman-side'
    : userCurrentIsFor
      ? 'for-side'
      : 'against-side';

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
      ? '#34d399'
      : readinessDisplay === 'partial'
        ? 'var(--stance-accent-soft)'
        : '#9e93c4';

  const starters = isSteelman
    ? t.arena.startersSteelman
    : t.arena.startersDebate;
  const showStarters = roundTurns.length === 0 && !draft.trim() && !sending;

  const finishCtaLabel =
    activeRound === 'ROUND_1'
      ? t.arena.finishRound1Cta
      : activeRound === 'ROUND_2'
        ? t.arena.finishRound2Cta
        : t.arena.finishSteelmanCta;

  return (
    <>
      <SessionProgressBar
        status={debate.status}
        ariaLabel={t.arena.sessionProgressAria}
      />
      {leaveChrome}
      <main className={`editorial-canvas ${canvasSideClass}`}>
        <div className="mx-auto flex min-h-[100svh] max-w-[780px] flex-col px-5 pt-[calc(14px+env(safe-area-inset-top))] pb-[calc(20px+env(safe-area-inset-bottom))] sm:px-8">
          {/* Minimal Editorial Header */}
          <header className="flex min-h-[44px] items-center justify-between gap-3 pl-11">
            <div className="flex items-center gap-2.5 text-xs text-[#cdc5e8] sm:text-sm">
              <span>{t.rounds[activeRound]}</span>
              {readinessDisplay && (
                <>
                  <span className="text-[#f3eee6]/25">·</span>
                  <span className="inline-flex items-center gap-1.5 text-xs text-[#9e93c4]">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: readinessDotColor }}
                    />
                    <span>{t.readiness[readinessDisplay]}</span>
                  </span>
                </>
              )}
            </div>

            <span
              className="rounded-full border px-3.5 py-1 text-xs font-medium tracking-wide"
              style={{
                color: 'var(--stance-accent-soft)',
                borderColor: 'var(--stance-accent)',
                backgroundColor: 'var(--stance-bg-tint)',
              }}
            >
              {isSteelman
                ? t.stances.steelman
                : userCurrentIsFor
                  ? t.stances.arguingFor
                  : t.stances.arguingAgainst}
            </span>
          </header>

          {/* Topic Headline */}
          <div
            className={
              hasStartedRound
                ? 'mt-3 border-b border-[#f3eee6]/14 pb-3'
                : 'mt-6 pb-3'
            }
          >
            <h1
              className={`font-display font-normal text-[#f3eee6] transition-all ${
                hasStartedRound
                  ? 'text-xl leading-snug sm:text-2xl'
                  : 'text-3xl leading-[1.16] sm:text-4xl'
              }`}
            >
              {debate.topic.question}
            </h1>
            {currentPositionLabel && (
              <p className="mt-1.5 text-xs leading-relaxed text-[#cdc5e8]">
                <span
                  className="font-medium"
                  style={{ color: 'var(--stance-accent-soft)' }}
                >
                  {isSteelman ? t.arena.steelmanMission : t.arena.defending}
                </span>
                {currentPositionLabel}
              </p>
            )}
          </div>

          {/* Round 2 Collapsible Recall of Round 1 Points */}
          {round1UserPoints.length > 0 && (
            <details className="mt-2 border-b border-[#f3eee6]/12 pb-2 text-xs text-[#cdc5e8]">
              <summary className="cursor-pointer py-1.5 text-[#9e93c4] hover:text-[#f3eee6]">
                {t.arena.round1PointsSummary(round1UserPoints.length)}
              </summary>
              <ul className="mt-2 max-h-40 space-y-2 overflow-y-auto pl-4 list-disc text-[#cdc5e8]/90">
                {round1UserPoints.map((pt, idx) => (
                  <li key={idx} className="leading-relaxed">
                    {pt}
                  </li>
                ))}
              </ul>
            </details>
          )}

          {/* Editorial Conversation Thread */}
          <div
            className="flex flex-1 flex-col gap-6 py-6"
            role="log"
            aria-live="polite"
          >
            {roundTurns.length === 0 && (
              <p
                className="font-display max-w-[36ch] border-l-2 pl-4 text-[22px] leading-[1.36] text-[#f3eee6] sm:text-[24px]"
                style={{ borderColor: 'var(--stance-accent)' }}
              >
                {isSteelman ? t.arena.steelmanPrompt : t.arena.openingPrompt}
              </p>
            )}

            {roundTurns.map((turn) => {
              const isUser = turn.speaker === 'user';
              if (isUser) {
                return (
                  <div
                    key={turn.id}
                    className="self-end max-w-[90%] rounded-[10px] bg-[#f3eee6]/[0.09] px-4 py-3 text-[15px] leading-[1.6] text-[#f3eee6] sm:max-w-[82%]"
                  >
                    <p className="whitespace-pre-wrap">{turn.content}</p>
                    <div className="mt-1.5 text-right font-mono-code text-[10px] text-[#9e93c4]">
                      {turn.turn_code}
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={turn.id}
                  className="max-w-[44em] border-l-2 pl-4"
                  style={{ borderColor: 'var(--stance-accent)' }}
                >
                  <p className="whitespace-pre-wrap text-[16px] leading-[1.65] font-normal text-[#f3eee6]">
                    {turn.content}
                  </p>
                  <div className="mt-1.5 font-mono-code text-[10px] text-[#9e93c4]">
                    tafakkur · {turn.turn_code}
                  </div>
                </div>
              );
            })}

            {sending && (
              <div
                className="border-l-2 pl-4"
                style={{ borderColor: 'var(--stance-accent)' }}
                role="status"
                aria-label={t.arena.thinkingAria}
              >
                <span className="typing-dots">
                  <i />
                  <i />
                  <i />
                </span>
              </div>
            )}

            <div ref={threadEndRef} />
          </div>

          {/* Outage / Send Recovery Banner */}
          {error && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#fb7185]/45 bg-[#ef233c]/16 px-4 py-3 text-xs text-rose-100">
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
                  {t.arena.retryCoachReply}
                </Button>
              )}
            </div>
          )}

          {/* Round Complete Banner (composer locked) */}
          {safetyCeilingReached && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#a855f7]/45 bg-[#9333ea]/18 px-4 py-3 text-xs text-[#f3eee6]">
              <span>
                {t.arena.roundCompleteNotice[activeRound] ??
                  t.arena.safetyCeilingNotice}
              </span>
              <button
                type="button"
                onClick={() => void handleFinishRound(false)}
                disabled={transitioning}
                className="btn-ivory h-9 rounded-[6px] px-4 text-xs"
              >
                {finishCtaLabel}
              </button>
            </div>
          )}

          {/* Bottom Dock: Optional Early Advance, Starter Chips, and Protected Dual-Mode Composer */}
          <div className="mt-auto space-y-3 pt-2">
            {userTurnCount >= 1 && !safetyCeilingReached ? (
              <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs text-[#9e93c4]">
                <span>{t.arena.optionalAdvanceHint}</span>
                <button
                  type="button"
                  disabled={transitioning || sending}
                  onClick={() => void handleFinishRound(false)}
                  className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#f3eee6]/22 px-3 py-1.5 text-xs font-medium text-[#cdc5e8] transition hover:border-[#f3eee6]/50 hover:bg-[#f3eee6]/[0.06] hover:text-[#f3eee6] cursor-pointer disabled:opacity-45"
                >
                  <span>
                    {transitioning ? t.arena.advancing : finishCtaLabel}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : !safetyCeilingReached ? (
              <p className="text-xs text-[#9e93c4]">
                {t.arena.minOneArgumentHint}
              </p>
            ) : null}

            {showStarters && (
              <div className="flex flex-wrap gap-2">
                {starters.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setDraft(`${chip} `)}
                    className="rounded-full border border-[#f3eee6]/20 px-3.5 py-1.5 text-xs text-[#cdc5e8] transition hover:border-[#f3eee6]/50 hover:text-[#f3eee6] cursor-pointer"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            )}

            {/* Protected Dual-Mode ArgumentComposer (Typewriter | Standard) — UNTOUCHED */}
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
                  ? t.arena.placeholderLimitReached
                  : isSteelman
                    ? t.arena.placeholderSteelman
                    : t.arena.placeholderDebate
              }
            />
          </div>
        </div>
      </main>

      {/* Soft Sufficiency Warning Modal */}
      <Modal
        open={Boolean(warningModal)}
        onClose={() => setWarningModal(null)}
        title={t.arena.warningTitle}
        description={warningModal?.message ?? t.arena.warningFallback}
      >
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setWarningModal(null)}>
            {t.arena.keepArguing}
          </Button>
          <Button
            onClick={() => void handleFinishRound(true)}
            disabled={transitioning}
          >
            {t.arena.finishAnyway}
          </Button>
        </div>
      </Modal>
    </>
  );
};
