// =============================================================================
// src/visuals/typewriter/StandardComposer.tsx
// Clean, zero-overhead native `<textarea>` styled in Tafakkur's indigo-violet
// glass theme. Zero rAF loop, zero paper grain, zero AudioContext.
// =============================================================================

import { Send } from 'lucide-react';
import React, { type RefObject } from 'react';
import {
  STANCE_PALETTES,
  type ComposerStance,
} from './composerPrefs.js';

export interface StandardComposerProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onSubmit: () => void;
  readonly stance: ComposerStance;
  readonly disabled?: boolean;
  readonly submitting?: boolean;
  readonly placeholder?: string;
  readonly maxLength?: number;
  readonly wordCount: number;
  readonly statusHint?: string | null;
  readonly textareaRef?: RefObject<HTMLTextAreaElement | null>;
  readonly secondaryAction?: React.ReactNode;
}

export const StandardComposer: React.FC<StandardComposerProps> = ({
  value,
  onChange,
  onSubmit,
  stance,
  disabled = false,
  submitting = false,
  placeholder = 'Make your point clearly and directly…',
  maxLength = 3000,
  wordCount,
  statusHint,
  textareaRef,
  secondaryAction,
}) => {
  const palette = STANCE_PALETTES[stance];
  const canSend = Boolean(value.trim()) && !disabled && !submitting;

  return (
    <div
      className={`glass-panel rounded-2xl p-4 transition-all duration-200 ${palette.focusBorderClass}`}
    >
      <textarea
        ref={textareaRef}
        rows={4}
        value={value}
        maxLength={maxLength}
        disabled={disabled || submitting}
        spellCheck
        autoCapitalize="sentences"
        autoCorrect="on"
        enterKeyHint="enter"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            if (canSend) onSubmit();
          }
        }}
        placeholder={placeholder}
        className="w-full resize-none bg-transparent text-[16px] leading-relaxed text-white placeholder:text-[#9589bd] focus:outline-none disabled:opacity-60 sm:text-sm"
      />

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#c4b5fd]/14 pt-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-mono-code text-[11px] text-[#cdc5e8]">
            {wordCount} {wordCount === 1 ? 'word' : 'words'}
          </span>
          <span className="font-mono-code text-[11px] text-[#9589bd]">
            {value.length}/{maxLength}
          </span>
          <span className="hidden text-[11px] text-[#9589bd]/80 sm:inline">
            {statusHint ?? 'Ctrl/⌘+Enter to send'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {secondaryAction}
          <button
            type="button"
            disabled={!canSend}
            onClick={onSubmit}
            className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer ${palette.buttonBgClass}`}
          >
            <Send className="h-3.5 w-3.5" />
            {submitting ? 'Opponent is reasoning…' : 'Send Argument'}
          </button>
        </div>
      </div>
    </div>
  );
};
