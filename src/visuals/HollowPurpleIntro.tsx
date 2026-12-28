// =============================================================================
// src/visuals/HollowPurpleIntro.tsx
// Full-viewport ~4.85s GPU WebGL2/WebGL1 volumetric plasma "Hollow Purple"
// entry experience driven by a single monotonic `requestAnimationFrame` clock.
//
// Zero Canvas 2D geometric shapes, zero setTimeout phase jumps, and zero hard
// unmount cuts: the overlay dissolves smoothly (opacity 1 -> 0 over 0.90s, or
// 0.42s on user skip) while the app underneath breathes into focus, unmounting
// and disposing WebGL resources ONLY after opacity reaches 0.
// =============================================================================

import { useReducedMotion } from 'motion/react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  createHollowPurpleRenderer,
  type HollowPurpleRenderer,
} from './hollowPurpleShader.js';

export const INTRO_STORAGE_KEY = 'tafakkur_intro_seen';

const DISSOLVE_START_SEC = 3.95;
const DISSOLVE_DURATION_SEC = 0.9; // 3.95s -> 4.85s
const SKIP_FADE_DURATION_SEC = 0.42;

export interface HollowPurpleIntroProps {
  /** Incrementing this counter replays the intro cleanly from t = 0. */
  replayToken?: number;
  /** Signals whether the intro is still fully covering the viewport (false once dissolve begins). */
  onRevealChange?: (covering: boolean) => void;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Matches cubic-bezier(0.22, 1, 0.36, 1) silky deceleration */
function easeOutQuintic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3.6);
}

