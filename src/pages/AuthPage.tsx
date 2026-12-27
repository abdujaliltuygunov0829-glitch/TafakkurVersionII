import { ArrowRight, Mail, ShieldCheck, Sparkles } from 'lucide-react';
import React, { useState } from 'react';
import { Button, Card } from '../components/ui/primitives.js';
import {
  IS_DEV_MOCK_MODE,
  IS_DEV_NO_DB_MODE,
  signInWithGoogle,
  signInWithMagicLink,
  signInWithPassword,
} from '../lib/auth.js';
import { AmbientBackdrop } from '../visuals/AmbientBackdrop.js';

export interface AuthPageProps {
  onEnterDemoMode: () => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({ onEnterDemoMode }) => {
  const [mode, setMode] = useState<'magic' | 'password'>('magic');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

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
      } else {
        const res = await signInWithPassword(email.trim(), password);
        if (res.error) setError(res.error);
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
          <p className="font-mono-code text-xs tracking-[0.25em] text-violet-300/90 uppercase">
            Cognitive Training Arena
          </p>
          <h1 className="font-display mt-2 text-5xl font-semibold tracking-tight text-[#f3efe6]">
            TAFAKKUR
          </h1>
          <p className="mt-2 text-sm text-[#c6c0b4]">
            Argue. Switch. Understand. Improve.
          </p>
        </div>

        <Card className="p-6 sm:p-7">
          {IS_DEV_MOCK_MODE && (
            <div className="mb-6 rounded-xl border border-violet-300/30 bg-violet-400/12 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-violet-200 uppercase">
                <Sparkles className="h-3.5 w-3.5" />
                Local Dev Mock Mode Active
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#c6c0b4]">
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
            <div className="mb-6 rounded-xl border border-emerald-300/30 bg-emerald-400/10 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-emerald-200 uppercase">
                <Sparkles className="h-3.5 w-3.5" />
                Local Live AI Mode (No DB)
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#c6c0b4]">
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

          <div className="mb-5 flex gap-2">
            <button
              type="button"
              onClick={() => setMode('magic')}
              className={`flex-1 rounded-lg py-2 text-xs font-medium transition cursor-pointer ${
                mode === 'magic'
                  ? 'bg-white/[0.1] text-[#f3efe6]'
                  : 'text-[#878279] hover:text-[#c6c0b4]'
              }`}
            >
              Magic Link
            </button>
            <button
              type="button"
              onClick={() => setMode('password')}
              className={`flex-1 rounded-lg py-2 text-xs font-medium transition cursor-pointer ${
                mode === 'password'
                  ? 'bg-white/[0.1] text-[#f3efe6]'
                  : 'text-[#878279] hover:text-[#c6c0b4]'
              }`}
            >
              Email & Password
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-[#c6c0b4]"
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
                className="mt-1.5 w-full rounded-xl border border-white/12 bg-black/30 px-3.5 py-2.5 text-sm text-[#f3efe6] placeholder:text-[#878279] focus:border-violet-400/60 focus:outline-none"
              />
            </div>

            {mode === 'password' && (
              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium text-[#c6c0b4]"
                >
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="mt-1.5 w-full rounded-xl border border-white/12 bg-black/30 px-3.5 py-2.5 text-sm text-[#f3efe6] placeholder:text-[#878279] focus:border-violet-400/60 focus:outline-none"
                />
              </div>
            )}

            {error && (
              <p className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                {error}
              </p>
            )}
            {status && (
              <p className="rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                {status}
              </p>
            )}

            <Button type="submit" disabled={loading} className="w-full">
              <Mail className="h-4 w-4" />
              {loading
                ? 'Working…'
                : mode === 'magic'
                  ? 'Send Magic Link'
                  : 'Sign In'}
            </Button>
          </form>

          <div className="my-5 flex items-center gap-3 text-xs text-[#878279]">
            <div className="h-px flex-1 bg-white/10" />
            <span>or</span>
            <div className="h-px flex-1 bg-white/10" />
          </div>

          <Button
            type="button"
            variant="secondary"
            onClick={handleGoogle}
            className="w-full"
          >
            Continue with Google
          </Button>

          <p className="mt-5 flex items-center justify-center gap-1.5 text-[11px] text-[#878279]">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-300/70" />
            No personality profiling. Observed reasoning behavior only.
          </p>
        </Card>
      </div>
    </div>
  );
};
