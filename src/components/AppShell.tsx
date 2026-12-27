import { LogOut, Sparkles, User } from 'lucide-react';
import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { IS_DEV_MOCK_MODE } from '../lib/auth.js';
import { AmbientBackdrop, type AmbientBackdropProps } from '../visuals/AmbientBackdrop.js';

export interface AppShellProps {
  backdropTone?: AmbientBackdropProps['tone'];
  onSignOut: () => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  backdropTone = 'arena',
  onSignOut,
  children,
}) => {
  const location = useLocation();

  return (
    <div className="relative min-h-screen text-[#f3efe6]">
      <AmbientBackdrop tone={backdropTone} />

      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#07090e]/75 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              to="/"
              className="font-display text-2xl font-semibold tracking-wide text-[#f3efe6] hover:text-white"
            >
              TAFAKKUR
            </Link>
            {IS_DEV_MOCK_MODE && (
              <span className="font-mono-code inline-flex items-center gap-1 rounded-full border border-violet-300/35 bg-violet-400/15 px-2.5 py-0.5 text-[10px] font-medium tracking-wider text-violet-200 uppercase">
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
                  ? 'bg-white/[0.09] text-[#f3efe6]'
                  : 'text-[#c6c0b4] hover:text-[#f3efe6]'
              }`}
            >
              Today
            </Link>
            <Link
              to="/profile"
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                location.pathname === '/profile'
                  ? 'bg-white/[0.09] text-[#f3efe6]'
                  : 'text-[#c6c0b4] hover:text-[#f3efe6]'
              }`}
            >
              <User className="h-4 w-4" />
              Profile
            </Link>
            <button
              type="button"
              onClick={onSignOut}
              title="Sign out"
              className="ml-1 inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs text-[#878279] transition hover:bg-white/[0.06] hover:text-[#f3efe6] cursor-pointer"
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
