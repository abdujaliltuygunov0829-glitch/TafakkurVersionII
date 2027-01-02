// =============================================================================
// src/components/SpatialMotion.tsx
// Glide-inspired Spatial Motion System built on `motion/react`:
//   1. SpatialMotionProvider + sibling Portal morph overlay ("Card becomes page"
//      & "Back goes back" — ZERO transform/filter ever placed on <main> or any
//      ancestor wrapping <ArgumentComposer />!).
//   2. OriginMenu / OriginPopover ("Menus start at their button") using
//      AnimatePresence + dynamic button-anchored transformOrigin + focus return.
//   3. LanguageSegmentedToggle & LanguageOriginButton with sliding `layoutId` pills.
// Respects `prefers-reduced-motion` globally.
// =============================================================================

import { Check, Globe } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  useLocation,
  useNavigate,
  useNavigationType,
  type NavigateOptions,
} from 'react-router-dom';
import {
  PUBLIC_LOCALES,
  type Locale,
} from '../i18n/types.js';
import { useI18n } from '../i18n/I18nProvider.js';
import {
  captureElementGeometry,
  findVisibleSpatialElement,
  getViewportRect,
  ORIGIN_MENU_EASE,
  PILL_TRANSITION,
  pulseSpatialArrival,
  SPATIAL_DURATIONS,
  SPATIAL_MORPH_EASE,
  type ActiveMorphOverlay,
  type SpatialHistoryEntry,
  type SpatialRect,
} from '../lib/spatialNav.js';

// =============================================================================
// 1. Spatial Card <-> Page Morph Context & Ephemeral Sibling Overlay
// =============================================================================

export interface SpatialForwardOptions {
  readonly spatialId: string;
  readonly element?: HTMLElement | null;
  readonly title?: string;
  readonly navOptions?: NavigateOptions;
}

export interface SpatialBackOptions {
  readonly spatialId?: string;
  readonly sourceElement?: HTMLElement | null;
  readonly title?: string;
  readonly navOptions?: NavigateOptions;
}

export interface SpatialNavContextValue {
  readonly navigateFromCard: (
    to: string,
    options: SpatialForwardOptions,
  ) => void;
  readonly navigateBackToCard: (
    fallbackTo: string,
    options?: SpatialBackOptions,
  ) => void;
  readonly recordSpatialOrigin: (entry: Omit<SpatialHistoryEntry, 'sourceRoute'> & { sourceRoute?: string }) => void;
  readonly peekLastSpatialId: (destRoute?: string) => string | null;
}

const SpatialNavContext = createContext<SpatialNavContextValue | null>(null);

