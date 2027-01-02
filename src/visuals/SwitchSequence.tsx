// =============================================================================
// src/visuals/SwitchSequence.tsx
// Signature 3-phase "The Art of Switching" ritual (before -> 1s stillness -> after)
// with smooth 1400ms full-viewport canvas transition and canonical stance colors:
//   FOR = Electric Blue (#2f7bff)  <->  AGAINST = Vivid Crimson (#ef233c)
// =============================================================================

import { ArrowLeftRight, ArrowRight } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import React, { useEffect, useState } from 'react';
import { useI18n } from '../i18n/I18nProvider.js';
import { TafakkurLogo } from './TafakkurLogo.js';

export interface SwitchSequenceProps {
  topicQuestion?: string;
  previousSideLabel: string;
  nextSideLabel: string;
  wasForPosition: boolean;
  onContinue: () => void;
  loading?: boolean;
}

export const SwitchSequence: React.FC<SwitchSequenceProps> = ({
  topicQuestion,
  previousSideLabel,
  nextSideLabel,
  wasForPosition,
  onContinue,
  loading = false,
}) => {
  const prefersReduced = useReducedMotion();
  const { t } = useI18n();
  const [phase, setPhase] = useState<'before' | 'stillness' | 'after'>('before');

  useEffect(() => {
    if (phase !== 'stillness') return;
    const delay = prefersReduced ? 40 : 1000;
    const timer = window.setTimeout(() => setPhase('after'), delay);
    return () => window.clearTimeout(timer);
  }, [phase, prefersReduced]);

  const switched = phase !== 'before';
  const fromWord = wasForPosition ? t.stances.for : t.stances.against;
  const toWord = wasForPosition ? t.stances.against : t.stances.for;

  // Canvas & accent reflect the currently active side in the ritual
  const showingFor = switched ? !wasForPosition : wasForPosition;
  const sideClass = showingFor ? 'for-side' : 'against-side';

  const logoMode =
    phase === 'stillness' ? 'switch' : showingFor ? 'for' : 'against';

  const challengeLine = wasForPosition
    ? t.switchSequence.destroyIt
    : t.switchSequence.buildCaseForIt;

  return (
    <main className={`editorial-canvas ${sideClass}`} data-phase={phase}>
      <div className="relative mx-auto flex min-h-[100svh] max-w-[1160px] flex-col justify-between px-6 pt-16 pb-8 sm:px-12 sm:pt-14 sm:pb-10 lg:px-16">
        {/* Top Header: Logo + Round 01/02 Hairline Progress */}
        <header className="flex items-center justify-between gap-6 pl-10 sm:pl-12">
          <div className="flex items-center gap-5 min-w-0">
            <TafakkurLogo
              mode={logoMode}
              size="sm"
              switchDirection={
                wasForPosition ? 'for-to-against' : 'against-to-for'
              }
            />
            <span className="hidden border-l border-[#f3eee6]/18 pl-5 text-[10px] tracking-[0.22em] text-[#9e93c4] uppercase lg:inline-block">
              {t.switchSequence.label}
            </span>
          </div>

          <div
            className="flex shrink-0 items-center gap-1.5"
            aria-label={t.switchSequence.roundProgressAria(switched ? 2 : 1)}
          >
            <span
              className="h-[2px] w-5 transition-colors duration-700"
              style={{
                backgroundColor: switched
                  ? 'rgba(205, 197, 232, 0.7)'
                  : 'var(--stance-accent-soft)',
              }}
            />
            <span
              className="h-[2px] w-5 transition-colors duration-700"
              style={{
                backgroundColor: switched
                  ? 'var(--stance-accent-soft)'
                  : 'rgba(243, 238, 230, 0.16)',
              }}
            />
            <span className="font-mono-code ml-2 text-xs tracking-wider text-[#f3eee6]">
              0{switched ? '2' : '1'}{' '}
              <span className="text-[#9e93c4]">/ 02</span>
            </span>
          </div>
        </header>

        {/* Revealed Topic Callout on Phase "after" */}
        {topicQuestion && phase === 'after' && (
          <div className="editorial-emerge mt-6 max-w-md border-t border-[#f3eee6]/16 pt-3.5 lg:absolute lg:top-28 lg:right-16 lg:mt-0 lg:w-72">
            <span className="text-xs text-[#9e93c4]">
              {t.switchSequence.theQuestion}
            </span>
            <p className="mt-1.5 text-[15px] leading-relaxed text-[#f3eee6]">
              {topicQuestion}
            </p>
          </div>
        )}

        {/* Center Ritual Stage */}
        <section
          className="my-auto flex min-h-[380px] items-center py-10"
          aria-live="polite"
          aria-atomic="true"
        >
          {phase === 'before' && (
            <div className="max-w-3xl">
              <div
                className="flex items-center gap-2.5 text-sm"
                style={{ color: 'var(--stance-accent-soft)' }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: 'var(--stance-accent-soft)' }}
                />
                <span>{t.switchSequence.round1Complete}</span>
              </div>

              <h1 className="font-display mt-6 text-[clamp(2.6rem,6.5vw,4.35rem)] leading-[1.04] font-normal tracking-[-0.03em] text-[#f3eee6]">
                {t.switchSequence.youArgued}
                <br />
                <span className="text-[clamp(3.6rem,10vw,8.25rem)] leading-[1.02] tracking-[-0.04em]">
                  {fromWord}
                  <span style={{ color: 'var(--stance-accent-soft)' }}>.</span>
                </span>
              </h1>

              <p className="font-display mt-5 text-[clamp(1.5rem,3.2vw,2.15rem)] leading-snug text-[#cdc5e8]">
                {t.switchSequence.nowArguePrefix}{' '}
                <span className="text-[#f3eee6]">{toWord}.</span>
              </p>

              <div
                className="mt-7 mb-5 h-px w-10 opacity-75"
                style={{ backgroundColor: 'var(--stance-accent-soft)' }}
              />

              <p className="text-[15px] leading-relaxed text-[#cdc5e8]">
                {t.switchSequence.cannotRepeat}
              </p>
              <p className="mt-2 max-w-lg text-xs text-[#9e93c4] line-through decoration-[#f3eee6]/30">
                {previousSideLabel}
              </p>
            </div>
          )}

          {phase === 'after' && (
            <div className="editorial-emerge max-w-3xl">
              <p
                className="text-sm"
                style={{ color: 'var(--stance-accent-soft)' }}
              >
                {t.switchSequence.yourNewPosition}
              </p>

              <h1 className="font-display mt-4 text-[clamp(3.4rem,10.5vw,8.5rem)] leading-[1.04] font-normal tracking-[-0.045em] text-[#f3eee6]">
                {toWord}
              </h1>

              <p className="font-display mt-4 text-[clamp(1.6rem,3.2vw,2.25rem)] font-normal text-[#f3eee6]">
                {challengeLine}
              </p>

              <p className="mt-4 max-w-xl text-base leading-relaxed text-[#cdc5e8]">
                {nextSideLabel}
              </p>

              <div
                className="mt-7 mb-4 h-px w-10 opacity-75"
                style={{ backgroundColor: 'var(--stance-accent-soft)' }}
              />

              <span
                className="inline-flex opacity-80"
                style={{ color: 'var(--stance-accent-soft)' }}
                aria-hidden="true"
              >
                <ArrowLeftRight size={22} strokeWidth={1.25} />
              </span>
            </div>
          )}
        </section>

        {/* Bottom Editorial Footer & Action Button */}
        <footer
          className={`transition-opacity duration-500 ${
            phase === 'stillness' ? 'pointer-events-none opacity-0' : 'opacity-100'
          }`}
        >
          <div className="mb-5 flex items-center gap-3">
            <span className="h-px flex-1 bg-[#f3eee6]/16" />
            <span className="font-mono-code text-[10px] tracking-[0.2em] text-[#9e93c4] uppercase">
              {switched ? t.switchSequence.round2Label : t.switchSequence.label}
            </span>
            <span className="h-px flex-1 bg-[#f3eee6]/16" />
          </div>

          <div className="grid items-center gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
            <p className="order-2 text-center text-sm text-[#cdc5e8] lg:order-1 lg:text-left">
              {switched
                ? t.switchSequence.footerAfter
                : t.switchSequence.footerBefore}
            </p>

            <button
              type="button"
              disabled={phase === 'stillness' || loading}
              onClick={() => {
                if (phase === 'before') {
                  setPhase('stillness');
                } else {
                  onContinue();
                }
              }}
              className="btn-stance order-1 w-full lg:order-2"
            >
              <span>
                {loading
                  ? t.switchSequence.enteringRound2
                  : switched
                    ? t.switchSequence.startRound2
                    : t.switchSequence.switchSides}
              </span>
              {switched ? (
                <ArrowRight size={18} strokeWidth={1.6} />
              ) : (
                <ArrowLeftRight size={18} strokeWidth={1.6} />
              )}
            </button>
          </div>
        </footer>
      </div>
    </main>
  );
};
