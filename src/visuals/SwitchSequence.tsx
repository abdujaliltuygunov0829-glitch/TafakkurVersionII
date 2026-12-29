// =============================================================================
// src/visuals/SwitchSequence.tsx
// Signature 3-phase "The Art of Switching" ritual (before -> 1s stillness -> after)
// with smooth 1400ms full-viewport canvas transition and canonical stance colors:
//   FOR = Electric Blue (#2f7bff)  <->  AGAINST = Vivid Crimson (#ef233c)
// Strictly isolated from API/domain layers; respects prefers-reduced-motion.
// =============================================================================

import { ArrowLeftRight, ArrowRight } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import React, { useEffect, useState } from 'react';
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
  const [phase, setPhase] = useState<'before' | 'stillness' | 'after'>('before');

  useEffect(() => {
    if (phase !== 'stillness') return;
    const delay = prefersReduced ? 40 : 1000;
    const timer = window.setTimeout(() => setPhase('after'), delay);
    return () => window.clearTimeout(timer);
  }, [phase, prefersReduced]);

  const switched = phase !== 'before';
  const fromWord = wasForPosition ? 'FOR' : 'AGAINST';
  const toWord = wasForPosition ? 'AGAINST' : 'FOR';

  // Canvas & accent reflect the currently active side in the ritual
  const showingFor = switched ? !wasForPosition : wasForPosition;
  const sideClass = showingFor ? 'for-side' : 'against-side';

  const logoMode =
    phase === 'stillness' ? 'switch' : showingFor ? 'for' : 'against';

  const challengeLine = wasForPosition
    ? 'Cool. Now destroy it.'
    : 'Cool. Now build the case for it.';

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
              The Switch
            </span>
          </div>

          <div
            className="flex shrink-0 items-center gap-1.5"
            aria-label={switched ? 'Round 2 of 2' : 'Round 1 of 2'}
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
            <span className="text-xs text-[#9e93c4]">The question</span>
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
                <span>Round 1 complete</span>
              </div>

              <h1 className="font-display mt-6 text-[clamp(2.85rem,7vw,4.5rem)] leading-[1.04] font-normal tracking-[-0.03em] text-[#f3eee6]">
                You argued
                <br />
                <span className="text-[clamp(4.25rem,11vw,8.75rem)] leading-[1.02] tracking-[-0.04em]">
                  {fromWord}
                  <span style={{ color: 'var(--stance-accent-soft)' }}>.</span>
                </span>
              </h1>

              <p className="font-display mt-5 text-[clamp(1.6rem,3.4vw,2.2rem)] leading-snug text-[#cdc5e8]">
                Now argue{' '}
                <span className="text-[#f3eee6]">{toWord}.</span>
              </p>

              <div
                className="mt-7 mb-5 h-px w-10 opacity-75"
                style={{ backgroundColor: 'var(--stance-accent-soft)' }}
              />

              <p className="text-[15px] leading-relaxed text-[#cdc5e8]">
                You can’t repeat your previous argument.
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
                Your new position
              </p>

              <h1 className="font-display mt-4 text-[clamp(3.75rem,12vw,9.25rem)] leading-[1.04] font-normal tracking-[-0.045em] text-[#f3eee6]">
                {toWord}
              </h1>

              <p className="font-display mt-4 text-[clamp(1.7rem,3.4vw,2.3rem)] font-normal text-[#f3eee6]">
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
              {switched ? 'Round 2' : 'The Switch'}
            </span>
            <span className="h-px flex-1 bg-[#f3eee6]/16" />
          </div>

          <div className="grid items-center gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
            <p className="order-2 text-center text-sm text-[#cdc5e8] lg:order-1 lg:text-left">
              {switched
                ? 'Same question. Make the strongest case.'
                : 'Argue it as if you believe it.'}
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
                  ? 'Entering Round 2…'
                  : switched
                    ? 'Start Round 2'
                    : 'Switch sides'}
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
