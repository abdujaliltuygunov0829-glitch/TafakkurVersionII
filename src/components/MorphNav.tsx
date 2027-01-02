// =============================================================================
// src/components/MorphNav.tsx
// Single unified frosted-glass, two-stage morphing Navigation Bar -> Panel.
//   - Rendered as a sibling `position: fixed` element OUTSIDE `<main>` so
//     `<ArgumentComposer />` and Focus Desk never inherit transform/filter traps.
//   - Stage 1 (Width):  0.65s cubic-bezier(0.2, 0, 0, 1) 0s -> min(400px, 100vw-24px)
//   - Stage 2 (Height): 0.65s cubic-bezier(0.3, 0.65, 0.05, 1) 0.12s -> measured fit
//   - Links entrance:   1s cubic-bezier(0.19, 1, 0.22, 1), staggered 0.06s apart
//   - Hover focus:      all 5 links flush-left at rest; dash slides in strictly
//                       on hover / :focus-visible while sibling links dim
//   - Public locales:   `PUBLIC_LOCALES` (`EN | OʻZ` only)
// =============================================================================

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useI18n } from '../i18n/I18nProvider.js';
import { PUBLIC_LOCALES } from '../i18n/types.js';

export interface MorphNavProps {
  readonly onSignOut: () => void;
}

const BAR_HEIGHT_PX = 54;
const SHELL_BORDER_VERTICAL_PX = 2; // 1px top + 1px bottom border-box offset
const PANEL_ID = 'tafakkur-morph-nav-panel';

