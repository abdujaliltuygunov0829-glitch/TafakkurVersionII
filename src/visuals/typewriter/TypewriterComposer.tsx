// =============================================================================
// src/visuals/typewriter/TypewriterComposer.tsx
// Signature moving-paper, curved-platen, conical-lamp-beam, spring-physics,
// Web-Audio mechanical typewriter writing desk for Tafakkur.
//
// Desktop (>= 768px): Anchored striker pill & spotlight cone; the entire curved
//   archival sheet glides smoothly left as you type and snaps right + feeds up
//   on Enter.
// Mobile (< 768px): Full readable line width with zero horizontal clipping; the
//   carriage pill & spotlight cone glide smoothly along the brushed-metal rail
//   underneath the active word while lines feed upward.
//
// Uses the user's real OS keyboard (preserving native autocorrect, swipe typing,
// dictation, and IMEs). Strictly isolated from API and shared/ domain layers.
// =============================================================================

import {
  Maximize2,
  Minimize2,
  Send,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import {
  STANCE_PALETTES,
  type ComposerStance,
  type TypewriterSoundProfile,
} from './composerPrefs.js';
import { resolvePaperFeedTransition } from './paperFeedState.js';
import { typewriterAudio } from './typewriterAudio.js';
import { useCaretPhysics } from './useCaretPhysics.js';
import { useVisualViewportInset } from './useVisualViewportInset.js';

// Static inline SVG <feTurbulence> archival paper grain (zero per-frame filter cost)
const PAPER_GRAIN_DATA_URI =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180' viewBox='0 0 180 180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='180' height='180' filter='url(%23n)' opacity='1'/%3E%3C/svg%3E\")";

// Subtle horizontal ruler tick marks SVG background (10px minor ticks, 50px major ticks)
const RULER_TICKS_DATA_URI =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='50' height='16' viewBox='0 0 50 16'%3E%3Cline x1='0.5' y1='2' x2='0.5' y2='14' stroke='rgba(205,197,232,0.42)' stroke-width='1'/%3E%3Cline x1='10.5' y1='6' x2='10.5' y2='13' stroke='rgba(205,197,232,0.2)' stroke-width='1'/%3E%3Cline x1='20.5' y1='6' x2='20.5' y2='13' stroke='rgba(205,197,232,0.2)' stroke-width='1'/%3E%3Cline x1='30.5' y1='6' x2='30.5' y2='13' stroke='rgba(205,197,232,0.2)' stroke-width='1'/%3E%3Cline x1='40.5' y1='6' x2='40.5' y2='13' stroke='rgba(205,197,232,0.2)' stroke-width='1'/%3E%3C/svg%3E\")";

export interface TypewriterComposerProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onSubmit: () => void;
  readonly stance: ComposerStance;
  readonly disabled?: boolean;
  readonly submitting?: boolean;
  readonly placeholder?: string;
  readonly maxLength?: number;
  readonly wordCount: number;
  readonly statusHint?: string | null;
  readonly soundProfile: TypewriterSoundProfile;
  readonly volume: number;
  readonly onSoundProfileChange: (profile: TypewriterSoundProfile) => void;
  readonly onVolumeChange: (volume: number) => void;
  readonly textareaRef?: RefObject<HTMLTextAreaElement | null>;
  readonly secondaryAction?: React.ReactNode;
}

