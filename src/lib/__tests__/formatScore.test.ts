import { describe, expect, it } from 'vitest';
import { en } from '../../i18n/en.js';
import { uzCyrl } from '../../i18n/uzCyrl.js';
import { uzLatn } from '../../i18n/uzLatn.js';
import {
  formatDimensionScore,
  stripRedundantBandPrefix,
} from '../formatScore.js';

describe('formatDimensionScore', () => {
  it('formats whole numbers and near-integers without trailing .0', () => {
    expect(formatDimensionScore(4)).toBe('4');
    expect(formatDimensionScore(4.0)).toBe('4');
    expect(formatDimensionScore(3.02)).toBe('3');
    expect(formatDimensionScore(2.98)).toBe('3');
    expect(formatDimensionScore(0)).toBe('0');
  });

  it('preserves one decimal place for genuine fractional averages', () => {
    expect(formatDimensionScore(3.5)).toBe('3.5');
    expect(formatDimensionScore(2.74)).toBe('2.7');
    expect(formatDimensionScore(3.26)).toBe('3.3');
  });
});

describe('stripRedundantBandPrefix & achievement pluralization', () => {
  it('strips redundant Exemplary/Sharp X/4 prefixes without hurting normal colons', () => {
    expect(
      stripRedundantBandPrefix('Exemplary 4/4: Clear thesis throughout.'),
    ).toBe('Clear thesis throughout.');
    expect(
      stripRedundantBandPrefix('Sharp 3.5/4: Grounded in real mechanisms.'),
    ).toBe('Grounded in real mechanisms.');
    const normal = 'Key trade-off: speed versus depth.';
    expect(stripRedundantBandPrefix(normal)).toBe(normal);
  });

  it('pluralizes unlocked achievements cleanly across locales', () => {
    expect(en.report.achievementsUnlocked(1)).toBe('1 achievement unlocked');
    expect(en.report.achievementsUnlocked(2)).toBe('2 achievements unlocked');
    expect(uzLatn.report.achievementsUnlocked(1)).toBe('1 ta yutuq ochildi');
    expect(uzLatn.report.achievementsUnlocked(3)).toBe('3 ta yutuq ochildi');
    expect(uzCyrl.report.achievementsUnlocked(2)).toBe('2 та ютуқ очилди');
  });
});
