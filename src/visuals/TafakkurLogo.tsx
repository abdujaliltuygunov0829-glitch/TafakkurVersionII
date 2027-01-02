// =============================================================================
// src/visuals/TafakkurLogo.tsx
// Renders the authentic Tafakkur brand wordmark PNG extracted from the official
// logo asset:
//   - `tone="light"` (default): crisp white serif wordmark + red dot on transparent
//     background (`/tafakkur-logo.png`) for dark indigo/crimson/violet canvases.
//   - `tone="ink"`: deep indigo (#1d0857) serif wordmark + red dot on transparent
//     background (`/tafakkur-logo-ink.png`) for warm archival ivory cards.
// Preserves exported prop interface for backwards compatibility across all pages.
// =============================================================================

import React from 'react';

export type TafakkurLogoMode = 'idle' | 'for' | 'against' | 'switch' | 'steelman';
export type TafakkurLogoSize = 'sm' | 'md' | 'lg';

export interface TafakkurLogoProps {
  mode?: TafakkurLogoMode;
  size?: TafakkurLogoSize;
  /** Wordmark ink tone: `'light'` on dark canvases, `'ink'` on warm ivory cards. */
  tone?: 'light' | 'ink';
  /** Retained for API compatibility with SwitchSequence. */
  switchDirection?: 'for-to-against' | 'against-to-for';
  className?: string;
}

const SIZE_CLASS: Record<TafakkurLogoSize, string> = {
  sm: 'h-[26px] w-auto',
  md: 'h-[36px] sm:h-[42px] w-auto',
  lg: 'h-[48px] sm:h-[60px] w-auto',
};

export const TafakkurLogo: React.FC<TafakkurLogoProps> = ({
  size = 'sm',
  tone = 'light',
  className = '',
}) => {
  const src = tone === 'ink' ? '/tafakkur-logo-ink.png' : '/tafakkur-logo.png';

  return (
    <span className={`inline-flex shrink-0 select-none items-center ${className}`}>
      <img
        src={src}
        alt="tafakkur"
        width={1029}
        height={196}
        draggable={false}
        className={`block object-contain ${SIZE_CLASS[size]}`}
      />
    </span>
  );
};
