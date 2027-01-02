// =============================================================================
// src/lib/geometry.ts — Concentric Border Radius System
// Implements the 3 geometric rules for nested rounded containers:
//   1. Shared center (strict concentricity): R_inner = R - d when 0 <= d <= R/2
//   2. Border width subtraction: d = outerBorder + padding (CSS measures radius
//      from the outer edge of the border)
//   3. Large-gap floor & ramp:
//      - R/2 < d <= 1.25*R     -> floor at R/2 (never collapses to sharp square)
//      - 1.25*R < d < 2*R      -> linear ramp from R/2 toward R_own
//      - d >= 2*R              -> child's standalone R_own
// Intentional circles/pills (rounded-full / 9999px) are exempt.
// =============================================================================

/**
 * Pure Step 1 + Step 2 concentric subtraction (`R - b - p`), clamped at `0`.
 * Useful for tight nested controls where `d <= R / 2`.
 */
export function computePureConcentricRadius(
  outerRadius: number,
  outerBorder: number,
  padding: number,
): number {
  const r = Math.max(0, outerRadius);
  const d = Math.max(0, outerBorder) + Math.max(0, padding);
  return Math.max(0, Math.round(r - d));
}

/**
 * Full 3-rule Concentric Border Radius calculation (px), rounded cleanly to
 * integer pixels (`>= 0`).
 *
 * @param outerRadius Outer container border-radius in px (`R`).
 * @param outerBorder Outer container border-width in px (`b`).
 * @param padding     Gap from outer border inner edge to child outer edge (`p`).
 * @param ownRadius   Child's standalone radius in px (`R_own`, defaults to `R`).
 */
export function computeConcentricRadius(
  outerRadius: number,
  outerBorder: number,
  padding: number,
  ownRadius?: number,
): number {
  const r = Math.max(0, outerRadius);
  if (r === 0) return 0;

  const b = Math.max(0, outerBorder);
  const p = Math.max(0, padding);
  const d = b + p;
  const own = Math.max(0, ownRadius ?? r);

  const half = r / 2;
  const elbow = 1.25 * r;
  const far = 2 * r;

  let raw: number;
  if (d <= half) {
    // Rule 1 & 2: strictly concentric shared circle center
    raw = Math.max(0, r - d);
  } else if (d <= elbow) {
    // Rule 3 (floor): hold at R / 2 so corners stay harmonious
    raw = half;
  } else if (d < far) {
    // Rule 3 (ramp): smoothly interpolate from R / 2 toward R_own
    const t = (d - elbow) / (0.75 * r);
    raw = half + t * (own - half);
    if (own < half) {
      raw = Math.min(half, Math.max(own, raw));
    }
  } else {
    // Rule 3 (decoupled): far enough from outer corner to use own radius
    raw = own;
  }

  return Math.max(0, Math.round(raw));
}
