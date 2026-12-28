// =============================================================================
// src/visuals/typewriter/composerPrefs.ts
// Persistent localStorage preferences & canonical stance theme tokens for
// Tafakkur's dual-mode ArgumentComposer (Typewriter | Standard).
// Strictly isolated from API and shared/ domain layers.
// =============================================================================

export type ComposerMode = 'typewriter' | 'standard';
export type TypewriterSoundProfile = 'classic' | 'soft' | 'muted';
export type ComposerStance = 'for' | 'against' | 'steelman';

export const COMPOSER_MODE_KEY = 'tafakkur_composer_mode';
export const SOUND_PROFILE_KEY = 'tafakkur_typewriter_sound_profile';
export const SOUND_VOLUME_KEY = 'tafakkur_typewriter_volume';

export const COMPOSER_PREFS_EVENT = 'tafakkur:composer-prefs';

export interface ComposerPrefs {
  readonly mode: ComposerMode;
  readonly soundProfile: TypewriterSoundProfile;
  readonly volume: number;
}

export const DEFAULT_COMPOSER_PREFS: ComposerPrefs = {
  mode: 'typewriter',
  soundProfile: 'classic',
  volume: 0.7,
};

function safeReadStorage(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeWriteStorage(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
    window.dispatchEvent(new CustomEvent(COMPOSER_PREFS_EVENT));
  } catch {
    // Ignore storage quota or private-browsing blocks
  }
}

export function loadComposerMode(): ComposerMode {
  const raw = safeReadStorage(COMPOSER_MODE_KEY);
  return raw === 'standard' || raw === 'typewriter'
    ? raw
    : DEFAULT_COMPOSER_PREFS.mode;
}

export function saveComposerMode(mode: ComposerMode): void {
  safeWriteStorage(COMPOSER_MODE_KEY, mode);
}

export function loadSoundProfile(): TypewriterSoundProfile {
  const raw = safeReadStorage(SOUND_PROFILE_KEY);
  return raw === 'classic' || raw === 'soft' || raw === 'muted'
    ? raw
    : DEFAULT_COMPOSER_PREFS.soundProfile;
}

export function saveSoundProfile(profile: TypewriterSoundProfile): void {
  safeWriteStorage(SOUND_PROFILE_KEY, profile);
}

export function loadSoundVolume(): number {
  const raw = safeReadStorage(SOUND_VOLUME_KEY);
  if (raw === null) return DEFAULT_COMPOSER_PREFS.volume;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_COMPOSER_PREFS.volume;
  return Math.max(0, Math.min(1, parsed));
}

export function saveSoundVolume(volume: number): void {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.7));
  safeWriteStorage(SOUND_VOLUME_KEY, clamped.toFixed(2));
}

export function loadComposerPrefs(): ComposerPrefs {
  return {
    mode: loadComposerMode(),
    soundProfile: loadSoundProfile(),
    volume: loadSoundVolume(),
  };
}

export function countArgumentWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export interface StanceVisualPalette {
  readonly label: string;
  readonly accentHex: string;
  readonly glowHex: string;
  readonly pillGradient: string;
  readonly pillShadow: string;
  readonly coneInnerRgba: string;
  readonly coneMidRgba: string;
  readonly focusBorderClass: string;
  readonly buttonBgClass: string;
  readonly badgeTextClass: string;
}

/**
 * Canonical Tafakkur stance color semantics:
 *   FOR      = Electric Cobalt Blue (#2f7bff / #60a5fa)
 *   AGAINST  = Vivid Crimson Red    (#ef233c / #fb7185)
 *   STEELMAN = Hollow Purple        (#9333ea / #d946ef / #e879f9)
 */
export const STANCE_PALETTES: Readonly<Record<ComposerStance, StanceVisualPalette>> = {
  for: {
    label: 'FOR',
    accentHex: '#2f7bff',
    glowHex: '#60a5fa',
    pillGradient: 'linear-gradient(180deg, #60a5fa 0%, #2f7bff 55%, #1d4ed8 100%)',
    pillShadow:
      '0 0 18px rgba(47, 123, 255, 0.72), 0 2px 6px rgba(5, 2, 18, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.5)',
    coneInnerRgba: 'rgba(191, 219, 254, 0.56)',
    coneMidRgba: 'rgba(96, 165, 250, 0.24)',
    focusBorderClass:
      'focus-within:border-[#60a5fa]/70 focus-within:shadow-[0_0_28px_rgba(47,123,255,0.22)]',
    buttonBgClass:
      'bg-[#2f7bff] text-white hover:bg-[#3b86ff] shadow-[0_0_22px_rgba(47,123,255,0.42)]',
    badgeTextClass: 'text-[#93c5fd]',
  },
  against: {
    label: 'AGAINST',
    accentHex: '#ef233c',
    glowHex: '#fb7185',
    pillGradient: 'linear-gradient(180deg, #fb7185 0%, #ef233c 55%, #b91c1c 100%)',
    pillShadow:
      '0 0 18px rgba(239, 35, 60, 0.72), 0 2px 6px rgba(5, 2, 18, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.48)',
    coneInnerRgba: 'rgba(254, 205, 211, 0.54)',
    coneMidRgba: 'rgba(251, 113, 133, 0.24)',
    focusBorderClass:
      'focus-within:border-[#fb7185]/70 focus-within:shadow-[0_0_28px_rgba(239,35,60,0.22)]',
    buttonBgClass:
      'bg-[#ef233c] text-white hover:bg-[#f43f5e] shadow-[0_0_22px_rgba(239,35,60,0.42)]',
    badgeTextClass: 'text-[#fda4af]',
  },
  steelman: {
    label: 'STEELMAN',
    accentHex: '#9333ea',
    glowHex: '#e879f9',
    pillGradient: 'linear-gradient(180deg, #e879f9 0%, #a855f7 48%, #7e22ce 100%)',
    pillShadow:
      '0 0 22px rgba(168, 85, 247, 0.8), 0 2px 6px rgba(5, 2, 18, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.55)',
    coneInnerRgba: 'rgba(245, 208, 254, 0.58)',
    coneMidRgba: 'rgba(217, 70, 239, 0.24)',
    focusBorderClass:
      'focus-within:border-[#e879f9]/70 focus-within:shadow-[0_0_30px_rgba(168,85,247,0.26)]',
    buttonBgClass:
      'bg-gradient-to-r from-[#9333ea] to-[#c026d3] text-white hover:brightness-110 shadow-[0_0_24px_rgba(168,85,247,0.48)]',
    badgeTextClass: 'text-[#f0abfc]',
  },
};