export const SpatialMotionProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const navType = useNavigationType();
  const prefersReduced = useReducedMotion();

  const historyStackRef = useRef<SpatialHistoryEntry[]>([]);
  const overlaySeqRef = useRef(0);
  const pendingBackRef = useRef<{
    readonly spatialId: string;
    readonly fromRect: SpatialRect;
    readonly bgColor: string;
    readonly borderColor: string;
    readonly title?: string;
  } | null>(null);

  const [overlay, setOverlay] = useState<ActiveMorphOverlay | null>(null);

  const recordSpatialOrigin = useCallback(
    (entry: Omit<SpatialHistoryEntry, 'sourceRoute'> & { sourceRoute?: string }) => {
      const next: SpatialHistoryEntry = {
        spatialId: entry.spatialId,
        sourceRoute: entry.sourceRoute ?? location.pathname,
        destRoute: entry.destRoute,
        title: entry.title,
      };
      historyStackRef.current = [...historyStackRef.current.slice(-15), next];
    },
    [location.pathname],
  );

  const peekLastSpatialId = useCallback(
    (destRoute?: string): string | null => {
      const stack = historyStackRef.current;
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        const entry = stack[i]!;
        if (!destRoute || entry.destRoute === destRoute) {
          return entry.spatialId;
        }
      }
      return null;
    },
    [],
  );

  const triggerBackMorphToTarget = useCallback(
    (params: {
      readonly spatialId: string;
      readonly fromRect: SpatialRect;
      readonly bgColor: string;
      readonly borderColor: string;
      readonly title?: string;
    }) => {
      const targetEl = findVisibleSpatialElement(params.spatialId);
      if (targetEl) {
        const { rect: targetRect, style: targetStyle } =
          captureElementGeometry(targetEl);
        const key = ++overlaySeqRef.current;
        setOverlay({
          key,
          spatialId: params.spatialId,
          direction: 'back',
          fromRect: params.fromRect,
          toRect: targetRect,
          fromRadius: '0px',
          toRadius: targetStyle.borderRadius,
          bgColor: params.bgColor,
          borderColor: targetStyle.borderColor,
          title: params.title,
        });
        window.setTimeout(
          () => pulseSpatialArrival(targetEl),
          prefersReduced ? 20 : Math.round(SPATIAL_DURATIONS.backSec * 820),
        );
      } else {
        // Cold deep-link or scrolled-off card: graceful centered settle fade
        const vp = getViewportRect();
        const insetW = Math.min(vp.width * 0.88, 680);
        const insetH = Math.min(vp.height * 0.72, 460);
        const key = ++overlaySeqRef.current;
        setOverlay({
          key,
          spatialId: params.spatialId,
          direction: 'back',
          fromRect: params.fromRect,
          toRect: {
            top: (vp.height - insetH) / 2,
            left: (vp.width - insetW) / 2,
            width: insetW,
            height: insetH,
          },
          fromRadius: '0px',
          toRadius: '8px',
          bgColor: params.bgColor,
          borderColor: params.borderColor,
          title: params.title,
        });
      }
    },
    [prefersReduced],
  );

  const navigateFromCard = useCallback(
    (to: string, options: SpatialForwardOptions) => {
      recordSpatialOrigin({
        spatialId: options.spatialId,
        sourceRoute: location.pathname,
        destRoute: to,
        title: options.title,
      });

      const el =
        options.element ?? findVisibleSpatialElement(options.spatialId);
      if (el && !prefersReduced) {
        const { rect, style } = captureElementGeometry(el);
        const key = ++overlaySeqRef.current;
        setOverlay({
          key,
          spatialId: options.spatialId,
          direction: 'forward',
          fromRect: rect,
          toRect: getViewportRect(),
          fromRadius: style.borderRadius,
          toRadius: '0px',
          bgColor: style.bgColor,
          borderColor: style.borderColor,
          title: options.title,
        });
      }

      navigate(to, options.navOptions);
    },
    [location.pathname, navigate, prefersReduced, recordSpatialOrigin],
  );

  const navigateBackToCard = useCallback(
    (fallbackTo: string, options?: SpatialBackOptions) => {
      // Find & pop matching spatial entry
      const stack = [...historyStackRef.current];
      let matched: SpatialHistoryEntry | undefined;
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        const item = stack[i]!;
        if (
          (options?.spatialId && item.spatialId === options.spatialId) ||
          item.destRoute === location.pathname ||
          item.sourceRoute === fallbackTo
        ) {
          matched = item;
          stack.splice(i, 1);
          break;
        }
      }
      historyStackRef.current = stack;

      const spatialId = options?.spatialId ?? matched?.spatialId ?? '';
      const targetRoute = fallbackTo;

      if (spatialId && !prefersReduced) {
        const fromGeo = options?.sourceElement
          ? captureElementGeometry(options.sourceElement)
          : {
              rect: getViewportRect(),
              style: {
                borderRadius: '0px',
                bgColor: '#1d0857',
                borderColor: 'rgba(243, 238, 230, 0.2)',
              },
            };

        pendingBackRef.current = {
          spatialId,
          fromRect: fromGeo.rect,
          bgColor: fromGeo.style.bgColor,
          borderColor: fromGeo.style.borderColor,
          title: options?.title ?? matched?.title,
        };
      }

      navigate(targetRoute, options?.navOptions);
    },
    [location.pathname, navigate, prefersReduced],
  );

  // Execute pending back-to-card morph once destination route paints,
  // OR catch browser `popstate` (navType === 'POP') cleanly.
  useEffect(() => {
    const pending = pendingBackRef.current;
    if (pending) {
      pendingBackRef.current = null;
      let raf2 = 0;
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          triggerBackMorphToTarget(pending);
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
      };
    }

    if (navType === 'POP' && !prefersReduced) {
      const stack = [...historyStackRef.current];
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        const item = stack[i]!;
        if (item.sourceRoute === location.pathname) {
          stack.splice(i, 1);
          historyStackRef.current = stack;
          const raf = window.requestAnimationFrame(() => {
            triggerBackMorphToTarget({
              spatialId: item.spatialId,
              fromRect: getViewportRect(),
              bgColor: '#1d0857',
              borderColor: 'rgba(243, 238, 230, 0.2)',
              title: item.title,
            });
          });
          return () => window.cancelAnimationFrame(raf);
        }
      }
    }
    return undefined;
  }, [location.pathname, navType, prefersReduced, triggerBackMorphToTarget]);

  const value = useMemo<SpatialNavContextValue>(
    () => ({
      navigateFromCard,
      navigateBackToCard,
      recordSpatialOrigin,
      peekLastSpatialId,
    }),
    [
      navigateFromCard,
      navigateBackToCard,
      recordSpatialOrigin,
      peekLastSpatialId,
    ],
  );

  const portalTarget =
    typeof document !== 'undefined' ? document.body : null;

  return (
    <SpatialNavContext.Provider value={value}>
      {children}
      {portalTarget &&
        createPortal(
          <AnimatePresence>
            {overlay && (
              <motion.div
                key={overlay.key}
                aria-hidden="true"
                data-spatial-overlay={overlay.direction}
                initial={{
                  top: overlay.fromRect.top,
                  left: overlay.fromRect.left,
                  width: overlay.fromRect.width,
                  height: overlay.fromRect.height,
                  borderRadius: overlay.fromRadius,
                  opacity: overlay.direction === 'forward' ? 0.96 : 0.88,
                }}
                animate={{
                  top: overlay.toRect.top,
                  left: overlay.toRect.left,
                  width: overlay.toRect.width,
                  height: overlay.toRect.height,
                  borderRadius: overlay.toRadius,
                  opacity: 0,
                }}
                exit={{ opacity: 0 }}
                transition={{
                  duration: prefersReduced
                    ? SPATIAL_DURATIONS.reducedSec
                    : overlay.direction === 'forward'
                      ? SPATIAL_DURATIONS.forwardSec
                      : SPATIAL_DURATIONS.backSec,
                  ease: SPATIAL_MORPH_EASE,
                  opacity: {
                    duration: prefersReduced
                      ? SPATIAL_DURATIONS.reducedSec
                      : overlay.direction === 'forward'
                        ? 0.34
                        : 0.28,
                    ease: [0.3, 0, 0.8, 1],
                  },
                }}
                onAnimationComplete={() => {
                  setOverlay((curr) =>
                    curr && curr.key === overlay.key ? null : curr,
                  );
                }}
                style={{
                  position: 'fixed',
                  zIndex: 60,
                  pointerEvents: 'none',
                  backgroundColor: overlay.bgColor,
                  border: `1px solid ${overlay.borderColor}`,
                  boxShadow: '0 24px 60px -18px rgba(7, 2, 24, 0.78)',
                  overflow: 'hidden',
                }}
              >
                {overlay.title && (
                  <div className="px-6 py-5">
                    <div className="font-display truncate text-2xl text-[#f3eee6]/75">
                      {overlay.title}
                    </div>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          portalTarget,
        )}
    </SpatialNavContext.Provider>
  );
};

export function useSpatialNav(): SpatialNavContextValue {
  const ctx = useContext(SpatialNavContext);
  const navigate = useNavigate();
  if (ctx) return ctx;
  return {
    navigateFromCard: (to, options) => navigate(to, options.navOptions),
    navigateBackToCard: (fallbackTo, options) =>
      navigate(fallbackTo, options?.navOptions),
    recordSpatialOrigin: () => undefined,
    peekLastSpatialId: () => null,
  };
}

// =============================================================================
// 2. OriginMenu / OriginPopover ("3. Menus start at their button.")
// =============================================================================

export interface OriginMenuProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly anchorRef: React.RefObject<HTMLElement | null>;
  readonly align?: 'start' | 'end' | 'center';
  readonly side?: 'bottom' | 'top';
  readonly offset?: number;
  readonly widthClass?: string;
  readonly ariaLabel?: string;
  readonly role?: 'menu' | 'dialog';
  readonly showBackdrop?: boolean;
  readonly radiusClass?: string;
  readonly className?: string;
  readonly children: React.ReactNode;
}

interface ComputedPopoverPos {
  readonly top?: number;
  readonly bottom?: number;
  readonly left: number;
  readonly originX: string;
  readonly originY: 'top' | 'bottom';
  readonly driftY: number;
}

export const OriginMenu: React.FC<OriginMenuProps> = ({
  open,
  onClose,
  anchorRef,
  align = 'start',
  side = 'bottom',
  offset = 8,
  widthClass = 'w-60',
  ariaLabel,
  role = 'menu',
  showBackdrop = false,
  radiusClass = 'rounded-[14px]',
  className = '',
  children,
}) => {
  const prefersReduced = useReducedMotion();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<ComputedPopoverPos | null>(null);
  const wasOpenRef = useRef(false);

  const computePosition = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor || typeof window === 'undefined') return;
    const r = anchor.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const panelWidth = panelRef.current?.offsetWidth || 240;
    const margin = 12;

    let rawLeft = r.left;
    if (align === 'end') {
      rawLeft = r.right - panelWidth;
    } else if (align === 'center') {
      rawLeft = r.left + r.width / 2 - panelWidth / 2;
    }
    const clampedLeft = Math.max(
      margin,
      Math.min(rawLeft, vw - panelWidth - margin),
    );

    const anchorCenterX = r.left + r.width / 2;
    const originXPx = Math.max(
      12,
      Math.min(panelWidth - 12, anchorCenterX - clampedLeft),
    );

    const preferTop =
      side === 'top' || (side === 'bottom' && r.bottom + 240 > vh && r.top > 240);

    if (preferTop) {
      setPos({
        bottom: Math.max(margin, vh - r.top + offset),
        left: clampedLeft,
        originX: `${Math.round(originXPx)}px`,
        originY: 'bottom',
        driftY: 6,
      });
    } else {
      setPos({
        top: Math.max(margin, r.bottom + offset),
        left: clampedLeft,
        originX: `${Math.round(originXPx)}px`,
        originY: 'top',
        driftY: -6,
      });
    }
  }, [align, anchorRef, offset, side]);

  useLayoutEffect(() => {
    if (!open) return;
    computePosition();
    const raf = window.requestAnimationFrame(computePosition);
    window.addEventListener('resize', computePosition);
    window.addEventListener('scroll', computePosition, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', computePosition);
      window.removeEventListener('scroll', computePosition, true);
    };
  }, [open, computePosition]);

  // Restore focus cleanly to trigger button when closing
  useEffect(() => {
    if (wasOpenRef.current && !open) {
      anchorRef.current?.focus();
    }
    wasOpenRef.current = open;
  }, [open, anchorRef]);

  // Close on Escape & outside pointerdown
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [open, onClose, anchorRef]);

  const portalTarget =
    typeof document !== 'undefined' ? document.body : null;
  if (!portalTarget) return null;

  const durationOpen = prefersReduced
    ? SPATIAL_DURATIONS.reducedSec
    : SPATIAL_DURATIONS.menuOpenSec;
  const durationClose = prefersReduced
    ? SPATIAL_DURATIONS.reducedSec
    : SPATIAL_DURATIONS.menuCloseSec;

  return createPortal(
    <AnimatePresence>
      {open && pos && (
        <>
          {showBackdrop && (
            <motion.div
              key="origin-menu-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: durationClose }}
              onClick={onClose}
              className="fixed inset-0 z-50 bg-black/55"
              aria-hidden="true"
            />
          )}
          <motion.div
            key="origin-menu-panel"
            ref={panelRef}
            role={role}
            aria-label={ariaLabel}
            aria-modal={role === 'dialog' ? true : undefined}
            data-origin-menu="open"
            initial={{
              opacity: 0,
              scale: prefersReduced ? 1 : 0.9,
              y: prefersReduced ? 0 : pos.driftY,
            }}
            animate={{
              opacity: 1,
              scale: 1,
              y: 0,
              transition: { duration: durationOpen, ease: ORIGIN_MENU_EASE },
            }}
            exit={{
              opacity: 0,
              scale: prefersReduced ? 1 : 0.9,
              y: prefersReduced ? 0 : pos.driftY,
              transition: { duration: durationClose, ease: ORIGIN_MENU_EASE },
            }}
            style={{
              position: 'fixed',
              zIndex: 55,
              top: pos.top,
              bottom: pos.bottom,
              left: pos.left,
              transformOrigin: `${pos.originX} ${pos.originY}`,
            }}
            className={`${widthClass} ${radiusClass} border border-[#f3eee6]/22 bg-[#1d0857] shadow-[0_22px_54px_-14px_rgba(5,1,20,0.92)] ${className}`}
          >
            {children}
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    portalTarget,
  );
};

// =============================================================================
// 3. Language Switcher Primitives (Sliding `layoutId` Pill + Origin Popover)
// =============================================================================

export interface LanguageSegmentedToggleProps {
  readonly layoutGroupId?: string;
  readonly className?: string;
}

export const LanguageSegmentedToggle: React.FC<LanguageSegmentedToggleProps> = ({
  layoutGroupId = 'tafakkur-lang-toggle',
  className = '',
}) => {
  const { locale, setLocale, t } = useI18n();
  const prefersReduced = useReducedMotion();

  return (
    <div
      role="radiogroup"
      aria-label={t.nav.languageMenuLabel}
      data-concentric-outer="lang-segmented"
      className={`inline-flex items-center rounded-[12px] border border-[#f3eee6]/20 bg-[#f3eee6]/[0.05] p-1 ${className}`}
    >
      {PUBLIC_LOCALES.map((loc) => {
        const active = locale === loc;
        return (
          <button
            key={loc}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => setLocale(loc)}
            className={`relative rounded-[7px] px-2.5 py-1 text-[11px] font-medium tracking-wide transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3eee6] ${
              active
                ? 'text-[#1d0857]'
                : 'text-[#cdc5e8] hover:text-[#f3eee6]'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutGroupId}
                data-concentric-inner="lang-segmented-thumb"
                transition={
                  prefersReduced
                    ? { duration: SPATIAL_DURATIONS.reducedSec }
                    : PILL_TRANSITION
                }
                className="absolute inset-0 rounded-[7px] bg-[#f3eee6]"
                aria-hidden="true"
              />
            )}
            <span className="relative z-10">{t.app.localeShort[loc]}</span>
          </button>
        );
      })}
    </div>
  );
};

export interface LanguageOriginButtonProps {
  readonly align?: 'start' | 'end' | 'center';
  readonly side?: 'bottom' | 'top';
  readonly compact?: boolean;
  readonly tabIndex?: number;
}

export const LanguageOriginButton: React.FC<LanguageOriginButtonProps> = ({
  align = 'start',
  side = 'top',
  compact = false,
  tabIndex,
}) => {
  const { locale, setLocale, t } = useI18n();
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);

  const handleSelect = (next: Locale) => {
    setLocale(next);
    setOpen(false);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        tabIndex={tabIndex}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t.nav.languageMenuLabel}
        onClick={() => setOpen((v) => !v)}
        className={
          compact
            ? 'inline-flex h-8 items-center gap-1.5 rounded-full border border-[#f3eee6]/20 bg-[#f3eee6]/[0.05] px-2.5 text-[11px] font-medium text-[#cdc5e8] transition hover:border-[#f3eee6]/45 hover:text-[#f3eee6] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3eee6]'
            : 'flex w-full items-center justify-between gap-2 rounded px-3.5 py-2 text-sm text-[#cdc5e8] transition hover:bg-[#f3eee6]/6 hover:text-[#f3eee6] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3eee6]'
        }
      >
        <span className="inline-flex items-center gap-2.5 min-w-0">
          <Globe size={compact ? 13 : 16} strokeWidth={1.6} className="shrink-0" />
          <span className="truncate">
            {compact ? t.app.localeShort[locale] : t.app.localeNames[locale]}
          </span>
        </span>
        {!compact && (
          <span className="font-mono-code text-[10px] tracking-wider text-[#9e93c4] uppercase">
            {t.app.localeShort[locale]}
          </span>
        )}
      </button>

      <OriginMenu
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={btnRef}
        align={align}
        side={side}
        widthClass="w-56"
        ariaLabel={t.nav.languageMenuLabel}
        className="p-1.5"
      >
        <div className="px-2.5 py-1.5 font-mono-code text-[10px] tracking-[0.16em] text-[#9e93c4] uppercase">
          {t.app.languageLabel}
        </div>
        <div className="space-y-0.5">
          {PUBLIC_LOCALES.map((loc) => {
            const active = locale === loc;
            return (
              <button
                key={loc}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => handleSelect(loc)}
                className={`flex w-full items-center justify-between gap-2 rounded-[7px] px-2.5 py-2 text-left text-xs transition cursor-pointer ${
                  active
                    ? 'bg-[#f3eee6]/14 font-medium text-[#f3eee6]'
                    : 'text-[#cdc5e8] hover:bg-[#f3eee6]/7 hover:text-[#f3eee6]'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate">{t.app.localeNames[loc]}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="font-mono-code text-[10px] text-[#9e93c4]">
                    {t.app.localeShort[loc]}
                  </span>
                  {active && <Check size={13} className="text-[#e879f9]" />}
                </div>
              </button>
            );
          })}
        </div>
      </OriginMenu>
    </>
  );
};
