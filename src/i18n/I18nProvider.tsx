// =============================================================================
// src/i18n/I18nProvider.tsx — Zero-Dependency Multilingual Context & Hook
// - Persists immediately in `localStorage` (`tafakkur_locale`, default `'en'`)
// - Keeps `document.documentElement.lang` synced (`en` | `uz-Latn` | `uz-Cyrl`)
// - Syncs to backend `PATCH /api/me/preferences` when authenticated
// - Hydrates from `/api/me` on sign-in if the user has not explicitly overridden
// =============================================================================

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { isSupportedLocale } from '../../shared/types/domain.js';
import { en } from './en.js';
import {
  normalizePublicLocale,
  type I18nDictionary,
  type Locale,
  type PublicLocale,
} from './types.js';
import { uzCyrl } from './uzCyrl.js';
import { uzLatn } from './uzLatn.js';

export const LOCALE_STORAGE_KEY = 'tafakkur_locale';

const DICTIONARIES: Readonly<Record<Locale, I18nDictionary>> = {
  en,
  'uz-Latn': uzLatn,
  'uz-Cyrl': uzCyrl,
};

export function getDictionary(locale: Locale): I18nDictionary {
  return DICTIONARIES[locale] ?? en;
}

export function readStoredLocale(): PublicLocale {
  if (typeof window === 'undefined') return 'en';
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return normalizePublicLocale(raw);
  } catch {
    return 'en';
  }
}

export function writeStoredLocale(locale: Locale): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore storage failures in private browsing modes
  }
}

export interface I18nContextValue {
  readonly locale: PublicLocale;
  readonly setLocale: (
    next: Locale,
    options?: { readonly persistRemote?: boolean },
  ) => void;
  readonly t: I18nDictionary;
  readonly formatRelativeDate: (iso: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export interface I18nProviderProps {
  readonly children: React.ReactNode;
  readonly onLocaleChange?: (locale: Locale, persistRemote: boolean) => void;
  readonly externalLocale?: Locale | null;
}

export const I18nProvider: React.FC<I18nProviderProps> = ({
  children,
  onLocaleChange,
  externalLocale,
}) => {
  const [locale, setLocaleState] = useState<PublicLocale>(readStoredLocale);

  // Sync <html lang="..."> immediately on mount and whenever locale changes
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  // Hydrate from server profile when provided (e.g., after sign-in).
  // Hidden locales (e.g., 'uz-Cyrl') normalize safely to 'uz-Latn' for display
  // without issuing a background PATCH unless the user clicks a language option.
  useEffect(() => {
    if (externalLocale && isSupportedLocale(externalLocale)) {
      const normalized = normalizePublicLocale(externalLocale);
      setLocaleState((prev) => {
        if (prev === normalized) return prev;
        writeStoredLocale(normalized);
        return normalized;
      });
    }
  }, [externalLocale]);

  const setLocale = useCallback(
    (next: Locale, options?: { readonly persistRemote?: boolean }) => {
      if (!isSupportedLocale(next)) return;
      const normalized = normalizePublicLocale(next);
      writeStoredLocale(normalized);
      setLocaleState(normalized);
      onLocaleChange?.(normalized, options?.persistRemote !== false);
    },
    [onLocaleChange],
  );

  const t = useMemo(() => getDictionary(locale), [locale]);

  const formatRelativeDate = useCallback(
    (iso: string): string => {
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return '';
      const diffDays = Math.floor((Date.now() - date.getTime()) / 86_400_000);
      if (diffDays <= 0) return t.dates.today;
      if (diffDays === 1) return t.dates.yesterday;
      if (diffDays < 7) return t.dates.daysAgo(diffDays);
      const intlLocale = locale === 'uz-Latn' ? 'uz-Latn-UZ' : 'en-US';
      try {
        return date.toLocaleDateString(intlLocale, {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });
      } catch {
        return date.toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });
      }
    },
    [locale, t],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      t,
      formatRelativeDate,
    }),
    [locale, setLocale, t, formatRelativeDate],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    // Graceful fallback for isolated unit tests without provider wrapper
    return {
      locale: 'en',
      setLocale: () => undefined,
      t: en,
      formatRelativeDate: (iso: string) => iso,
    };
  }
  return ctx;
}
