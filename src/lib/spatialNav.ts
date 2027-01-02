// =============================================================================
// src/lib/spatialNav.ts — Spatial Motion Presets, Geometry & Target Lookup
// Implements the 3 Glide spatial principles cleanly:
//   1. The card becomes the page.
//   2. Back goes back.
//   3. Menus start at their button.
// =============================================================================

export const SPATIAL_MORPH_EASE = [0.22, 1, 0.36, 1] as const;
export const ORIGIN_MENU_EASE = [0.2, 0.9, 0.25, 1] as const;

export const SPATIAL_DURATIONS = {
  forwardSec: 0.32,
  backSec: 0.28,
  menuOpenSec: 0.21,
  menuCloseSec: 0.16,
  reducedSec: 0.001,
} as const;

export const PILL_TRANSITION = {
  type: 'spring' as const,
  stiffness: 430,
  damping: 34,
  mass: 0.78,
};

export interface SpatialRect {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

export interface SpatialCardStyle {
  readonly borderRadius: string;
  readonly bgColor: string;
  readonly borderColor: string;
}

export interface SpatialHistoryEntry {
  readonly spatialId: string;
  readonly sourceRoute: string;
  readonly destRoute: string;
  readonly title?: string;
}

export interface ActiveMorphOverlay {
  readonly key: number;
  readonly spatialId: string;
  readonly direction: 'forward' | 'back';
  readonly fromRect: SpatialRect;
  readonly toRect: SpatialRect;
  readonly fromRadius: string;
  readonly toRadius: string;
  readonly bgColor: string;
  readonly borderColor: string;
  readonly title?: string;
}

export function getViewportRect(): SpatialRect {
  if (typeof window === 'undefined') {
    return { top: 0, left: 0, width: 1280, height: 800 };
  }
  return {
    top: 0,
    left: 0,
    width: window.innerWidth,
    height: window.innerHeight,
  };
}

function isTransparentColor(color: string | null | undefined): boolean {
  if (!color) return true;
  const c = color.trim().toLowerCase();
  return c === 'transparent' || c === 'rgba(0, 0, 0, 0)' || c === 'rgba(0,0,0,0)';
}

export function captureElementGeometry(el: HTMLElement): {
  readonly rect: SpatialRect;
  readonly style: SpatialCardStyle;
} {
  const r = el.getBoundingClientRect();
  const cs = window.getComputedStyle(el);
  const bg = isTransparentColor(cs.backgroundColor)
    ? '#241063'
    : cs.backgroundColor;
  const border = isTransparentColor(cs.borderTopColor)
    ? 'rgba(243, 238, 230, 0.22)'
    : cs.borderTopColor;
  const radius = cs.borderRadius && cs.borderRadius !== '0px'
    ? cs.borderRadius
    : '6px';

  return {
    rect: {
      top: r.top,
      left: r.left,
      width: Math.max(24, r.width),
      height: Math.max(24, r.height),
    },
    style: {
      borderRadius: radius,
      bgColor: bg,
      borderColor: border,
    },
  };
}

function escapeAttrValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function findVisibleSpatialElement(spatialId: string): HTMLElement | null {
  if (typeof document === 'undefined' || !spatialId) return null;
  const el = document.querySelector<HTMLElement>(
    `[data-spatial-id="${escapeAttrValue(spatialId)}"]`,
  );
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  const vh = window.innerHeight;
  const vw = window.innerWidth;
  // Require at least partial intersection with viewport so Back never flies off-screen
  const inView = r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
  return inView ? el : null;
}

/**
 * Triggers a quiet 1-pulse ring highlight on the card that a Back morph landed on.
 */
export function pulseSpatialArrival(el: HTMLElement | null): void {
  if (!el) return;
  el.classList.remove('spatial-arrival-pulse');
  // Force reflow so rapid repeat returns still replay cleanly
  void el.offsetWidth;
  el.classList.add('spatial-arrival-pulse');
  const cleanup = () => {
    el.classList.remove('spatial-arrival-pulse');
  };
  el.addEventListener('animationend', cleanup, { once: true });
  window.setTimeout(cleanup, 600);
}
