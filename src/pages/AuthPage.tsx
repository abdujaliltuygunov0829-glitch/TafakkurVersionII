// =============================================================================
// src/pages/AuthPage.tsx — Editorial Welcome & Authentication
// Calm editorial Welcome layout with unobtrusive top-right Language Switcher
// (`EN | OʻZ`), sliding `layoutId` auth mode tabs, and real Supabase Auth.
// =============================================================================

import { ArrowRight, Mail, ShieldCheck, Sparkles } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import React, { useRef, useState } from 'react';
import { LanguageSegmentedToggle } from '../components/SpatialMotion.js';
import { useI18n } from '../i18n/I18nProvider.js';
import {
  IS_DEV_MOCK_MODE,
  IS_DEV_NO_DB_MODE,
  signInWithGoogle,
  signInWithMagicLink,
  signInWithPassword,
  signUpWithPassword,
} from '../lib/auth.js';
import { PILL_TRANSITION, SPATIAL_DURATIONS } from '../lib/spatialNav.js';
import { TafakkurLogo } from '../visuals/TafakkurLogo.js';

export interface AuthPageProps {
  onEnterDemoMode: () => void;
  sessionExpiredNotice?: string | null;
}

export const AuthPage: React.FC<AuthPageProps> = ({
  onEnterDemoMode,
  sessionExpiredNotice,
}) => {
  const { t } = useI18n();
  const prefersReduced = useReducedMotion();
  const [showAuthForm, setShowAuthForm] = useState<boolean>(
    Boolean(sessionExpiredNotice),
  );
  const [mode, setMode] = useState<'magic' | 'signin' | 'signup'>('magic');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const emailInputRef = useRef<HTMLInputElement | null>(null);

  const handleRevealAuth = () => {
    setShowAuthForm(true);
    window.requestAnimationFrame(() => {
      emailInputRef.current?.focus();
    });
  };

  const handleModeChange = (nextMode: 'magic' | 'signin' | 'signup') => {
    setMode(nextMode);
    setError(null);
    setStatus(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatus(null);
    setLoading(true);
    try {
      if (mode === 'magic') {
        const res = await signInWithMagicLink(email.trim());
        if (res.error) setError(res.error);
        else setStatus(t.auth.magicLinkSent);
      } else if (mode === 'signin') {
        const res = await signInWithPassword(email.trim(), password);
        if (res.error) setError(res.error);
      } else {
        const res = await signUpWithPassword(email.trim(), password);
        if (res.error) {
          setError(res.error);
        } else if (res.requiresEmailConfirmation) {
          setStatus(t.auth.accountCreatedConfirm);
        } else {
          setStatus(t.auth.accountCreatedEntering);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    const res = await signInWithGoogle();
    if (res.error) setError(res.error);
  };

  const resolvedExpiredNotice =
    sessionExpiredNotice === 'session_expired'
      ? t.app.sessionExpired
      : sessionExpiredNotice;

  return (
    <main className="editorial-canvas for-side">
      <div className="mx-auto flex min-h-[100svh] max-w-[1060px] flex-col justify-between px-6 py-8 sm:px-10 sm:py-12">
        {/* Top Wordmark + Stance Legend + Sleek Top-Right Language Switcher */}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <TafakkurLogo mode="idle" size="md" />
          <div className="flex items-center gap-5">
            <div className="hidden items-center gap-4 text-xs tracking-wider text-[#9e93c4] uppercase md:flex">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#2f7bff]" />
                {t.stances.for}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#ef233c]" />
                {t.stances.against}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#a855f7]" />
                {t.stances.steelman}
              </span>
            </div>
            <LanguageSegmentedToggle layoutGroupId="auth-lang-pill" />
          </div>
        </header>

        {/* Main Asymmetric Editorial Welcome + Sign-In Stage */}
        <div className="my-12 grid items-center gap-12 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-16">
          <section className="max-w-xl">
            <h1 className="font-display text-[clamp(2.55rem,8vw,4.55rem)] leading-[1.03] font-normal tracking-[-0.03em] text-[#f3eee6]">
              {t.auth.headline}
            </h1>
            <p className="mt-5 max-w-md text-[17px] leading-relaxed text-[#cdc5e8]">
              {t.auth.subtitle}
            </p>

            {!showAuthForm && (
              <div className="mt-9 max-w-sm space-y-3">
                <button
                  type="button"
                  onClick={handleRevealAuth}
                  className="btn-ivory w-full"
                >
                  <span>{t.auth.beginFirst}</span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </button>
                <p className="text-center text-[13px] text-[#9e93c4] sm:text-left">
                  {t.auth.signInHint}
                </p>

                {(IS_DEV_MOCK_MODE || IS_DEV_NO_DB_MODE) && (
                  <button
                    type="button"
                    onClick={onEnterDemoMode}
                    className="btn-editorial-outline mt-2 w-full"
                  >
                    <Sparkles className="h-4 w-4 text-[#e879f9]" />
                    <span>
                      {IS_DEV_MOCK_MODE
                        ? t.auth.enterMockStudio
                        : t.auth.enterNoDbStudio}
                    </span>
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Editorial Auth Panel */}
          <section
            className={`${
              showAuthForm ? 'block editorial-emerge' : 'hidden lg:block'
            } border-t border-[#f3eee6]/16 pt-7 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-12`}
          >
            {resolvedExpiredNotice && (
              <div className="mb-5 rounded-[8px] border border-amber-300/40 bg-amber-400/12 px-4 py-3 text-xs text-amber-100">
                {resolvedExpiredNotice}
              </div>
            )}

            {(IS_DEV_MOCK_MODE || IS_DEV_NO_DB_MODE) && (
              <div className="mb-6 rounded-[16px] border border-[#a855f7]/35 bg-[#9333ea]/14 p-4">
                <div className="flex items-center gap-2 text-xs font-medium tracking-wider text-[#e879f9] uppercase">
                  <Sparkles className="h-3.5 w-3.5" />
                  {IS_DEV_MOCK_MODE ? t.auth.mockModeBadge : t.auth.noDbModeBadge}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#cdc5e8]">
                  {t.auth.mockModeDesc}
                </p>
                <button
                  type="button"
                  onClick={onEnterDemoMode}
                  className="btn-ivory mt-3.5 h-11 w-full text-sm"
                >
                  {t.auth.enterLocalStudio}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            )}

            <p className="text-sm text-[#9e93c4]">{t.auth.signInHint}</p>

            {/* Sliding `layoutId` Mode Switcher */}
            <div
              role="tablist"
              aria-label={t.auth.authMethodAria}
              className="mt-4 grid grid-cols-3 border-b border-[#f3eee6]/16"
            >
              {(
                [
                  ['magic', t.auth.tabMagic],
                  ['signin', t.auth.tabSignIn],
                  ['signup', t.auth.tabSignUp],
                ] as const
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  role="tab"
                  aria-selected={mode === tabId}
                  onClick={() => handleModeChange(tabId)}
                  className={`relative pb-2.5 text-xs font-medium transition-colors cursor-pointer ${
                    mode === tabId
                      ? 'text-[#f3eee6]'
                      : 'text-[#9e93c4] hover:text-[#f3eee6]'
                  }`}
                >
                  <span className="relative z-10">{label}</span>
                  {mode === tabId && (
                    <motion.span
                      layoutId="auth-mode-tab-underline"
                      transition={
                        prefersReduced
                          ? { duration: SPATIAL_DURATIONS.reducedSec }
                          : PILL_TRANSITION
                      }
                      className="absolute right-0 bottom-0 left-0 h-[2px] bg-[#f3eee6]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs text-[#cdc5e8]"
                >
                  {t.auth.emailLabel}
                </label>
                <input
                  ref={emailInputRef}
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t.auth.emailPlaceholder}
                  className="mt-1.5 w-full rounded-[8px] border border-[#f3eee6]/22 bg-[#f3eee6]/[0.06] px-3.5 py-2.5 text-sm text-[#f3eee6] placeholder:text-[#9e93c4]/70 focus:border-[#f3eee6] focus:outline-none"
                />
              </div>

              {(mode === 'signin' || mode === 'signup') && (
                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-xs text-[#cdc5e8]"
                  >
                    {t.auth.passwordLabel}
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={mode === 'signup' ? 8 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      mode === 'signup'
                        ? t.auth.passwordPlaceholderSignup
                        : t.auth.passwordPlaceholderSignin
                    }
                    className="mt-1.5 w-full rounded-[8px] border border-[#f3eee6]/22 bg-[#f3eee6]/[0.06] px-3.5 py-2.5 text-sm text-[#f3eee6] placeholder:text-[#9e93c4]/70 focus:border-[#f3eee6] focus:outline-none"
                  />
                </div>
              )}

              {error && (
                <div className="rounded-[8px] border border-[#fb7185]/45 bg-[#ef233c]/16 px-3.5 py-2.5 text-xs text-rose-100">
                  {error}
                </div>
              )}

              {status && (
                <div className="rounded-[8px] border border-emerald-400/35 bg-emerald-500/12 px-3.5 py-2.5 text-xs text-emerald-100">
                  {status}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="btn-ivory h-12 w-full text-sm"
              >
                <Mail className="h-4 w-4" />
                <span>
                  {loading
                    ? t.auth.working
                    : mode === 'magic'
                      ? t.auth.sendMagicLink
                      : mode === 'signin'
                        ? t.auth.signInCta
                        : t.auth.createAccountCta}
                </span>
              </button>
            </form>

            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-[#f3eee6]/14" />
              <span className="text-[11px] text-[#9e93c4]">
                {t.auth.orDivider}
              </span>
              <div className="h-px flex-1 bg-[#f3eee6]/14" />
            </div>

            <button
              type="button"
              onClick={() => void handleGoogle()}
              className="btn-editorial-outline w-full"
            >
              {t.auth.continueGoogle}
            </button>
          </section>
        </div>

        {/* Quiet Editorial Footer */}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#f3eee6]/14 pt-4 text-xs text-[#9e93c4]">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#cdc5e8]" />
            {t.auth.footerPrivacy}
          </span>
          <span>{t.auth.footerCycle}</span>
        </footer>
      </div>
    </main>
  );
};
