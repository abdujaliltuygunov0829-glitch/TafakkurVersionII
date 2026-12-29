// =============================================================================
// src/components/AppShell.tsx
// Editorial 4-slot responsive navigation (Collapsible Desktop 224px left rail /
// Mobile bottom tab bar): Home, Debate, Journal, Profile.
// - Smoothly collapses off to the left on desktop (persisted in localStorage
//   `tafakkur_sidebar_collapsed`, toggled via header button or Ctrl/Cmd+B),
//   collapsing occupied width to 0 so the main canvas re-centers cleanly.
// - NEVER sets transform/filter/contain/backdrop-filter on <main> or any
//   ancestor wrapping route outlets (preserves position: fixed modals/Focus Desk).
// - Hides navigation chrome completely inside `/debates/:id`.
// - Smart `Debate` tab NEVER silently calls POST /api/debates: navigates to the
//   latest in-progress debate from cache if one exists, else `/` (Home).
// =============================================================================

import {
  BookOpen,
  House,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Scale,
  Sparkles,
  User,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { apiSwrCache } from '../lib/api/client.js';
import type { DebateSummaryItem } from '../lib/api/types.js';
import { IS_DEV_MOCK_MODE } from '../lib/auth.js';
import { TafakkurLogo } from '../visuals/TafakkurLogo.js';

export interface AppShellProps {
  onSignOut: () => void;
  onReplayIntro?: () => void;
  children: React.ReactNode;
}

const SIDEBAR_STORAGE_KEY = 'tafakkur_sidebar_collapsed';

const ACTIVE_SESSION_STATUSES = new Set([
  'INTRO',
  'ROUND_1',
  'SWITCH',
  'ROUND_2',
  'STEELMAN',
  'EVALUATING',
]);

function readCollapsedPref(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeCollapsedPref(collapsed: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(collapsed));
  } catch {
    // Ignore storage write failures in private browsing modes
  }
}

