import { describe, expect, it } from 'vitest';
import { resolvePaperFeedTransition } from '../paperFeedState.js';

describe('resolvePaperFeedTransition', () => {
  it('triggers one-shot feed_out only when non-empty draft clears to empty', () => {
    expect(resolvePaperFeedTransition('My opening argument.', '', false)).toBe(
      'feed_out',
    );
    expect(resolvePaperFeedTransition('My opening argument.', '', true)).toBe(
      'show',
    );
  });

  it('returns show whenever text is typed or pasted (never leaves paper hidden)', () => {
    expect(resolvePaperFeedTransition('', 'a', false)).toBe('show');
    expect(
      resolvePaperFeedTransition('', 'Long pasted 200-word argument...', false),
    ).toBe('show');
    expect(resolvePaperFeedTransition('abc', 'abcd', false)).toBe('show');
  });

  it('stays idle on empty-to-empty transitions (e.g. blank mount or empty Ctrl+Backspace)', () => {
    expect(resolvePaperFeedTransition('', '', false)).toBe('idle');
    expect(resolvePaperFeedTransition('   ', '', false)).toBe('idle');
  });
});
