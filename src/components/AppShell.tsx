import { LogOut, Sparkles, User } from 'lucide-react';
import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { IS_DEV_MOCK_MODE } from '../lib/auth.js';
import { AmbientBackdrop, type AmbientBackdropProps } from '../visuals/AmbientBackdrop.js';
import { TafakkurLogo } from '../visuals/TafakkurLogo.js';

export interface AppShellProps {
  backdropTone?: AmbientBackdropProps['tone'];
  onSignOut: () => void;
  onReplayIntro?: () => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  backdropTone = 'arena',
  onSignOut,
  onReplayIntro,
  children,
}) => {
  const location = useLocation();

  return (
    <div className="relative min-h-screen text-[#f4f1fc]">
      <AmbientBackdrop tone={backdropTone} />

      <header className="sticky top-0 z-30 border-b border-[#c4b5fd]/14 bg-[#140542]/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              to="/"
              onDoubleClick={(e) => {
                e.preventDefault();
                onReplayIntro?.();
              }}
              title="Double-click to replay intro"
              className="group inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7] rounded-lg px-1 py-0.5"
            >
              <TafakkurLogo mode="idle" size="sm" />
            </Link>
            {IS_DEV_MOCK_MODE && (
              <span className="font-mono-code inline-flex items-center gap-1 rounded-full border border-[#a855f7]/45 bg-[#9333ea]/22 px-2.5 py-0.5 text-[10px] font-medium tracking-wider text-[#f0abfc] uppercase">
                <Sparkles className="h-3 w-3" />
                Demo Mock
              </span>
            )}
          </div>

          <nav className="flex items-center gap-1 sm:gap-2">
            <Link
              to="/"
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                location.pathname === '/'
                  ? 'bg-white/[0.12] text-white'
                  : 'text-[#cdc5e8] hover:text-white'
              }`}
            >
              Today
            </Link>
            <Link
              to="/profile"
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                location.pathname === '/profile'
                  ? 'bg-white/[0.12] text-white'
                  : 'text-[#cdc5e8] hover:text-white'
              }`}
            >
              <User className="h-4 w-4" />
              Profile
            </Link>
            <button
              type="button"
              onClick={onSignOut}
              title="Sign out"
              className="ml-1 inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs text-[#9589bd] transition hover:bg-white/[0.08] hover:text-white cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
};