function isEditableFocus(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

function findLatestActiveDebate(): DebateSummaryItem | null {
  const cached50 = apiSwrCache.peek<{ debates: readonly DebateSummaryItem[] }>(
    'debates:50:0',
  )?.data.debates;
  const cached20 = apiSwrCache.peek<{ debates: readonly DebateSummaryItem[] }>(
    'debates:20:0',
  )?.data.debates;
  const list = cached50 ?? cached20 ?? [];
  return list.find((d) => ACTIVE_SESSION_STATUSES.has(d.status)) ?? null;
}

export const AppShell: React.FC<AppShellProps> = ({
  onSignOut,
  onReplayIntro,
  children,
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarCollapsed, setSidebarCollapsed] =
    useState<boolean>(readCollapsedPref);

  // Distraction-free immersive session inside `/debates/:id` (NOT `/report`)
  const isImmersiveSession = /^\/debates\/[^/]+\/?$/.test(location.pathname);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      writeCollapsedPref(next);
      return next;
    });
  }, []);

  // Desktop quality-of-life shortcut: Ctrl/Cmd + B toggles left rail
  // Ignored inside inputs/textareas/selects/contentEditable and in immersive debate mode
  useEffect(() => {
    if (isImmersiveSession) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        e.key.toLowerCase() === 'b'
      ) {
        if (window.innerWidth < 900) return;
        if (isEditableFocus(e.target) || isEditableFocus(document.activeElement)) {
          return;
        }
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isImmersiveSession, toggleSidebar]);

  if (isImmersiveSession) {
    return <div className="min-h-screen">{children}</div>;
  }

  const isHome = location.pathname === '/';
  const isJournal = location.pathname === '/journal';
  const isProfile =
    location.pathname === '/profile' || location.pathname === '/settings';

  const handleDebateNav = () => {
    const active = findLatestActiveDebate();
    if (active) {
      navigate(`/debates/${active.id}`);
    } else {
      navigate('/');
    }
  };

  const desktopTabIndex = sidebarCollapsed ? -1 : undefined;

  return (
    <div
      className={`editorial-canvas for-side editorial-with-nav${
        sidebarCollapsed ? ' nav-collapsed' : ''
      }`}
    >
      {/* Desktop Expand Button (visible only when collapsed at >= 900px) */}
      {sidebarCollapsed && (
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label="Open menu"
          title="Open menu (Ctrl+B)"
          aria-expanded={false}
          aria-controls="desktop-sidebar-nav"
          className="fixed top-4 left-4 z-40 hidden min-[900px]:grid h-10 w-10 place-items-center rounded border border-[#f3eee6]/18 bg-[#1d0857] text-[#cdc5e8] transition hover:border-[#f3eee6]/45 hover:text-[#f3eee6] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3eee6]"
        >
          <PanelLeftOpen size={18} strokeWidth={1.6} />
        </button>
      )}

      <nav
        id="desktop-sidebar-nav"
        className={`editorial-nav${sidebarCollapsed ? ' is-collapsed' : ''}`}
        aria-label="Main navigation"
      >
        {/* Desktop left rail content (hidden from tab order & AT when collapsed) */}
        <div
          className="hidden min-[900px]:block"
          aria-hidden={sidebarCollapsed ? true : undefined}
        >
          <div className="mb-7 flex items-center justify-between gap-2 pl-2.5 pr-1">
            <Link
              to="/"
              tabIndex={desktopTabIndex}
              onDoubleClick={(e) => {
                e.preventDefault();
                onReplayIntro?.();
              }}
              title="Double-click to replay intro"
              className="inline-flex items-center rounded focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f3eee6]"
            >
              <TafakkurLogo mode="idle" size="sm" />
            </Link>

            <button
              type="button"
              tabIndex={desktopTabIndex}
              onClick={toggleSidebar}
              aria-label="Collapse menu"
              title="Collapse menu (Ctrl+B)"
              aria-expanded={!sidebarCollapsed}
              aria-controls="desktop-sidebar-nav"
              className="grid h-8 w-8 shrink-0 place-items-center rounded text-[#9e93c4] transition hover:bg-[#f3eee6]/8 hover:text-[#f3eee6] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3eee6]"
            >
              <PanelLeftClose size={17} strokeWidth={1.6} />
            </button>
          </div>

          {IS_DEV_MOCK_MODE && (
            <div className="mb-5 px-2.5">
              <span className="font-mono-code inline-flex items-center gap-1 rounded border border-[#a855f7]/45 bg-[#9333ea]/20 px-2 py-0.5 text-[10px] font-medium tracking-wider text-[#f0abfc] uppercase">
                <Sparkles className="h-3 w-3" />
                Demo Mock
              </span>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <Link
              to="/"
              tabIndex={desktopTabIndex}
              aria-current={isHome ? 'page' : undefined}
              className={`flex items-center gap-3.5 rounded px-3.5 py-2.5 text-[15px] transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3eee6] ${
                isHome
                  ? 'bg-[#f3eee6]/10 font-medium text-[#f3eee6]'
                  : 'text-[#cdc5e8] hover:bg-[#f3eee6]/5 hover:text-[#f3eee6]'
              }`}
            >
              <House size={20} strokeWidth={1.6} />
              <span>Home</span>
            </Link>

            <button
              type="button"
              tabIndex={desktopTabIndex}
              onClick={handleDebateNav}
              className="my-1 flex items-center gap-3.5 rounded border border-[#f3eee6]/22 px-3.5 py-2.5 text-left text-[15px] font-medium text-[#f3eee6] transition hover:border-[#f3eee6]/50 hover:bg-[#f3eee6]/8 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3eee6]"
            >
              <Scale size={20} strokeWidth={1.6} />
              <span>Debate</span>
            </button>

            <Link
              to="/journal"
              tabIndex={desktopTabIndex}
              aria-current={isJournal ? 'page' : undefined}
              className={`flex items-center gap-3.5 rounded px-3.5 py-2.5 text-[15px] transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3eee6] ${
                isJournal
                  ? 'bg-[#f3eee6]/10 font-medium text-[#f3eee6]'
                  : 'text-[#cdc5e8] hover:bg-[#f3eee6]/5 hover:text-[#f3eee6]'
              }`}
            >
              <BookOpen size={20} strokeWidth={1.6} />
              <span>Journal</span>
            </Link>

            <Link
              to="/profile"
              tabIndex={desktopTabIndex}
              aria-current={isProfile ? 'page' : undefined}
              className={`flex items-center gap-3.5 rounded px-3.5 py-2.5 text-[15px] transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3eee6] ${
                isProfile
                  ? 'bg-[#f3eee6]/10 font-medium text-[#f3eee6]'
                  : 'text-[#cdc5e8] hover:bg-[#f3eee6]/5 hover:text-[#f3eee6]'
              }`}
            >
              <User size={20} strokeWidth={1.6} />
              <span>Profile</span>
            </Link>
          </div>
        </div>

        {/* Desktop bottom Sign Out */}
        <div
          className="hidden min-[900px]:block border-t border-[#f3eee6]/14 pt-3"
          aria-hidden={sidebarCollapsed ? true : undefined}
        >
          <button
            type="button"
            tabIndex={desktopTabIndex}
            onClick={onSignOut}
            className="flex w-full items-center gap-3 rounded px-3.5 py-2 text-sm text-[#9e93c4] transition hover:bg-[#f3eee6]/5 hover:text-[#f3eee6] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3eee6]"
          >
            <LogOut size={16} strokeWidth={1.6} />
            <span>Sign out</span>
          </button>
        </div>

        {/* Mobile 4-slot bottom tab bar (completely unaffected by desktop collapse) */}
        <Link
          to="/"
          aria-current={isHome ? 'page' : undefined}
          className={`flex min-[900px]:hidden flex-col items-center gap-1 py-1 text-xs transition ${
            isHome ? 'text-[#f3eee6]' : 'text-[#9e93c4]'
          }`}
        >
          <House size={21} strokeWidth={1.6} />
          <span>Home</span>
        </Link>

        <button
          type="button"
          onClick={handleDebateNav}
          className="flex min-[900px]:hidden flex-col items-center gap-1 py-1 text-xs text-[#f3eee6] cursor-pointer"
        >
          <span className="-mt-4 grid h-11 w-11 place-items-center rounded-full bg-[#f3eee6] text-[#1d0857] shadow-[0_6px_18px_rgba(7,2,24,0.55)]">
            <Scale size={20} strokeWidth={1.7} />
          </span>
          <span>Debate</span>
        </button>

        <Link
          to="/journal"
          aria-current={isJournal ? 'page' : undefined}
          className={`flex min-[900px]:hidden flex-col items-center gap-1 py-1 text-xs transition ${
            isJournal ? 'text-[#f3eee6]' : 'text-[#9e93c4]'
          }`}
        >
          <BookOpen size={21} strokeWidth={1.6} />
          <span>Journal</span>
        </Link>

        <Link
          to="/profile"
          aria-current={isProfile ? 'page' : undefined}
          className={`flex min-[900px]:hidden flex-col items-center gap-1 py-1 text-xs transition ${
            isProfile ? 'text-[#f3eee6]' : 'text-[#9e93c4]'
          }`}
        >
          <User size={21} strokeWidth={1.6} />
          <span>Profile</span>
        </Link>
      </nav>

      <main className="min-h-screen">{children}</main>
    </div>
  );
};
