import { ArrowRight, Mail, ShieldCheck, Sparkles } from 'lucide-react';
import React, { useState } from 'react';
import { Button, Card } from '../components/ui/primitives.js';
import {
  IS_DEV_MOCK_MODE,
  IS_DEV_NO_DB_MODE,
  signInWithGoogle,
  signInWithMagicLink,
  signInWithPassword,
  signUpWithPassword,
} from '../lib/auth.js';
import { AmbientBackdrop } from '../visuals/AmbientBackdrop.js';
import { TafakkurLogo } from '../visuals/TafakkurLogo.js';

export interface AuthPageProps {
  onEnterDemoMode: () => void;
  sessionExpiredNotice?: string | null;
}

export const AuthPage: React.FC<AuthPageProps> = ({
  onEnterDemoMode,
  sessionExpiredNotice,
}) => {
  const [mode, setMode] = useState<'magic' | 'signin' | 'signup'>('magic');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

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
            'Account created! Check your inbox to confirm your email before signing in.',
          );
        } else {
          setStatus('Account created! Entering tafakkur…');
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
    <div className="relative flex min-h-screen items-center justify-center px-4 py-12">
      <AmbientBackdrop tone="arena" />

      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <p className="font-mono-code text-xs tracking-[0.25em] text-[#cdc5e8]/85 uppercase">
            Cognitive Training Arena
          </p>
          <div className="mt-3 flex justify-center">
            <TafakkurLogo mode="idle" size="md" />
          </div>
          <p className="mt-3 text-sm text-[#cdc5e8]">
            Argue. Switch. Understand. Improve.
          </p>
        </div>

        <Card className="p-6 sm:p-7">
          {sessionExpiredNotice && (
            <div className="mb-5 rounded-xl border border-amber-300/40 bg-amber-400/15 px-3.5 py-2.5 text-xs text-amber-100">
              {sessionExpiredNotice}
            </div>
          )}

          {IS_DEV_MOCK_MODE && (
            <div className="mb-6 rounded-xl border border-[#a855f7]/40 bg-[#9333ea]/18 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#f0abfc] uppercase">
                <Sparkles className="h-3.5 w-3.5" />
                Local Dev Mock Mode Active
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#cdc5e8]">
                Preview the full 9-screen experience—including The Switch, soft
                warnings, and a sample Thinking Report—without cloud keys.
              </p>
              <Button
                type="button"
                onClick={onEnterDemoMode}
                className="mt-3 w-full"
              >
                Enter Demo Studio
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          )}

          {IS_DEV_NO_DB_MODE && (
            <div className="mb-6 rounded-xl border border-[#60a5fa]/40 bg-[#2f7bff]/15 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#93c5fd] uppercase">
                <Sparkles className="h-3.5 w-3.5" />
                Local Live AI Mode (No DB)
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#cdc5e8]">
                Connects directly to your local Worker (127.0.0.1:8787) with
                real live AI models and an in-memory store—no Supabase setup
                required.
              </p>
              <Button
                type="button"
                onClick={onEnterDemoMode}
                className="mt-3 w-full"
              >
                Continue Locally (No DB — Real AI)
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          )}

          <div className="mb-5 flex gap-1.5">
            <button
              type="button"
              onClick={() => handleModeChange('magic')}
              className={`flex-1 rounded-lg py-2 text-xs font-medium transition cursor-pointer ${
                mode === 'magic'
                  ? 'bg-white/[0.14] text-white'
                  : 'text-[#9589bd] hover:text-[#cdc5e8]'
              }`}
            >
              Magic Link
            </button>
            <button
              type="button"
              onClick={() => handleModeChange('signin')}
              className={`flex-1 rounded-lg py-2 text-xs font-medium transition cursor-pointer ${
                mode === 'signin'
                  ? 'bg-white/[0.14] text-white'
                  : 'text-[#9589bd] hover:text-[#cdc5e8]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => handleModeChange('signup')}
              className={`flex-1 rounded-lg py-2 text-xs font-medium transition cursor-pointer ${
                mode === 'signup'
                  ? 'bg-white/[0.14] text-white'
                  : 'text-[#9589bd] hover:text-[#cdc5e8]'
              }`}
            >
              Sign Up
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-[#cdc5e8]"
              >
                Email
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@domain.com"
                className="mt-1.5 w-full rounded-xl border border-[#c4b5fd]/20 bg-[#0f0430]/55 px-3.5 py-2.5 text-sm text-white placeholder:text-[#9589bd] focus:border-[#a855f7] focus:outline-none"
              />
            </div>

            {mode !== 'magic' && (
              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium text-[#cdc5e8]"
                >
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={mode === 'signup' ? 8 : undefined}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? 'At least 8 characters' : '••••••••'}
                  className="mt-1.5 w-full rounded-xl border border-[#c4b5fd]/20 bg-[#0f0430]/55 px-3.5 py-2.5 text-sm text-white placeholder:text-[#9589bd] focus:border-[#a855f7] focus:outline-none"
                />
              </div>
            )}

            {error && (
              <p className="rounded-lg border border-[#fb7185]/40 bg-[#ef233c]/18 px-3 py-2 text-xs text-rose-100">
                {error}
              </p>
            )}
            {status && (
              <p className="rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-100">
                {status}
              </p>
            )}

            <Button type="submit" disabled={loading} className="w-full">
              <Mail className="h-4 w-4" />
              {loading
                ? 'Working…'
                : mode === 'magic'
                  ? 'Send Magic Link'
                  : mode === 'signin'
                    ? 'Sign In'
                    : 'Create Account'}
            </Button>
          </form>

          <div className="my-5 flex items-center gap-3 text-xs text-[#9589bd]">
            <div className="h-px flex-1 bg-[#c4b5fd]/15" />
            <span>or</span>
            <div className="h-px flex-1 bg-[#c4b5fd]/15" />
          </div>

          <Button
            type="button"
            variant="secondary"
            onClick={handleGoogle}
            className="w-full"
          >
            Continue with Google
          </Button>

          <p className="mt-5 flex items-center justify-center gap-1.5 text-[11px] text-[#9589bd]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#60a5fa]" />
            No personality profiling. Observed reasoning behavior only.
          </p>
        </Card>
      </div>
    </div>
  );
};
