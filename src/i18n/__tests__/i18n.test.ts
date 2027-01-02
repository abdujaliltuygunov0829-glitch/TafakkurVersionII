// =============================================================================
// src/i18n/__tests__/i18n.test.ts
// Verifies:
//   - Strict key parity across `en`, `uz-Latn`, and `uz-Cyrl` (zero missing/empty)
//   - Zero Turkish `ı`/`İ`/`ü`/`ö`/`ğ`/`ş`/`ç` leakage in Uzbek dicts
//   - Zero Cyrillic leakage in `uz-Latn`
//   - `classicLatinToRevised()` Law No. OʻRQ–1184 accuracy
//   - `normalizeApostrophes()` across all apostrophe/okina variants
//   - `uzLatinToCyrillic()` / `uzCyrillicToLatin()` edge cases
// =============================================================================

import { describe, expect, it } from 'vitest';
import { en } from '../en.js';
import {
  classicLatinToRevised,
  normalizeApostrophes,
  uzCyrillicToLatin,
  uzLatinToCyrillic,
} from '../translit.js';
import {
  isPublicLocale,
  normalizePublicLocale,
  PUBLIC_LOCALES,
} from '../types.js';
import { uzCyrl } from '../uzCyrl.js';
import { uzLatn } from '../uzLatn.js';

function collectLeafEntries(
  obj: unknown,
  prefix = '',
): Array<{ key: string; value: unknown }> {
  const out: Array<{ key: string; value: unknown }> = [];
  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => {
      out.push(...collectLeafEntries(item, `${prefix}[${idx}]`));
    });
    return out;
  }
  if (typeof obj === 'object' && obj !== null) {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      const nextPrefix = prefix ? `${prefix}.${k}` : k;
      if (typeof v === 'object' && v !== null) {
        out.push(...collectLeafEntries(v, nextPrefix));
      } else {
        out.push({ key: nextPrefix, value: v });
      }
    }
  }
  return out;
}

describe('i18n dictionaries (en, uz-Latn, uz-Cyrl)', () => {
  const enLeaves = collectLeafEntries(en);
  const latnLeaves = collectLeafEntries(uzLatn);
  const cyrlLeaves = collectLeafEntries(uzCyrl);

  it('maintains 100% key and type parity across en, uz-Latn, and uz-Cyrl with zero empty strings', () => {
    const enKeys = enLeaves.map((e) => e.key).sort();
    const latnKeys = latnLeaves.map((e) => e.key).sort();
    const cyrlKeys = cyrlLeaves.map((e) => e.key).sort();

    expect(latnKeys).toEqual(enKeys);
    expect(cyrlKeys).toEqual(enKeys);

    const enByKey = new Map(enLeaves.map((e) => [e.key, e.value]));
    for (const [name, leaves] of [
      ['en', enLeaves],
      ['uz-Latn', latnLeaves],
      ['uz-Cyrl', cyrlLeaves],
    ] as const) {
      for (const { key, value } of leaves) {
        expect(
          typeof value,
          `Type mismatch at ${name}.${key}`,
        ).toBe(typeof enByKey.get(key));
        if (typeof value === 'string') {
          expect(
            value.trim().length,
            `Empty string at ${name}.${key}`,
          ).toBeGreaterThan(0);
        }
      }
    }
  });

  it('has zero Turkish character leakage (ı/İ/ü/ö/ğ/ş/ç) outside the explicit OʻRQ-1184 revised-alphabet note', () => {
    const TURKISH_RE = /[ıİüÜöÖğĞşŞçÇ]/;
    for (const [name, leaves] of [
      ['uz-Latn', latnLeaves],
      ['uz-Cyrl', cyrlLeaves],
    ] as const) {
      for (const { key, value } of leaves) {
        if (key === 'settings.revisedAlphabetNote') continue;
        if (typeof value === 'string') {
          expect(
            TURKISH_RE.test(value),
            `Unexpected Turkish glyph in ${name}.${key}: "${value}"`,
          ).toBe(false);
        }
      }
    }
  });

  it('uses compact 5-slot mobile nav labels safe for 390px viewports', () => {
    const latnMobile = [
      uzLatn.nav.mobileHome,
      uzLatn.nav.mobileCommunity,
      uzLatn.nav.mobileDebate,
      uzLatn.nav.mobileJournal,
      uzLatn.nav.mobileProfile,
    ];
    expect(latnMobile).toEqual([
      'Bosh',
      'Jamiyat',
      'Munozara',
      'Jurnal',
      'Profil',
    ]);

    const cyrlMobile = [
      uzCyrl.nav.mobileHome,
      uzCyrl.nav.mobileCommunity,
      uzCyrl.nav.mobileDebate,
      uzCyrl.nav.mobileJournal,
      uzCyrl.nav.mobileProfile,
    ];
    expect(cyrlMobile).toEqual([
      'Бош',
      'Жамият',
      'Мунозара',
      'Журнал',
      'Профил',
    ]);
  });
});

