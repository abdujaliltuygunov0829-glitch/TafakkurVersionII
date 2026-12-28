// =============================================================================
// src/visuals/typewriter/useCaretPhysics.ts
// Critically-damped `requestAnimationFrame` spring engine updating CSS custom
// properties (`--paper-x`, `--paper-y`, `--carriage-x`, `--lamp-pulse`,
// `--striker-y`) directly on DOM refs — zero React re-renders per keystroke
// and 0% CPU when settled.
// =============================================================================

import { useCallback, useEffect, useRef, type RefObject } from 'react';

export interface CaretPhysicsTargets {
  readonly paperX: number;
  readonly paperY: number;
  readonly carriageX: number;
}

interface SpringChannel {
  pos: number;
  vel: number;
  target: number;
  stiffness: number;
  damping: number;
}

function stepSpring(ch: SpringChannel, dt: number): boolean {
  const force = (ch.target - ch.pos) * ch.stiffness;
  const damper = -ch.vel * ch.damping;
  const accel = force + damper;
  ch.vel += accel * dt;
  ch.pos += ch.vel * dt;

  const settled =
    Math.abs(ch.target - ch.pos) < 0.06 && Math.abs(ch.vel) < 0.06;
  if (settled) {
    ch.pos = ch.target;
    ch.vel = 0;
  }
  return !settled;
}

export interface CaretPhysicsControls {
  readonly setTargets: (targets: CaretPhysicsTargets, snap?: boolean) => void;
  readonly pulseStrike: (kind?: 'key' | 'return' | 'feed') => void;
}

export function useCaretPhysics(
  hostRef: RefObject<HTMLElement | null>,
  reducedMotion: boolean,
): CaretPhysicsControls {
  const rafIdRef = useRef<number>(0);
  const lastTimeRef = useRef<number>(0);

  // Critically damped springs tuned for tactile typewriter inertia
  const paperXRef = useRef<SpringChannel>({
    pos: 0,
    vel: 0,
    target: 0,
    stiffness: 230,
    damping: 29,
  });
  const paperYRef = useRef<SpringChannel>({
    pos: 0,
    vel: 0,
    target: 0,
    stiffness: 210,
    damping: 28,
  });
  const carriageXRef = useRef<SpringChannel>({
    pos: 0,
    vel: 0,
    target: 0,
    stiffness: 280,
    damping: 32,
  });

  // Short decay impulses for lamp flash + 1px striker dip
  const lampPulseRef = useRef<number>(0);
  const strikerYRef = useRef<number>(0);

  const writeCssVars = useCallback(() => {
    const el = hostRef.current;
    if (!el) return;
    el.style.setProperty('--paper-x', `${paperXRef.current.pos.toFixed(2)}px`);
    el.style.setProperty('--paper-y', `${paperYRef.current.pos.toFixed(2)}px`);
    el.style.setProperty(
      '--carriage-x',
      `${carriageXRef.current.pos.toFixed(2)}px`,
    );
    el.style.setProperty('--lamp-pulse', lampPulseRef.current.toFixed(3));
    el.style.setProperty('--striker-y', `${strikerYRef.current.toFixed(2)}px`);
  }, [hostRef]);

  const startLoop = useCallback(() => {
    if (rafIdRef.current !== 0 || typeof window === 'undefined') return;
    lastTimeRef.current = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(Math.max((now - lastTimeRef.current) / 1000, 0.001), 0.04);
      lastTimeRef.current = now;

      let active = false;
      if (stepSpring(paperXRef.current, dt)) active = true;
      if (stepSpring(paperYRef.current, dt)) active = true;
      if (stepSpring(carriageXRef.current, dt)) active = true;

      if (lampPulseRef.current > 0.005) {
        lampPulseRef.current *= Math.exp(-16 * dt);
        if (lampPulseRef.current < 0.005) lampPulseRef.current = 0;
        else active = true;
      }

      if (Math.abs(strikerYRef.current) > 0.02) {
        strikerYRef.current *= Math.exp(-28 * dt);
        if (Math.abs(strikerYRef.current) < 0.02) strikerYRef.current = 0;
        else active = true;
      }

      writeCssVars();

      if (active) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      } else {
        rafIdRef.current = 0;
      }
    };

    rafIdRef.current = window.requestAnimationFrame(tick);
  }, [writeCssVars]);

  const setTargets = useCallback(
    (targets: CaretPhysicsTargets, snap = false) => {
      paperXRef.current.target = targets.paperX;
      paperYRef.current.target = targets.paperY;
      carriageXRef.current.target = targets.carriageX;

      if (reducedMotion || snap) {
        paperXRef.current.pos = targets.paperX;
        paperXRef.current.vel = 0;
        paperYRef.current.pos = targets.paperY;
        paperYRef.current.vel = 0;
        carriageXRef.current.pos = targets.carriageX;
        carriageXRef.current.vel = 0;
        lampPulseRef.current = 0;
        strikerYRef.current = 0;
        writeCssVars();
        return;
      }

      startLoop();
    },
    [reducedMotion, startLoop, writeCssVars],
  );

  const pulseStrike = useCallback(
    (kind: 'key' | 'return' | 'feed' = 'key') => {
      if (reducedMotion) return;
      if (kind === 'return') {
        lampPulseRef.current = 1.0;
        strikerYRef.current = 1.8;
        // Subtle rightward settle kick
        paperXRef.current.vel += 42;
      } else if (kind === 'feed') {
        lampPulseRef.current = 0.85;
        strikerYRef.current = 1.4;
      } else {
        lampPulseRef.current = Math.min(1, lampPulseRef.current + 0.72);
        strikerYRef.current = 1.35;
      }
      startLoop();
    },
    [reducedMotion, startLoop],
  );

  useEffect(() => {
    writeCssVars();
    return () => {
      if (rafIdRef.current !== 0 && typeof window !== 'undefined') {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
    };
  }, [writeCssVars]);

  return { setTargets, pulseStrike };
}
