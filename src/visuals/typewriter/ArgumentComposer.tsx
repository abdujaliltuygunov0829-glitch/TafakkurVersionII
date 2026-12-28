// =============================================================================
// src/visuals/typewriter/ArgumentComposer.tsx
// Thin dual-mode composer wrapper switching seamlessly between:
//   - `typewriter` (Signature moving-paper & Web Audio mechanical desk)
//   - `standard`   (Clean zero-overhead glass textarea — unmounts Typewriter,
//                   zero rAF loop, zero paper grain, zero AudioContext)
// Preserves exact draft text, caret/selection range, and focus across toggles.
// =============================================================================

import { Keyboard, Type } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import {
  COMPOSER_PREFS_EVENT,
  countArgumentWords,
  loadComposerPrefs,
  saveComposerMode,
  saveSoundProfile,
  saveSoundVolume,
  type ComposerMode,
  type ComposerStance,
  type TypewriterSoundProfile,
} from './composerPrefs.js';
import { StandardComposer } from './StandardComposer.js';
import { TypewriterComposer } from './TypewriterComposer.js';

export interface ArgumentComposerProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onSubmit: () => void;
  readonly stance: ComposerStance;
  readonly disabled?: boolean;
  readonly submitting?: boolean;
  readonly placeholder?: string;
  readonly maxLength?: number;
  readonly statusHint?: string | null;
  readonly secondaryAction?: React.ReactNode;
}

export const ArgumentComposer: React.FC<ArgumentComposerProps> = ({
  value,
  onChange,
  onSubmit,
  stance,
  disabled = false,
  submitting = false,
  placeholder,
  maxLength = 3000,
  statusHint,
  secondaryAction,
}) => {
  const [prefs, setPrefs] = useState(loadComposerPrefs);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingSelectionRef = useRef<{
    start: number;
    end: number;
    shouldFocus: boolean;
  } | null>(null);

  // Sync if preferences were updated from ProfilePage Settings or another component
  useEffect(() => {
    const sync = () => setPrefs(loadComposerPrefs());
    window.addEventListener(COMPOSER_PREFS_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(COMPOSER_PREFS_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  // Restore exact caret position & focus after toggling Typewriter <-> Standard
  useEffect(() => {
    const pending = pendingSelectionRef.current;
    if (!pending) return;
    pendingSelectionRef.current = null;
    const raf = window.requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (!ta) return;
      if (pending.shouldFocus) {
        ta.focus();
      }
      try {
        ta.setSelectionRange(pending.start, pending.end);
      } catch {
        // Ignore if element is temporarily disabled
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [prefs.mode]);

  const handleModeSwitch = (nextMode: ComposerMode) => {
    if (nextMode === prefs.mode) return;
    const ta = textareaRef.current;
    if (ta) {
      pendingSelectionRef.current = {
        start: ta.selectionStart ?? value.length,
        end: ta.selectionEnd ?? value.length,
        shouldFocus: document.activeElement === ta,
      };
    }
    saveComposerMode(nextMode);
    setPrefs((prev) => ({ ...prev, mode: nextMode }));
  };

  const handleSoundProfileChange = (nextProfile: TypewriterSoundProfile) => {
    saveSoundProfile(nextProfile);
    setPrefs((prev) => ({ ...prev, soundProfile: nextProfile }));
  };

  const handleVolumeChange = (nextVolume: number) => {
    saveSoundVolume(nextVolume);
    setPrefs((prev) => ({ ...prev, volume: nextVolume }));
  };

  const wordCount = countArgumentWords(value);

  return (
    <div className="space-y-2.5">
      {/* Minimal Segmented Mode Header */}
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="font-mono-code text-[10px] tracking-[0.18em] text-[#9589bd] uppercase">
          Composer
        </span>
        <div
          role="tablist"
          aria-label="Argument composer mode"
          className="inline-flex items-center rounded-xl border border-[#c4b5fd]/16 bg-[#0f0430]/70 p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={prefs.mode === 'typewriter'}
            onClick={() => handleModeSwitch('typewriter')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${
              prefs.mode === 'typewriter'
                ? 'bg-white text-[#1d0857] shadow-sm'
                : 'text-[#9589bd] hover:text-white'
            }`}
          >
            <Keyboard className="h-3 w-3" />
            Typewriter
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={prefs.mode === 'standard'}
            onClick={() => handleModeSwitch('standard')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${
              prefs.mode === 'standard'
                ? 'bg-white text-[#1d0857] shadow-sm'
                : 'text-[#9589bd] hover:text-white'
            }`}
          >
            <Type className="h-3 w-3" />
            Standard
          </button>
        </div>
      </div>

      {/* Conditional mount: Standard completely unmounts Typewriter (0 rAF, 0 AudioContext) */}
      {prefs.mode === 'typewriter' ? (
        <TypewriterComposer
          value={value}
          onChange={onChange}
          onSubmit={onSubmit}
          stance={stance}
          disabled={disabled}
          submitting={submitting}
          placeholder={placeholder}
          maxLength={maxLength}
          wordCount={wordCount}
          statusHint={statusHint}
          soundProfile={prefs.soundProfile}
          volume={prefs.volume}
          onSoundProfileChange={handleSoundProfileChange}
          onVolumeChange={handleVolumeChange}
          textareaRef={textareaRef}
          secondaryAction={secondaryAction}
        />
      ) : (
        <StandardComposer
          value={value}
          onChange={onChange}
          onSubmit={onSubmit}
          stance={stance}
          disabled={disabled}
          submitting={submitting}
          placeholder={placeholder}
          maxLength={maxLength}
          wordCount={wordCount}
          statusHint={statusHint}
          textareaRef={textareaRef}
          secondaryAction={secondaryAction}
        />
      )}
    </div>
  );
};