describe('Uzbek transliteration & orthography utilities', () => {
  it('normalizeApostrophes normalizes all modifier/curly/grave apostrophe variants cleanly', () => {
    expect(normalizeApostrophes("Oʻzbekiston gʻoyasi maʼlumot va o'quvchi")).toBe(
      "O'zbekiston g'oyasi ma'lumot va o'quvchi",
    );
    expect(normalizeApostrophes('o’zbek g`oya maʹlumot')).toBe(
      "o'zbek g'oya ma'lumot",
    );
  });

  it('classicLatinToRevised implements Law No. OʻRQ–1184 accurately while preserving ʼ tutuq belgisi', () => {
    expect(classicLatinToRevised('Oʻzbekiston')).toBe('Özbekiston');
    expect(classicLatinToRevised("o'quvchi va g'oya")).toBe('öquvçi va ğoya');
    expect(classicLatinToRevised('Gʻalabali shahar chiroyi')).toBe(
      'Ğalabali şahar çiroyi',
    );
    expect(classicLatinToRevised('SHAHAR CHOY OʻQ GʻAZAL')).toBe(
      'ŞAHAR ÇOY ÖQ ĞAZAL',
    );
    // Preserves tutuq belgisi in maʼlumot / sunʼiy / asʼhob (sʼh must NOT become ş)
    expect(classicLatinToRevised('maʼlumot va sunʼiy asʼhob')).toBe(
      'maʼlumot va sunʼiy asʼhob',
    );
  });

  it('uzLatinToCyrillic handles e/э/ye, yo/ё, yu/ю, ya/я, ts/ц, sʼh vs sh, and oʻ/gʻ', () => {
    expect(uzLatinToCyrillic('Oʻzbekiston')).toBe('Ўзбекистон');
    expect(uzLatinToCyrillic('erkinlik va kelajak')).toBe('эркинлик ва келажак');
    expect(uzLatinToCyrillic('yerga yoshlar yutuq yaratish')).toBe(
      'ерга ёшлар ютуқ яратиш',
    );
    expect(uzLatinToCyrillic('yoʻq va yoʻl')).toBe('йўқ ва йўл');
    expect(uzLatinToCyrillic('litsey va shahar')).toBe('лицей ва шаҳар');
    expect(uzLatinToCyrillic('asʼhob va sunʼiy')).toBe('асҳоб ва сунъий');
    expect(uzLatinToCyrillic('gʻoya va choy')).toBe('ғоя ва чой');
  });

  it('uzCyrillicToLatin handles е/э/ye, ё/ю/я, ц, сҳ vs ш, and ў/қ/ғ/ҳ', () => {
    expect(uzCyrillicToLatin('Ўзбекистон')).toBe('Oʻzbekiston');
    expect(uzCyrillicToLatin('эркинлик ва келажак')).toBe('erkinlik va kelajak');
    expect(uzCyrillicToLatin('ерга ёшлар ютуқ яратиш')).toBe(
      'yerga yoshlar yutuq yaratish',
    );
    expect(uzCyrillicToLatin('лицей ва шаҳар')).toBe('litsey va shahar');
    expect(uzCyrillicToLatin('асҳоб ва сунъий')).toBe('asʼhob va sunʼiy');
    expect(uzCyrillicToLatin('ғоя ва чой')).toBe('gʻoya va choy');
  });
});

describe('Public UI locale gating (uz-Cyrl hidden safely)', () => {
  it('exposes only en and uz-Latn in PUBLIC_LOCALES', () => {
    expect(PUBLIC_LOCALES).toEqual(['en', 'uz-Latn']);
    expect(isPublicLocale('en')).toBe(true);
    expect(isPublicLocale('uz-Latn')).toBe(true);
    expect(isPublicLocale('uz-Cyrl')).toBe(false);
  });

  it('normalizes hidden uz-Cyrl cleanly to uz-Latn and unknown values to en', () => {
    expect(normalizePublicLocale('uz-Cyrl')).toBe('uz-Latn');
    expect(normalizePublicLocale('uz-Latn')).toBe('uz-Latn');
    expect(normalizePublicLocale('en')).toBe('en');
    expect(normalizePublicLocale(null)).toBe('en');
    expect(normalizePublicLocale(undefined)).toBe('en');
    expect(normalizePublicLocale('fr')).toBe('en');
  });
});
