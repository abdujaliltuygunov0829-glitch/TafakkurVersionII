// =============================================================================
// src/visuals/typewriter/useVisualViewportInset.ts
// Tracks `window.visualViewport` (`resize` + `scroll`, rAF-coalesced) so
// mobile virtual keyboards on iOS Safari & Android Chrome cleanly elevate
// the active Focus Desk / Typewriter composer and recover on blur.
// =============================================================================

import { useEffect, useState } from 'react';

export function useVisualViewportInset(enabled: boolean): number {
  const [insetPx, setInsetPx] = useState(0);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      setInsetPx(0);
      return;
    }

    const vv = window.visualViewport;
    if (!vv) {
      setInsetPx(0);
      return;
    }

    let rafId = 0;

    const measure = () => {
      rafId = 0;
      const layoutHeight = window.innerHeight;
      const rawInset = Math.round(layoutHeight - vv.height - vv.offsetTop);
      // Ignore small mobile browser toolbar shifts (< 70px) and clamp cleanly
      const next = rawInset > 70 ? Math.min(rawInset, Math.round(layoutHeight * 0.65)) : 0;
      setInsetPx((prev) => (prev === next ? prev : next));
    };

    const schedule = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(measure);
    };

    const onFocusOut = () => {
      // Recover cleanly after iOS Safari keyboard dismiss animation
      window.setTimeout(schedule, 120);
    };

    measure();
    vv.addEventListener('resize', schedule);
    vv.addEventListener('scroll', schedule);
    window.addEventListener('focusout', onFocusOut);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      vv.removeEventListener('resize', schedule);
      vv.removeEventListener('scroll', schedule);
      window.removeEventListener('focusout', onFocusOut);
    };
  }, [enabled]);

  return insetPx;
}