export const HollowPurpleIntro: React.FC<HollowPurpleIntroProps> = ({
  replayToken = 0,
  onRevealChange,
}) => {
  const prefersReduced = useReducedMotion();

  const [mounted, setMounted] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return false;
    }
    try {
      return window.sessionStorage.getItem(INTRO_STORAGE_KEY) !== '1';
    } catch {
      return false;
    }
  });

  const [webglFallback, setWebglFallback] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const wordmarkWrapRef = useRef<HTMLDivElement | null>(null);
  const dotRef = useRef<HTMLSpanElement | null>(null);
  const forLabelRef = useRef<HTMLSpanElement | null>(null);
  const againstLabelRef = useRef<HTMLSpanElement | null>(null);
  const hintRef = useRef<HTMLSpanElement | null>(null);

  // Ref for smooth skip trigger inside the monotonic rAF loop
  const skipRequestedAtRef = useRef<number | null>(null);
  const elapsedRef = useRef<number>(0);

  const markSeen = useCallback(() => {
    try {
      window.sessionStorage.setItem(INTRO_STORAGE_KEY, '1');
    } catch {
      // Ignore restricted storage contexts
    }
  }, []);

  const requestSmoothSkip = useCallback(() => {
    if (skipRequestedAtRef.current === null) {
      skipRequestedAtRef.current = elapsedRef.current;
      markSeen();
      onRevealChange?.(false);
    }
  }, [markSeen, onRevealChange]);

  // Replay trigger (double-click header logo)
  useEffect(() => {
    if (replayToken > 0 && !prefersReduced) {
      skipRequestedAtRef.current = null;
      elapsedRef.current = 0;
      setWebglFallback(false);
      setMounted(true);
    }
  }, [replayToken, prefersReduced]);

  // Instant skip if prefers-reduced-motion becomes active
  useEffect(() => {
    if (prefersReduced && mounted) {
      markSeen();
      onRevealChange?.(false);
      setMounted(false);
    }
  }, [prefersReduced, mounted, markSeen, onRevealChange]);

  // Keyboard skip listeners (smooth fade-out, never a hard cut)
  useEffect(() => {
    if (!mounted) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        requestSmoothSkip();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mounted, requestSmoothSkip]);

  // Single monotonic requestAnimationFrame clock driving WebGL shader + DOM layers + smooth unmount
  useEffect(() => {
    if (!mounted || prefersReduced) return;

    const canvas = canvasRef.current;
    let renderer: HollowPurpleRenderer | null = null;
    let disposed = false;

    const handleResize = () => {
      if (!renderer) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.resize(window.innerWidth, window.innerHeight, dpr);
    };
    window.addEventListener('resize', handleResize);

    skipRequestedAtRef.current = null;
    elapsedRef.current = 0;
    let revealNotified = false;
    onRevealChange?.(true);

    if (overlayRef.current) {
      overlayRef.current.style.opacity = '1';
      overlayRef.current.style.pointerEvents = 'auto';
    }

    let rafId = 0;
    let prevNow = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(Math.max((now - prevNow) / 1000, 0), 0.05);
      prevNow = now;
      elapsedRef.current += dt;
      const t = elapsedRef.current;

      // Compute smooth dissolve progress (natural Act V OR smooth user skip)
      const naturalDissolve =
        t > DISSOLVE_START_SEC
          ? easeOutQuintic((t - DISSOLVE_START_SEC) / DISSOLVE_DURATION_SEC)
          : 0;

      const skipDissolve =
        skipRequestedAtRef.current !== null
          ? easeOutQuintic(
              (t - skipRequestedAtRef.current) / SKIP_FADE_DURATION_SEC,
            )
          : 0;

      const dissolve = Math.max(naturalDissolve, skipDissolve);

      // Trigger simultaneous app-underneath reveal at 3.95s (or immediately on skip)
      if (!revealNotified && (t >= DISSOLVE_START_SEC || skipRequestedAtRef.current !== null)) {
        revealNotified = true;
        markSeen();
        onRevealChange?.(false);
      }

      // 1. Render per-pixel GLSL volumetric plasma shader
      if (renderer) {
        renderer.render(t, dissolve);
      }

      // 2. Drive overlay cross-dissolve directly via GPU opacity + subtle lift
      const overlay = overlayRef.current;
      if (overlay) {
        const overlayOpacity = Math.max(0, 1 - dissolve);
        overlay.style.opacity = overlayOpacity.toFixed(4);
        overlay.style.pointerEvents = dissolve > 0.35 ? 'none' : 'auto';
      }

      // 3. Drive massive Fraunces `tafakkur` wordmark smoothly from the same clock
      const wordmark = wordmarkWrapRef.current;
      if (wordmark) {
        const emerge = smoothstep(0.05, 0.95, t);
        const pinchIn = smoothstep(2.55, 2.95, t) * (1 - smoothstep(2.96, 3.22, t));
        const bloomPunch = smoothstep(2.94, 3.12, t) * (1 - smoothstep(3.14, 3.65, t));

        const blurPx = (1 - emerge) * 8 + dissolve * 2.5;
        const scale =
          0.96 + 0.04 * emerge - 0.022 * pinchIn + 0.032 * bloomPunch + 0.022 * dissolve;
        const opacity = (0.22 + 0.78 * emerge) * (1 - dissolve);
        const trackingEm = -0.03 + (1 - emerge) * 0.05;

        wordmark.style.opacity = opacity.toFixed(4);
        wordmark.style.transform = `scale(${scale.toFixed(4)})`;
        wordmark.style.filter = `blur(${blurPx.toFixed(2)}px)`;
        wordmark.style.letterSpacing = `${trackingEm.toFixed(4)}em`;
      }

      // 4. Fused Hollow Purple signature dot igniting at Act IV (3.0s)
      const dot = dotRef.current;
      if (dot) {
        const ignite = smoothstep(2.96, 3.3, t);
        const overshoot = smoothstep(2.96, 3.12, t) * (1 - smoothstep(3.12, 3.38, t));
        const dotScale = ignite * (1 + 0.35 * overshoot) * (1 - 0.15 * dissolve);
        const dotOpacity = ignite * (1 - dissolve);
        dot.style.opacity = dotOpacity.toFixed(4);
        dot.style.transform = `translateY(5px) scale(${dotScale.toFixed(4)})`;
      }

      // 5. Whispered FOR / AGAINST micro-labels (1.05s -> 2.25s, gone cleanly before pinch)
      const labelIn = smoothstep(1.05, 1.42, t);
      const labelOut = 1 - smoothstep(1.88, 2.28, t);
      const labelAlpha = labelIn * labelOut * 0.78 * (1 - dissolve);
      const driftPx = (1 - labelIn) * 26 - smoothstep(1.65, 2.28, t) * 34;

      if (forLabelRef.current) {
        forLabelRef.current.style.opacity = labelAlpha.toFixed(4);
        forLabelRef.current.style.transform = `translate3d(${(-driftPx).toFixed(1)}px, 0, 0)`;
      }
      if (againstLabelRef.current) {
        againstLabelRef.current.style.opacity = labelAlpha.toFixed(4);
        againstLabelRef.current.style.transform = `translate3d(${driftPx.toFixed(1)}px, 0, 0)`;
      }

      // 6. Subtle skip hint
      if (hintRef.current) {
        const hintAlpha = smoothstep(0.4, 0.9, t) * 0.52 * (1 - dissolve * 1.4);
        hintRef.current.style.opacity = Math.max(0, hintAlpha).toFixed(4);
      }

      // Unmount ONLY AFTER overlay opacity has smoothly reached 0
      if (dissolve >= 0.999) {
        markSeen();
        onRevealChange?.(false);
        setMounted(false);
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    // Paint frame 0 (indigo gradient + emerging wordmark) before compiling WebGL shader
    rafId = window.requestAnimationFrame(() => {
      if (disposed) return;
      if (canvas) {
        renderer = createHollowPurpleRenderer(canvas);
        if (renderer) {
          handleResize();
          renderer.render(0, 0);
        } else {
          setWebglFallback(true);
        }
      }
      prevNow = performance.now();
      rafId = window.requestAnimationFrame(tick);
    });

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      renderer?.dispose();
    };
  }, [mounted, replayToken, prefersReduced, markSeen, onRevealChange]);

  if (!mounted) return null;

  return (
    <div
      ref={overlayRef}
      role="dialog"
      aria-label="Tafakkur Hollow Purple brand intro"
      onClick={requestSmoothSkip}
      className="fixed inset-0 z-[100] flex cursor-pointer items-center justify-center overflow-hidden select-none will-change-[opacity]"
      style={{
        opacity: 1,
        background:
          'radial-gradient(ellipse 68% 62% at 50% 48%, rgba(76,29,149,0.28) 0%, #140440 48%, #050112 100%)',
      }}
    >
      {/* Full-viewport WebGL2/WebGL1 GLSL Volumetric Plasma Canvas */}
      {!webglFallback ? (
        <canvas
          key={`hp-webgl-${replayToken}`}
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 block h-full w-full"
        />
      ) : (
        /* Lightweight CSS atmospheric fallback if WebGL context is unavailable */
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0"
          style={{
            background:
              'radial-gradient(ellipse 68% 62% at 50% 48%, rgba(147,51,234,0.42) 0%, #1d0857 52%, #050112 100%)',
          }}
        />
      )}

      {/* Faint wide-tracked stance micro-labels (FOR left / AGAINST right) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-1/2 z-10 mx-auto flex max-w-5xl -translate-y-1/2 items-center justify-between px-8 sm:px-16"
      >
        <span
          ref={forLabelRef}
          style={{ opacity: 0 }}
          className="font-mono-code text-[11px] font-medium tracking-[0.42em] text-[#bae6fd] uppercase drop-shadow-[0_0_14px_rgba(47,123,255,0.75)] will-change-transform"
        >
          FOR
        </span>
        <span
          ref={againstLabelRef}
          style={{ opacity: 0 }}
          className="font-mono-code text-[11px] font-medium tracking-[0.42em] text-[#fecdd3] uppercase drop-shadow-[0_0_14px_rgba(239,35,60,0.75)] will-change-transform"
        >
          AGAINST
        </span>
      </div>

      {/* Massive Editorial Fraunces `tafakkur` Wordmark */}
      <div
        ref={wordmarkWrapRef}
        style={{ opacity: 0.22, filter: 'blur(8px)', transform: 'scale(0.96)' }}
        className="relative z-20 flex items-center justify-center gap-3 px-4 sm:gap-5 will-change-[transform,opacity,filter]"
      >
        <span
          ref={dotRef}
          aria-hidden="true"
          style={{
            opacity: 0,
            background:
              'radial-gradient(circle at 40% 38%, #fae8ff 0%, #d946ef 45%, #9333ea 78%, #4c1d95 100%)',
            boxShadow:
              '-3px 0 14px rgba(47,123,255,0.65), 3px 0 14px rgba(239,35,60,0.65), 0 0 28px rgba(168,85,247,0.9)',
          }}
          className="inline-block h-4 w-4 shrink-0 rounded-full sm:h-6 sm:w-6 will-change-transform"
        />

        <span
          className="font-wordmark font-extrabold leading-none text-white"
          style={{
            fontSize: 'clamp(3rem, 10vw, 8.2rem)',
            textShadow:
              '0 0 26px rgba(250, 232, 255, 0.25), 0 0 70px rgba(147, 51, 234, 0.38)',
          }}
        >
          tafakkur
        </span>
      </div>

      {/* Subtle skip hint */}
      <span
        ref={hintRef}
        style={{ opacity: 0 }}
        className="font-mono-code pointer-events-none absolute bottom-7 z-20 text-[11px] tracking-[0.22em] text-[#cdc5e8] uppercase"
      >
        Click or press Esc to skip
      </span>
    </div>
  );
};
