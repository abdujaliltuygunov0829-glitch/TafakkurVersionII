// =============================================================================
// src/visuals/typewriter/paperFeedState.ts
// Pure transition logic for the typewriter paper feed-out animation.
// Ensures typing/pasting always shows the sheet immediately and clearing a
// non-empty draft only triggers a bounded one-shot feed pulse.
// =============================================================================

export type PaperFeedTransition = 'show' | 'feed_out' | 'idle';

export function resolvePaperFeedTransition(
  prevValue: string,
  nextValue: string,
  prefersReduced: boolean,
): PaperFeedTransition {
  if (nextValue.length > 0) {
    return 'show';
  }
  if (prevValue.trim().length > 0 && nextValue.length === 0) {
    return prefersReduced ? 'show' : 'feed_out';
  }
  return 'idle';
}