export const TypewriterComposer: React.FC<TypewriterComposerProps> = ({
  value,
  onChange,
  onSubmit,
  stance,
  disabled = false,
  submitting = false,
  placeholder = 'Begin typing your argument on the sheet…',
  maxLength = 3000,
  wordCount,
  statusHint,
  soundProfile,
  volume,
  onSoundProfileChange,
  onVolumeChange,
  textareaRef: externalTextareaRef,
  secondaryAction,
}) => {
  const prefersReduced = Boolean(useReducedMotion());
  const palette = STANCE_PALETTES[stance];

  const deskRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const paperRef = useRef<HTMLDivElement | null>(null);
  const mirrorRef = useRef<HTMLDivElement | null>(null);
  const caretMarkerRef = useRef<HTMLSpanElement | null>(null);
  const internalTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const getTextarea = () =>
    externalTextareaRef?.current ?? internalTextareaRef.current;

  const setTextareaRef = useCallback(
    (node: HTMLTextAreaElement | null) => {
      internalTextareaRef.current = node;
      if (externalTextareaRef && 'current' in externalTextareaRef) {
        (
          externalTextareaRef as React.MutableRefObject<HTMLTextAreaElement | null>
        ).current = node;
      }
    },
    [externalTextareaRef],
  );

  const [focusDesk, setFocusDesk] = useState(false);
  const [soundOpen, setSoundOpen] = useState(false);
  const [feedingOut, setFeedingOut] = useState(false);
  const [caretIndex, setCaretIndex] = useState<number>(() => value.length);
  const [stageWidth, setStageWidth] = useState<number>(680);

  const isComposingRef = useRef(false);
  const carriageNormRef = useRef(0.32);
  const prevValueRef = useRef(value);
  const feedTimerRef = useRef<number | null>(null);
  const userTypingIntentRef = useRef(false);
  const soundMenuRef = useRef<HTMLDivElement | null>(null);
  // One-shot margin bell state per active line (resets on Enter or wrapping back)
  const marginBellRungRef = useRef(false);
  const lastLineTopRef = useRef(0);
  const pendingMarginCheckRef = useRef(false);

  const isDesktop = stageWidth >= 768;
  const keyboardInset = useVisualViewportInset(focusDesk || !isDesktop);
  const physics = useCaretPhysics(deskRef, prefersReduced);

  // Sync audio configuration (does not create AudioContext until first sound in non-muted mode)
  useEffect(() => {
    typewriterAudio.setConfig(soundProfile, volume);
  }, [soundProfile, volume]);

  // Observe stage width for responsive Desktop vs. Mobile glide math
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setStageWidth(w);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [focusDesk]);

  // Close sound popover on outside click
  useEffect(() => {
    if (!soundOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        soundMenuRef.current &&
        !soundMenuRef.current.contains(e.target as Node)
      ) {
        setSoundOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [soundOpen]);

  // Exit Focus Desk with Escape
  useEffect(() => {
    if (!focusDesk) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setFocusDesk(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusDesk]);

  // Keep caretIndex clamped to value.length independently so clamping never
  // cancels the paper feed-out timer.
  useEffect(() => {
    setCaretIndex((prevCaret) =>
      prevCaret > value.length ? value.length : prevCaret,
    );
  }, [value.length]);

  // Animate paper-feed-up reset when value clears right after submission,
  // and immediately show the sheet whenever the user types or pastes.
  useEffect(() => {
    const prev = prevValueRef.current;
    prevValueRef.current = value;
    const transition = resolvePaperFeedTransition(prev, value, prefersReduced);

    if (transition === 'show') {
      if (feedTimerRef.current !== null) {
        window.clearTimeout(feedTimerRef.current);
        feedTimerRef.current = null;
      }
      setFeedingOut(false);
      return;
    }

    if (transition === 'feed_out') {
      marginBellRungRef.current = false;
      setFeedingOut(true);
      if (feedTimerRef.current !== null) {
        window.clearTimeout(feedTimerRef.current);
      }
      feedTimerRef.current = window.setTimeout(() => {
        feedTimerRef.current = null;
        setFeedingOut(false);
      }, 320);
    }
  }, [value, prefersReduced]);

  // Clear any pending feed-out timer on unmount
  useEffect(() => {
    return () => {
      if (feedTimerRef.current !== null) {
        window.clearTimeout(feedTimerRef.current);
        feedTimerRef.current = null;
      }
    };
  }, []);

  // Keep textarea height synced to full text so vertical scrolling is driven by --paper-y
  useLayoutEffect(() => {
    const ta = getTextarea();
    const mirror = mirrorRef.current;
    if (!ta || !mirror) return;
    const minH = focusDesk ? 260 : 185;
    const contentH = Math.max(minH, mirror.scrollHeight + 48);
    ta.style.height = `${contentH}px`;
  }, [value, stageWidth, focusDesk]);

  // Measure mirrored caret (caretX, caretY) and drive critically-damped springs
  const recomputePhysics = useCallback(
    (snap = false) => {
      const stage = stageRef.current;
      const paper = paperRef.current;
      const marker = caretMarkerRef.current;
      if (!stage || !paper || !marker) return;

      const sWidth = stage.clientWidth;
      const sHeight = stage.clientHeight;
      if (sWidth <= 0 || sHeight <= 0) return;

      const paperBaseLeft = paper.offsetLeft;
      const caretX = marker.offsetLeft;
      const caretY = marker.offsetTop;

      // Track line width crossing ~78% for one-shot warm margin bell
      const horizontalPad = sWidth >= 640 ? 72 : 48; // px-9 (72px) vs px-6 (48px)
      const effectiveLineWidth = Math.max(180, paper.offsetWidth - horizontalPad);
      const lineProgress = Math.max(
        0,
        (caretX - horizontalPad * 0.5) / effectiveLineWidth,
      );

      const checkMargin = pendingMarginCheckRef.current;
      pendingMarginCheckRef.current = false;

      if (Math.abs(caretY - lastLineTopRef.current) > 8) {
        // Moved onto a new visual line (Enter or soft-wrap) -> reset margin bell
        lastLineTopRef.current = caretY;
        marginBellRungRef.current = false;
      } else if (lineProgress < 0.68) {
        // Backspaced back well before margin -> allow bell again when crossing 78%
        marginBellRungRef.current = false;
      } else if (
        !snap &&
        checkMargin &&
        lineProgress >= 0.78 &&
        !marginBellRungRef.current
      ) {
        marginBellRungRef.current = true;
        typewriterAudio.playMarginBell();
      }

      // Target baseline: ~68% down the paper stage, floating cleanly above the striker tip
      const baselineTargetY = Math.max(76, sHeight - (focusDesk ? 96 : 74));
      const desiredPaperY = Math.min(26, baselineTargetY - caretY - 22);

      if (sWidth >= 768) {
        // DESKTOP / WIDE TABLET:
        // Anchor striker pill near left-center (~32%); entire curved paper sheet glides left.
        const anchorX = Math.round(sWidth * 0.32);
        const desiredPaperX = anchorX - paperBaseLeft - caretX;
        // Clamp softly so sheet never drifts wildly off-stage
        const clampedPaperX = Math.max(
          -(paper.offsetWidth - 80),
          Math.min(anchorX - 24, desiredPaperX),
        );
        carriageNormRef.current = anchorX / sWidth;
        physics.setTargets(
          {
            paperX: clampedPaperX,
            paperY: desiredPaperY,
            carriageX: anchorX,
          },
          snap,
        );
      } else {
        // PHONE (< 768px):
        // Keep full line width comfortably readable inside screen (paperX = 0);
        // slide carriage pill & conical lamp beam across the rail under the active word.
        const rawCarriageX = paperBaseLeft + caretX;
        const clampedCarriageX = Math.max(
          30,
          Math.min(sWidth - 30, rawCarriageX),
        );
        carriageNormRef.current = clampedCarriageX / sWidth;
        physics.setTargets(
          {
            paperX: 0,
            paperY: desiredPaperY,
            carriageX: clampedCarriageX,
          },
          snap,
        );
      }
    },
    [focusDesk, physics],
  );

  useLayoutEffect(() => {
    recomputePhysics(false);
  }, [value, caretIndex, stageWidth, focusDesk, recomputePhysics]);

  const syncCaretFromTextarea = useCallback(() => {
    const ta = getTextarea();
    if (!ta) return;
    const pos = ta.selectionEnd ?? ta.value.length;
    setCaretIndex(pos);
  }, []);

  const triggerSubmit = useCallback(() => {
    if (!value.trim() || disabled || submitting) return;
    typewriterAudio.playPageFeed();
    physics.pulseStrike('feed');
    onSubmit();
  }, [value, disabled, submitting, physics, onSubmit]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      triggerSubmit();
      return;
    }

    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isComposingRef.current || e.nativeEvent.isComposing) return;

    userTypingIntentRef.current = true;
    const norm = carriageNormRef.current;
    const isRepeat = Boolean(e.repeat);

    if (e.key === 'Enter') {
      marginBellRungRef.current = false;
      typewriterAudio.playCarriageReturn();
      physics.pulseStrike('return');
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      typewriterAudio.playBackspace(norm, isRepeat);
      physics.pulseStrike('key');
    } else if (e.key === ' ') {
      pendingMarginCheckRef.current = true;
      typewriterAudio.playSpacebar(norm, isRepeat);
      physics.pulseStrike('key');
    } else if (e.key.length === 1) {
      pendingMarginCheckRef.current = true;
      typewriterAudio.playKeystroke(norm, isRepeat);
      physics.pulseStrike('key');
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const nextVal = e.target.value;
    const prevVal = value;
    const nextPos = e.target.selectionEnd ?? nextVal.length;

    // Mobile virtual keyboards often emit key='Unidentified' on keydown;
    // synthesize clean sound on actual text delta when not mid-IME-composition.
    if (!userTypingIntentRef.current && !isComposingRef.current) {
      const diff = nextVal.length - prevVal.length;
      const norm = carriageNormRef.current;
      if (diff === 1) {
        userTypingIntentRef.current = true;
        const added = nextVal[nextPos - 1] ?? '';
        if (added === '\n') {
          marginBellRungRef.current = false;
          typewriterAudio.playCarriageReturn();
          physics.pulseStrike('return');
        } else if (added === ' ') {
          pendingMarginCheckRef.current = true;
          typewriterAudio.playSpacebar(norm, false);
          physics.pulseStrike('key');
        } else {
          pendingMarginCheckRef.current = true;
          typewriterAudio.playKeystroke(norm, false);
          physics.pulseStrike('key');
        }
      } else if (diff < 0 && diff >= -2) {
        typewriterAudio.playBackspace(norm, false);
        physics.pulseStrike('key');
      } else if (diff > 1 && diff <= 16) {
        pendingMarginCheckRef.current = true;
        // Swipe-typed word commit on mobile
        typewriterAudio.playKeystroke(norm, false);
        physics.pulseStrike('key');
      }
    }
    userTypingIntentRef.current = false;

    setCaretIndex(nextPos);
    onChange(nextVal);
  };

  const handleCompositionStart = () => {
    isComposingRef.current = true;
  };

  const handleCompositionEnd = (
    e: React.CompositionEvent<HTMLTextAreaElement>,
  ) => {
    isComposingRef.current = false;
    const nextPos = e.currentTarget.selectionEnd ?? e.currentTarget.value.length;
    setCaretIndex(nextPos);
    if (e.data && e.data.length > 0) {
      pendingMarginCheckRef.current = true;
      typewriterAudio.playKeystroke(carriageNormRef.current, false);
      physics.pulseStrike('key');
    }
  };

  const cycleSoundProfile = () => {
    const next: TypewriterSoundProfile =
      soundProfile === 'classic'
        ? 'soft'
        : soundProfile === 'soft'
          ? 'muted'
          : 'classic';
    onSoundProfileChange(next);
    if (next !== 'muted') {
      typewriterAudio.playProfilePreview(next, volume);
    }
  };

  const safeCaret = Math.max(0, Math.min(caretIndex, value.length));
  const textBeforeCaret = value.slice(0, safeCaret);
  const textAfterCaret = value.slice(safeCaret);
  const canSend = Boolean(value.trim()) && !disabled && !submitting;

  const SoundIcon =
    soundProfile === 'muted' || volume <= 0.01
      ? VolumeX
      : soundProfile === 'soft'
        ? Volume1
        : Volume2;

  return (
    <div
      ref={deskRef}
      style={
        {
          '--paper-x': '0px',
          '--paper-y': '0px',
          '--carriage-x': '120px',
          '--lamp-pulse': '0',
          '--striker-y': '0px',
          paddingBottom: focusDesk && keyboardInset > 0 ? `${keyboardInset}px` : undefined,
        } as React.CSSProperties
      }
      className={
        focusDesk
          ? 'fixed inset-0 z-50 flex flex-col justify-between bg-[#090220]/96 backdrop-blur-xl transition-all'
          : 'relative overflow-hidden rounded-2xl border border-[#c4b5fd]/18 bg-[#0c0326] shadow-[0_24px_60px_-20px_rgba(5,1,20,0.95)]'
      }
    >
      {/* Top Minimal Desk Bar (Word Count, Sound Control, Focus Desk Expand) */}
      <div className="relative z-30 flex items-center justify-between gap-2 px-4 pt-3 pb-1.5">
        <div className="flex items-center gap-2">
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{
              backgroundColor: palette.accentHex,
              boxShadow: `0 0 10px ${palette.glowHex}`,
            }}
          />
          <span className="font-mono-code text-[10px] tracking-[0.2em] text-[#9589bd] uppercase">
            {submitting ? 'Opponent is reasoning…' : `${palette.label} · Desk`}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* Floating monospace word count */}
          <span
            className={`font-mono-code rounded-md px-2 py-0.5 text-[11px] transition ${
              focusDesk
                ? 'bg-[#261062]/90 text-white ring-1 ring-[#c4b5fd]/32'
                : 'bg-[#1d0857]/75 text-[#cdc5e8] ring-1 ring-[#c4b5fd]/16'
            }`}
          >
            {wordCount} {wordCount === 1 ? 'word' : 'words'}
          </span>

          {/* Sound Profile & Volume Popover */}
          <div ref={soundMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setSoundOpen((o) => !o)}
              aria-label={`Typewriter sound: ${soundProfile}`}
              title={`Sound: ${soundProfile} (click to adjust)`}
              className={`flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] transition cursor-pointer ${
                focusDesk
                  ? 'border-[#c4b5fd]/34 bg-[#261062]/90 text-[#f4f1fc] hover:border-[#c4b5fd]/55 hover:text-white'
                  : 'border-[#c4b5fd]/18 bg-[#1d0857]/75 text-[#cdc5e8] hover:border-[#c4b5fd]/38 hover:text-white'
              }`}
            >
              <SoundIcon className="h-3.5 w-3.5" />
              <span className="hidden capitalize sm:inline">{soundProfile}</span>
            </button>

            {soundOpen && (
              <div className="glass-modal absolute right-0 mt-2 w-56 rounded-xl p-3.5 text-left z-40">
                <div className="flex items-center justify-between">
                  <span className="font-mono-code text-[10px] tracking-wider text-[#9589bd] uppercase">
                    Mechanical Sound
                  </span>
                  <button
                    type="button"
                    onClick={cycleSoundProfile}
                    className="text-[11px] text-[#e879f9] hover:underline cursor-pointer"
                  >
                    Cycle
                  </button>
                </div>

                <div className="mt-2 grid grid-cols-3 gap-1 rounded-lg bg-[#0f0430]/75 p-1">
                  {(['classic', 'soft', 'muted'] as const).map((prof) => (
                    <button
                      key={prof}
                      type="button"
                      onClick={() => {
                        onSoundProfileChange(prof);
                        if (prof !== 'muted') {
                          typewriterAudio.playProfilePreview(prof, volume);
                        }
                      }}
                      className={`rounded-md py-1 text-[11px] font-medium capitalize transition cursor-pointer ${
                        soundProfile === prof
                          ? 'bg-white text-[#1d0857]'
                          : 'text-[#9589bd] hover:text-white'
                      }`}
                    >
                      {prof}
                    </button>
                  ))}
                </div>

                <div className="mt-3">
                  <div className="mb-1 flex items-center justify-between text-[11px] text-[#cdc5e8]">
                    <span>Volume</span>
                    <span className="font-mono-code">
                      {Math.round(volume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={volume}
                    disabled={soundProfile === 'muted'}
                    onChange={(e) => onVolumeChange(Number(e.target.value))}
                    className="w-full accent-[#a855f7] disabled:opacity-40 cursor-pointer"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Focus Desk Expand / Collapse */}
          <button
            type="button"
            onClick={() => setFocusDesk((f) => !f)}
            aria-label={focusDesk ? 'Exit Focus Desk' : 'Enter Focus Desk'}
            title={focusDesk ? 'Exit Focus Desk (Esc)' : 'Focus Desk'}
            className={`flex h-7 items-center justify-center gap-1 rounded-lg border transition cursor-pointer ${
              focusDesk
                ? 'border-[#c4b5fd]/40 bg-[#2c1570]/92 px-2.5 text-[11px] font-medium text-white hover:border-white/55 hover:bg-[#371c8a]'
                : 'w-7 border-[#c4b5fd]/18 bg-[#1d0857]/75 text-[#cdc5e8] hover:border-[#c4b5fd]/38 hover:text-white'
            }`}
          >
            {focusDesk ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" />
                <span>Exit</span>
              </>
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Curved Archival Paper Platen Stage */}
      <div
        ref={stageRef}
        onClick={() => {
          const ta = getTextarea();
          if (ta && !disabled && !submitting) ta.focus();
        }}
        className={`relative overflow-hidden select-text cursor-text ${
          focusDesk ? 'flex-1 min-h-[280px]' : 'h-[235px] sm:h-[265px]'
        }`}
        style={{
          background:
            'radial-gradient(ellipse 85% 75% at 50% 88%, rgba(29, 8, 87, 0.72) 0%, #0b0322 72%, #070118 100%)',
        }}
      >
        {/* Gliding Curved Archival Sheet */}
        <div
          ref={paperRef}
          className={`relative mx-auto will-change-transform ${
            isDesktop ? 'w-[640px]' : 'w-[calc(100%-24px)] max-w-[600px]'
          } ${
            feedingOut
              ? 'transition-[transform,opacity] duration-300 ease-out -translate-y-24 opacity-0'
              : ''
          }`}
          style={{
            transform: feedingOut
              ? undefined
              : 'translate3d(var(--paper-x, 0px), var(--paper-y, 0px), 0)',
          }}
        >
          {/* Rounded Archival Sheet Surface */}
          <div
            className="relative min-h-[260px] rounded-t-[26px] rounded-b-[4px] border border-[#f0e9df]/75 pb-12"
            style={{
              background:
                'linear-gradient(180deg, #d8d0c6 0%, #eae3d8 10%, #f4efe6 26%, #f8f4ec 72%, #efe8dd 100%)',
              boxShadow:
                '0 18px 42px rgba(7, 2, 24, 0.72), 0 4px 14px rgba(7, 2, 24, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.82), inset 0 -8px 20px rgba(72, 56, 44, 0.08)',
            }}
          >
            {/* Static SVG Paper Grain Texture (zero per-frame filter cost) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-t-[26px] opacity-[0.048] mix-blend-multiply"
              style={{
                backgroundImage: PAPER_GRAIN_DATA_URI,
                backgroundSize: '180px 180px',
              }}
            />

            {/* Top Curved Platen Shading Roll-off (clean cream curvature, no muddy brown edge) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-12 rounded-t-[26px]"
              style={{
                background:
                  'linear-gradient(180deg, rgba(29, 8, 87, 0.16) 0%, rgba(29, 8, 87, 0.04) 55%, transparent 100%)',
              }}
            />

            {/* Hidden Mirrored Caret Measurement Layer (exact typography & padding parity) */}
            <div
              ref={mirrorRef}
              aria-hidden="true"
              className="font-mono-code pointer-events-none invisible absolute inset-x-0 top-0 whitespace-pre-wrap break-words px-6 pt-12 pb-10 text-[16px] leading-[1.75] tracking-[-0.01em] sm:px-9 sm:text-[15.5px]"
            >
              <span>{textBeforeCaret}</span>
              <span
                ref={caretMarkerRef}
                className="inline-block h-[1em] w-0 align-baseline"
              >
                &#8203;
              </span>
              <span>{textAfterCaret || ' '}</span>
            </div>

            {/* Real Native OS-Keyboard <textarea> directly on the archival parchment */}
            <textarea
              ref={setTextareaRef}
              value={value}
              maxLength={maxLength}
              disabled={disabled || submitting}
              spellCheck
              autoCapitalize="sentences"
              autoCorrect="on"
              enterKeyHint="enter"
              onChange={handleChange}
              onKeyDown={handleKeyDown}
              onKeyUp={syncCaretFromTextarea}
              onClick={syncCaretFromTextarea}
              onSelect={syncCaretFromTextarea}
              onFocus={syncCaretFromTextarea}
              onCompositionStart={handleCompositionStart}
              onCompositionEnd={handleCompositionEnd}
              placeholder={placeholder}
              className="font-mono-code relative z-10 block w-full resize-none overflow-hidden bg-transparent px-6 pt-12 pb-10 text-[16px] leading-[1.75] tracking-[-0.01em] text-[#171326] caret-[#171326] placeholder:text-[#7c718a]/75 focus:outline-none disabled:opacity-65 sm:px-9 sm:text-[15.5px]"
            />
          </div>
        </div>

        {/* Gentle Indigo Atmospheric Shadow Over Outer Margins & Upper Platen */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10"
          style={{
            background:
              'linear-gradient(180deg, rgba(18, 5, 52, 0.38) 0%, rgba(18, 5, 52, 0.08) 28%, transparent 58%, rgba(15, 4, 44, 0.34) 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10"
          style={{
            background:
              'linear-gradient(90deg, rgba(16, 4, 48, 0.32) 0%, transparent 12%, transparent 88%, rgba(16, 4, 48, 0.32) 100%)',
          }}
        />

        {/* Soft Feathered Conical Spotlight Beam Fanning Upward From Striker Tip */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-0 z-20 will-change-transform"
          style={{
            transform:
              'translate3d(calc(var(--carriage-x, 120px) - 170px), 0, 0)',
            width: '340px',
            height: focusDesk ? '260px' : '215px',
          }}
        >
          <div
            className={`h-full w-full ${
              submitting && !prefersReduced ? 'animate-pulse' : ''
            }`}
            style={{
              opacity: prefersReduced
                ? 0.78
                : 'calc(0.74 + var(--lamp-pulse, 0) * 0.26)',
              clipPath: 'polygon(47.5% 100%, 52.5% 100%, 96% 0%, 4% 0%)',
              background: `radial-gradient(ellipse 68% 92% at 50% 100%, ${palette.coneInnerRgba} 0%, ${palette.coneMidRgba} 46%, rgba(255,255,255,0) 84%)`,
              mixBlendMode: 'screen',
            }}
          />
        </div>
      </div>

      {/* Horizontal Brushed-Metal Ruler Track & Sliding Stance Carriage Pill */}
      <div className="relative z-30 h-11 border-y border-[#c4b5fd]/18 bg-gradient-to-b from-[#231546] via-[#150b30] to-[#0d0522]">
        {/* Crisp Vertical Major/Minor Tick Marks */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-3 top-1/2 h-4 -translate-y-1/2 opacity-80"
          style={{
            backgroundImage: RULER_TICKS_DATA_URI,
            backgroundRepeat: 'repeat-x',
            backgroundPosition: 'left center',
          }}
        />

        {/* Sliding Striker Pill + Vertical I-Beam Hammer Pointer */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-0 will-change-transform"
          style={{
            transform:
              'translate3d(calc(var(--carriage-x, 120px) - 22px), calc(-50% + var(--striker-y, 0px)), 0)',
          }}
        >
          {/* Tiny vertical striker needle pointing directly at active baseline */}
          <div
            className="mx-auto -mt-3 mb-0.5 h-3 w-[2px] rounded-full"
            style={{
              background: `linear-gradient(180deg, #ffffff 0%, ${palette.glowHex} 100%)`,
              boxShadow: `0 0 8px ${palette.glowHex}`,
            }}
          />
          {/* Pill-shaped metallic carriage handle */}
          <div
            className="h-4 w-11 rounded-full border border-white/30"
            style={{
              background: palette.pillGradient,
              boxShadow: palette.pillShadow,
            }}
          />
        </div>
      </div>

      {/* Bottom Compact Action Strip */}
      <div className="relative z-30 flex flex-wrap items-center justify-between gap-2.5 bg-[#0e042a]/92 px-4 py-3">
        <div className="flex items-center gap-3 text-[11px] text-[#9589bd]">
          <span className="font-mono-code">
            {value.length}/{maxLength}
          </span>
          <span className="hidden sm:inline">
            {statusHint ?? 'Ctrl/⌘+Enter to send · Enter for carriage return'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {secondaryAction}
          <button
            type="button"
            disabled={!canSend}
            onClick={triggerSubmit}
            className={`inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer ${palette.buttonBgClass}`}
          >
            <Send className="h-3.5 w-3.5" />
            {submitting ? 'Reasoning…' : 'Send Argument'}
          </button>
        </div>
      </div>
    </div>
  );
};
