// =============================================================================
// src/pages/AuthPage.tsx — Editorial Welcome & Authentication
// Calm editorial Welcome layout ("Argue both sides. Understand more.") paired
// honestly with real Supabase Auth (Magic Link, Sign In, Sign Up, Google) and
// explicit local dev mock/no-DB bypass when configured.
// =============================================================================

import { ArrowRight, Mail, ShieldCheck, Sparkles } from 'lucide-react';
import React, { useRef, useState } from 'react';
import {
  IS_DEV_MOCK_MODE,
  IS_DEV_NO_DB_MODE,
  signInWithGoogle,
  signInWithMagicLink,
  signInWithPassword,
  signUpWithPassword,
} from '../lib/auth.js';
import { TafakkurLogo } from '../visuals/TafakkurLogo.js';

export interface AuthPageProps {
  onEnterDemoMode: () => void;
  sessionExpiredNotice?: string | null;
}

export const AuthPage: React.FC<AuthPageProps> = ({
  onEnterDemoMode,
  sessionExpiredNotice,
}) => {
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
        else setStatus('Check your inbox for your sign-in magic link.');
      } else if (mode === 'signin') {
        const res = await signInWithPassword(email.trim(), password);
        if (res.error) setError(res.error);
      } else {
        const res = await signUpWithPassword(email.trim(), password);
        if (res.error) {
          setError(res.error);
        } else if (res.requiresEmailConfirmation) {
          setStatus(
            'Account created. Check your inbox to confirm your email before signing in.',
          );
        } else {
          setStatus('Account created. Entering tafakkur…');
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

  return (
    <main className="editorial-canvas for-side">
      <div className="mx-auto flex min-h-[100svh] max-w-[1060px] flex-col justify-between px-6 py-8 sm:px-10 sm:py-12">
        {/* Top Wordmark */}
        <header className="flex items-center justify-between gap-4">
          <TafakkurLogo mode="idle" size="md" />
          <div className="hidden items-center gap-4 text-xs tracking-wider text-[#9e93c4] uppercase sm:flex">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#2f7bff]" />
              For
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#ef233c]" />
              Against
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#a855f7]" />
              Steelman
            </span>
          </div>
        </header>

        {/* Main Asymmetric Editorial Welcome + Sign-In Stage */}
        <div className="my-12 grid items-center gap-12 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-16">
          <section className="max-w-xl">
            <h1 className="font-display text-[clamp(2.85rem,9vw,4.75rem)] leading-[1.02] font-normal tracking-[-0.03em] text-[#f3eee6]">
              Argue both sides. Understand more.
            </h1>
            <p className="mt-5 max-w-md text-[17px] leading-relaxed text-[#cdc5e8]">
              One question, about ten minutes. Defend one side, switch to the
              opposite, and see how your reasoning holds up.
            </p>

            {!showAuthForm && (
              <div className="mt-9 max-w-sm space-y-3">
                <button
                  type="button"
                  onClick={handleRevealAuth}
                  className="btn-ivory w-full"
                >
                  <span>Begin your first question</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <p className="text-center text-[13px] text-[#9e93c4] sm:text-left">
                  Sign in to save your Thinking Journal and progress.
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
                        ? 'Enter Local Mock Studio'
                        : 'Enter Local No-DB Studio'}
                    </span>
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Editorial Auth Panel (visible immediately on desktop lg+ or once CTA clicked) */}
          <section
            className={`${
              showAuthForm ? 'block editorial-emerge' : 'hidden lg:block'
            } border-t border-[#f3eee6]/16 pt-7 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-12`}
          >
            {sessionExpiredNotice && (
              <div className="mb-5 rounded border border-amber-300/40 bg-amber-400/12 px-4 py-3 text-xs text-amber-100">
                {sessionExpiredNotice}
              </div>
            )}

            {(IS_DEV_MOCK_MODE || IS_DEV_NO_DB_MODE) && (
              <div className="mb-6 rounded border border-[#a855f7]/35 bg-[#9333ea]/14 p-4">
                <div className="flex items-center gap-2 text-xs font-medium tracking-wider text-[#e879f9] uppercase">
                  <Sparkles className="h-3.5 w-3.5" />
                  {IS_DEV_MOCK_MODE ? 'Local Dev Mock Mode' : 'Local No-DB Mode'}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#cdc5e8]">
                  Preview the full debate, Switch ritual, and Thinking Report
                  locally without signing in.
                </p>
                <button
                  type="button"
                  onClick={onEnterDemoMode}
                  className="btn-ivory mt-3.5 h-11 w-full text-sm"
                >
                  Enter Local Studio
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            )}

            <p className="text-sm text-[#9e93c4]">
              Sign in to save your Thinking Journal and progress.
            </p>

            {/* Mode Switcher */}
            <div
              role="tablist"
              aria-label="Authentication method"
              className="mt-4 grid grid-cols-3 border-b border-[#f3eee6]/16"
            >
              {(
                [
                  ['magic', 'Magic Link'],
                  ['signin', 'Sign In'],
                  ['signup', 'Sign Up'],
                ] as const
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  role="tab"
                  aria-selected={mode === tabId}
                  onClick={() => handleModeChange(tabId)}
                  className={`border-b-2 pb-2.5 text-xs font-medium transition cursor-pointer ${
                    mode === tabId
                      ? 'border-[#f3eee6] text-[#f3eee6]'
                      : 'border-transparent text-[#9e93c4] hover:text-[#f3eee6]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs text-[#cdc5e8]"
                >
                  Email
                </label>
                <input
                  ref={emailInputRef}
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-1.5 w-full rounded border border-[#f3eee6]/22 bg-[#f3eee6]/[0.06] px-3.5 py-2.5 text-sm text-[#f3eee6] placeholder:text-[#9e93c4]/70 focus:border-[#f3eee6] focus:outline-none"
                />
              </div>

              {(mode === 'signin' || mode === 'signup') && (
                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-xs text-[#cdc5e8]"
                  >
                    Password
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={mode === 'signup' ? 8 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      mode === 'signup' ? 'At least 8 characters' : '••••••••'
                    }
                    className="mt-1.5 w-full rounded border border-[#f3eee6]/22 bg-[#f3eee6]/[0.06] px-3.5 py-2.5 text-sm text-[#f3eee6] placeholder:text-[#9e93c4]/70 focus:border-[#f3eee6] focus:outline-none"
                  />
                </div>
              )}

              {error && (
                <div className="rounded border border-[#fb7185]/45 bg-[#ef233c]/16 px-3.5 py-2.5 text-xs text-rose-100">
                  {error}
                </div>
              )}

              {status && (
                <div className="rounded border border-emerald-400/35 bg-emerald-500/12 px-3.5 py-2.5 text-xs text-emerald-100">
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
                    ? 'Working…'
                    : mode === 'magic'
                      ? 'Send Magic Link'
                      : mode === 'signin'
                        ? 'Sign In'
                        : 'Create Account'}
                </span>
              </button>
            </form>

            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-[#f3eee6]/14" />
              <span className="text-[11px] text-[#9e93c4]">or</span>
              <div className="h-px flex-1 bg-[#f3eee6]/14" />
            </div>

            <button
              type="button"
              onClick={() => void handleGoogle()}
              className="btn-editorial-outline w-full"
            >
              Continue with Google
            </button>
          </section>
        </div>

        {/* Quiet Editorial Footer */}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#f3eee6]/14 pt-4 text-xs text-[#9e93c4]">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-[#cdc5e8]" />
            Tracks observed reasoning habits only — never personality types.
          </span>
          <span>Argue · Switch · Steelman · Reflect</span>
        </footer>
      </div>
    </main>
  );
};
