// =============================================================================
// src/lib/__tests__/geometry.test.ts — Concentric Border Radius Verification
// Tests exact reference points across all 3 rules (shared center, border width
// subtraction, floor at R/2, linear ramp 1.25R..2R, decoupled >= 2R, and
// ownRadius < R/2 continuity).
// =============================================================================

import { describe, expect, it } from 'vitest';
import {
  computeConcentricRadius,
  computePureConcentricRadius,
} from '../geometry.js';

describe('computePureConcentricRadius (Rules 1 & 2)', () => {
  it('subtracts both outer border width and padding cleanly', () => {
    expect(computePureConcentricRadius(12, 0, 4)).toBe(8);
    expect(computePureConcentricRadius(12, 1, 4)).toBe(7);
    expect(computePureConcentricRadius(12, 1, 7)).toBe(4);
    expect(computePureConcentricRadius(12, 1, 15)).toBe(0);
  });
});

describe('computeConcentricRadius (Rules 1, 2 & 3)', () => {
  it('matches all reference points for R=12 across concentric, floor, ramp, and own zones', () => {
    // Concentric zone (0 <= d <= R/2 = 6)
    expect(computeConcentricRadius(12, 0, 4)).toBe(8);
    expect(computeConcentricRadius(12, 0, 6)).toBe(6);
    expect(computeConcentricRadius(12, 1, 4)).toBe(7);

    // Floor zone (R/2 = 6 < d <= 1.25R = 15) -> held at R/2 = 6
    expect(computeConcentricRadius(12, 1, 7)).toBe(6); // d = 8
    expect(computeConcentricRadius(12, 1, 11)).toBe(6); // d = 12
    expect(computeConcentricRadius(12, 1, 14)).toBe(6); // d = 15 (elbow)

    // Ramp zone (15 < d < 24) -> linear interpolation from 6 to 12
    expect(computeConcentricRadius(12, 1, 22)).toBe(11); // d = 23 -> 11.33 -> 11

    // Decoupled zone (d >= 2R = 24) -> R_own = 12
    expect(computeConcentricRadius(12, 1, 23)).toBe(12); // d = 24
    expect(computeConcentricRadius(12, 1, 30)).toBe(12); // d = 31
  });

  it('respects custom ownRadius in both concentric and ramp/decoupled zones', () => {
    // d = 5 <= 10 -> strictly concentric (20 - 5 = 15)
    expect(computeConcentricRadius(20, 1, 4, 16)).toBe(15);
    // d = 17, R=16 (8 < 17 <= 20) -> floor at R/2 = 8
    expect(computeConcentricRadius(16, 1, 16, 12)).toBe(8);
    // d = 25, R=16 (20 < 25 < 32) -> 8 + (5/12)*(12-8) = 9.67 -> 10
    expect(computeConcentricRadius(16, 1, 24, 12)).toBe(10);
  });

  it('handles ownRadius < R/2 cleanly without spiking above R/2 or jumping discontinuously', () => {
    // R = 20 (half = 10, elbow = 25, far = 40), ownRadius = 6
    expect(computeConcentricRadius(20, 1, 12, 6)).toBe(10); // d = 13 (floor = 10)
    expect(computeConcentricRadius(20, 1, 24, 6)).toBe(10); // d = 25 (elbow = 10)
    expect(computeConcentricRadius(20, 1, 29, 6)).toBe(9); // d = 30 -> 8.67 -> 9
    expect(computeConcentricRadius(20, 1, 39, 6)).toBe(6); // d = 40 (far = own = 6)
    expect(computeConcentricRadius(20, 1, 50, 6)).toBe(6); // d = 51 (stays at own = 6)
  });

  it('guards zero and negative inputs safely', () => {
    expect(computeConcentricRadius(0, 1, 4)).toBe(0);
    expect(computeConcentricRadius(-8, 1, 4)).toBe(0);
  });
});
