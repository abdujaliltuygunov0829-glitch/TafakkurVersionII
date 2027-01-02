// =============================================================================
// src/pages/CommunityPage.tsx — Editorial "Coming Soon" Community View
// Honest, zero-backend placeholder matching the #1d0857 editorial aesthetic.
// =============================================================================

import { ArrowRight } from 'lucide-react';
import React from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../i18n/I18nProvider.js';

export const CommunityPage: React.FC = () => {
  const { t } = useI18n();

  return (
    <div className="mx-auto max-w-[1080px] px-6 py-7 sm:px-10 lg:py-12">
      <header className="pb-8 lg:pb-12">
        <p className="font-mono-code text-xs tracking-[0.2em] text-[#9e93c4] uppercase">
          {t.community.eyebrow}
        </p>
        <h1 className="font-display mt-3 max-w-2xl text-[clamp(2.35rem,5.5vw,4rem)] leading-[1.06] font-normal tracking-[-0.025em] text-[#f3eee6]">
          {t.community.title}
        </h1>
      </header>

      <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-20">
        <section className="space-y-6">
          <p className="max-w-lg text-[16px] leading-relaxed text-[#cdc5e8]">
            {t.community.body1}
          </p>
          <p className="max-w-lg text-sm leading-relaxed text-[#9e93c4]">
            {t.community.body2}
          </p>

          <div className="flex flex-col gap-3 pt-2 sm:max-w-sm">
            <Link to="/debate" className="btn-ivory w-full no-underline">
              <span>{t.community.exploreDebates}</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/journal"
              className="py-2 text-center text-sm text-[#cdc5e8] underline underline-offset-4 transition hover:text-[#f3eee6] sm:text-left"
            >
              {t.community.openJournal}
            </Link>
          </div>
        </section>

        <section className="border-t border-[#f3eee6]/16 pt-5 lg:border-t-0 lg:pt-0">
          <p className="text-sm text-[#9e93c4]">{t.community.whatsPlanned}</p>
          <ul className="mt-4 divide-y divide-[#f3eee6]/14 border-y border-[#f3eee6]/14">
            {t.community.planned.map((item) => (
              <li key={item.title} className="py-4">
                <div className="font-display text-[23px] leading-snug font-normal text-[#f3eee6]">
                  {item.title}
                </div>
                <p className="mt-1 text-sm leading-relaxed text-[#cdc5e8]">
                  {item.detail}
                </p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
};