export const MorphNav: React.FC<MorphNavProps> = ({ onSignOut }) => {
  const location = useLocation();
  const { locale, setLocale, t } = useI18n();

  const [isOpen, setIsOpen] = useState(false);
  const [measuredHeight, setMeasuredHeight] = useState<number>(380);

  const toggleBtnRef = useRef<HTMLButtonElement | null>(null);
  const panelInnerRef = useRef<HTMLDivElement | null>(null);
  const prevOpenRef = useRef(false);

  const closeMenu = useCallback(() => {
    setIsOpen(false);
  }, []);

  // Automatically close panel on route change
  useEffect(() => {
    setIsOpen(false);
  }, [location.pathname]);

  // Close on Escape and return focus cleanly to the Menu/Close button
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  useEffect(() => {
    if (prevOpenRef.current && !isOpen) {
      toggleBtnRef.current?.focus();
    }
    prevOpenRef.current = isOpen;
  }, [isOpen]);

  // Measure natural expanded panel height including bar + 2px border-box offset
  // so the panel fits snugly with zero native scrollbar.
  useLayoutEffect(() => {
    const el = panelInnerRef.current;
    if (!el) return;

    const update = () => {
      const next =
        Math.ceil(el.scrollHeight) + BAR_HEIGHT_PX + SHELL_BORDER_VERTICAL_PX;
      if (next > BAR_HEIGHT_PX + SHELL_BORDER_VERTICAL_PX) {
        setMeasuredHeight(next);
      }
    };

    update();

    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [locale]);

  const isHome = location.pathname === '/';
  const isCommunity = location.pathname === '/community';
  const isDebate =
    location.pathname === '/debate' || location.pathname.startsWith('/debates/');
  const isJournal = location.pathname === '/journal';
  const isProfile = location.pathname === '/profile';
  const isSettings = location.pathname === '/settings';

  const primaryLinks = [
    { key: 'home', to: '/', label: t.nav.home, active: isHome },
    { key: 'community', to: '/community', label: t.nav.community, active: isCommunity },
    { key: 'debate', to: '/debate', label: t.nav.debate, active: isDebate },
    { key: 'journal', to: '/journal', label: t.nav.journal, active: isJournal },
    { key: 'profile', to: '/profile', label: t.nav.profile, active: isProfile },
  ] as const;

  const panelTabIndex = isOpen ? 0 : -1;

  return (
    <>
      {/* Frosted click-outside backdrop scrim (softens bright page content behind open menu) */}
      <div
        aria-hidden="true"
        data-open={isOpen ? 'true' : 'false'}
        onClick={closeMenu}
        className="morph-nav-scrim"
      />

      {/* Single unified frosted-glass shell morphing smoothly from bar -> panel */}
      <nav
        aria-label={t.nav.mainNavigation}
        data-open={isOpen ? 'true' : 'false'}
        style={
          {
            '--morph-open-height': `${measuredHeight}px`,
          } as React.CSSProperties
        }
        className="morph-nav-shell"
      >
        {/* Expanded Panel Content (clipped cleanly by shell overflow: hidden when collapsed) */}
        <div
          id={PANEL_ID}
          aria-hidden={!isOpen}
          className="morph-nav-panel"
        >
          <div ref={panelInnerRef} className="morph-nav-panel-inner px-6 pt-6 pb-2">
            {/* 5 Primary Editorial Links (strictly flush-left at rest; dash on hover/focus only) */}
            <ul className="morph-nav-primary-list flex flex-col gap-1">
              {primaryLinks.map((item, idx) => (
                <li
                  key={item.key}
                  className="morph-nav-stagger-item"
                  style={{ '--item-idx': idx } as React.CSSProperties}
                >
                  <Link
                    to={item.to}
                    tabIndex={panelTabIndex}
                    aria-current={item.active ? 'page' : undefined}
                    data-active={item.active ? 'true' : 'false'}
                    onClick={closeMenu}
                    className={`morph-nav-primary-link font-display inline-flex items-center text-[clamp(28px,4.4vh,42px)] leading-[1.12] font-medium tracking-[-0.02em] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f3eee6] ${
                      item.active ? 'text-[#f3eee6]' : 'text-[#f3eee6]/72 hover:text-[#f3eee6]'
                    }`}
                  >
                    <span className="morph-nav-dash" aria-hidden="true" />
                    <span>{item.label}</span>
                  </Link>
                </li>
              ))}
            </ul>

            {/* Balanced Horizontal Secondary Strip (generous breathing room around divider) */}
            <div
              className="morph-nav-stagger-item mt-6 border-t border-[#f3eee6]/12 pt-5 pb-4"
              style={{ '--item-idx': primaryLinks.length } as React.CSSProperties}
            >
              <div className="flex items-center justify-between gap-4 text-[13px] leading-snug">
                <div className="flex items-center gap-3">
                  <Link
                    to="/settings"
                    tabIndex={panelTabIndex}
                    aria-current={isSettings ? 'page' : undefined}
                    onClick={closeMenu}
                    className={`transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f3eee6] ${
                      isSettings
                        ? 'text-[#f3eee6]'
                        : 'text-[#f3eee6]/68 hover:text-[#f3eee6]'
                    }`}
                  >
                    {t.settings.title}
                  </Link>
                  <span aria-hidden="true" className="text-[#f3eee6]/25">
                    ·
                  </span>
                  <button
                    type="button"
                    tabIndex={panelTabIndex}
                    onClick={() => {
                      closeMenu();
                      onSignOut();
                    }}
                    className="cursor-pointer text-[#f3eee6]/68 transition-colors hover:text-[#f3eee6] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f3eee6]"
                  >
                    {t.nav.signOut}
                  </button>
                </div>

                {/* Compact inline EN / OʻZ toggle (PUBLIC_LOCALES only) */}
                <div
                  role="radiogroup"
                  aria-label={t.nav.languageMenuLabel}
                  className="inline-flex items-center gap-2 text-[12px] tracking-[0.06em]"
                >
                  {PUBLIC_LOCALES.map((loc, i) => {
                    const selected = locale === loc;
                    return (
                      <React.Fragment key={loc}>
                        {i > 0 && (
                          <span
                            aria-hidden="true"
                            className="text-[#f3eee6]/25"
                          >
                            /
                          </span>
                        )}
                        <button
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          tabIndex={panelTabIndex}
                          onClick={() => setLocale(loc)}
                          className={`cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f3eee6] ${
                            selected
                              ? 'font-medium text-[#f3eee6]'
                              : 'text-[#f3eee6]/48 hover:text-[#f3eee6]/85'
                          }`}
                        >
                          {t.app.localeShort[loc]}
                        </button>
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Compact Persistent Bottom Bar (clean wordmark + ivory pill, zero record-ring) */}
        <div className="morph-nav-bar flex h-[54px] shrink-0 items-center justify-between pl-5 pr-2">
          <Link
            to="/"
            onClick={closeMenu}
            aria-label={t.nav.home}
            className="inline-flex items-baseline gap-0.5 text-[16px] leading-none font-semibold tracking-[-0.02em] text-[#f3eee6] transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f3eee6]"
          >
            <span className="font-wordmark">tafakkur</span>
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-1.5 rounded-full bg-[#ef233c]"
            />
          </Link>

          <button
            ref={toggleBtnRef}
            type="button"
            aria-expanded={isOpen}
            aria-controls={PANEL_ID}
            onClick={() => setIsOpen((v) => !v)}
            className="relative inline-flex h-9 min-w-[78px] cursor-pointer items-center justify-center rounded-full bg-[#f3eee6] px-4 text-[13px] font-medium tracking-[0.01em] text-[#1d0857] transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[#f3eee6]"
          >
            <span
              aria-hidden={isOpen}
              className={`transition-all duration-200 ${
                isOpen
                  ? 'pointer-events-none translate-y-[-3px] opacity-0'
                  : 'translate-y-0 opacity-100'
              }`}
            >
              {t.nav.menu}
            </span>
            <span
              aria-hidden={!isOpen}
              className={`absolute inset-0 flex items-center justify-center transition-all duration-200 ${
                isOpen
                  ? 'translate-y-0 opacity-100'
                  : 'pointer-events-none translate-y-[3px] opacity-0'
              }`}
            >
              {t.nav.close}
            </span>
          </button>
        </div>
      </nav>
    </>
  );
};
