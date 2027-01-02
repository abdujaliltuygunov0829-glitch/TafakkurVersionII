// =============================================================================
// src/components/AppShell.tsx
// Full-bleed editorial shell with:
//   - Unboxed top-left `<TafakkurLogo />` brand anchor on non-arena pages.
//   - Unified frosted-glass two-stage `<MorphNav />` rendered as a sibling
//     `position: fixed` element OUTSIDE `<main>`.
//   - Hidden completely on immersive arena routes (`/debates/:id`) so
//     `<ArgumentComposer />`, Focus Desk, and mobile keyboards stay unobstructed.
//   - NEVER sets transform/filter/backdrop-filter/contain on `<main>` or
//     `.editorial-canvas`.
// =============================================================================

import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useI18n } from '../i18n/I18nProvider.js';
import { TafakkurLogo } from '../visuals/TafakkurLogo.js';
import { MorphNav } from './MorphNav.js';

export interface AppShellProps {
  onSignOut: () => void;
  onReplayIntro?: () => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  onSignOut,
  onReplayIntro,
  children,
}) => {
  const location = useLocation();
  const { t } = useI18n();

  // Distraction-free immersive session inside `/debates/:id` (NOT `/report`)
  const isImmersiveSession = /^\/debates\/[^/]+\/?$/.test(location.pathname);

  if (isImmersiveSession) {
    return <div className="min-h-screen">{children}</div>;
  }

  return (
    <div className="editorial-canvas for-side">
      {/* Subtle unboxed top-left brand anchor (reclaims full-bleed canvas) */}
      <div className="mx-auto max-w-[1080px] px-6 pt-5 sm:px-10 lg:pt-7">
        <Link
          to="/"
          onDoubleClick={(e) => {
            e.preventDefault();
            onReplayIntro?.();
          }}
          title={t.nav.replayIntroHint}
          className="inline-flex items-center rounded focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f3eee6]"
        >
          <TafakkurLogo mode="idle" size="sm" />
        </Link>
      </div>

      {/* Extra bottom padding ensures scrolled footers never crowd the floating pill */}
      <main className="min-h-screen pb-32">{children}</main>

      {/* Sibling fixed floating morphing bar -> panel (OUTSIDE <main>) */}
      <MorphNav onSignOut={onSignOut} />
    </div>
  );
};
