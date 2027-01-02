// =============================================================================
// src/i18n/translit.ts — Pure Zero-Dependency Uzbek Script & Orthography Utils
// 1. normalizeApostrophes(): normalizes ', ’, ʻ, ʼ, `, ʹ for matching/grounding
//    ONLY — never mutate displayed user text.
// 2. classicLatinToRevised(): implements Uzbekistan Law No. OʻRQ–1184
//    (effective April 22, 2027: oʻ/o' -> ö, gʻ/g' -> ğ, sh -> ş, ch -> ç,
//    preserving case & ʼ tutuq belgisi).
// 3. uzLatinToCyrillic() & uzCyrillicToLatin(): deterministic fallback helpers
//    handling e/э/ye, yo/ё, yu/ю, ya/я, ts/ц, sʼh vs sh, and casing cleanly.
// =============================================================================

export const REVISED_UZBEK_LATIN_ENABLED = false as const;

const APOSTROPHE_VARIANTS_RE = /['\u2018\u2019\u02BB\u02BC`\u02B9\u02CA\u00B4]/g;

/**
 * Normalizes all common apostrophe / okina / modifier-letter variants to ASCII `'`
 * for string comparison, token matching, and verbatim quote grounding ONLY.
 * Never call this to mutate user-authored text shown on screen.
 */
export function normalizeApostrophes(text: string): string {
  return text.replace(APOSTROPHE_VARIANTS_RE, "'");
}

function isUpperCaseChar(ch: string | undefined): boolean {
  return Boolean(ch && ch !== ch.toLowerCase() && ch === ch.toUpperCase());
}

/**
 * Converts classic Uzbek Latin (oʻ, gʻ, sh, ch) to the revised alphabet under
 * Law No. OʻRQ–1184 (effective April 22, 2027):
 *   oʻ / o' -> ö (Oʻ / O' -> Ö)
 *   gʻ / g' -> ğ (Gʻ / G' -> Ğ)
 *   sh      -> ş (Sh / SH -> Ş)
 *   ch      -> ç (Ch / CH -> Ç)
 * Preserves `ʼ` (tutuq belgisi, e.g., maʼlumot, sunʼiy, sʼh -> sʼh).
 */
export function classicLatinToRevised(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    const next = text[i + 1];
    const nextIsApos =
      next !== undefined && APOSTROPHE_VARIANTS_RE.test(next);
    APOSTROPHE_VARIANTS_RE.lastIndex = 0;

    // oʻ / Oʻ -> ö / Ö
    if ((ch === 'o' || ch === 'O') && nextIsApos) {
      out += ch === 'O' ? 'Ö' : 'ö';
      i += 1;
      continue;
    }

    // gʻ / Gʻ -> ğ / Ğ
    if ((ch === 'g' || ch === 'G') && nextIsApos) {
      out += ch === 'G' ? 'Ğ' : 'ğ';
      i += 1;
      continue;
    }

    // sh / Sh / SH -> ş / Ş (note: sʼh has an apostrophe between s and h, so NOT matched here!)
    if ((ch === 's' || ch === 'S') && (next === 'h' || next === 'H')) {
      out += ch === 'S' ? 'Ş' : 'ş';
      i += 1;
      continue;
    }

    // ch / Ch / CH -> ç / Ç
    if ((ch === 'c' || ch === 'C') && (next === 'h' || next === 'H')) {
      out += ch === 'C' ? 'Ç' : 'ç';
      i += 1;
      continue;
    }

    out += ch;
  }
  return out;
}

const LATIN_VOWELS = new Set(['a', 'e', 'i', 'o', 'u', 'A', 'E', 'I', 'O', 'U']);
const CYRILLIC_VOWELS = new Set([
  'а', 'е', 'ё', 'и', 'о', 'у', 'ў', 'э', 'ю', 'я',
  'А', 'Е', 'Ё', 'И', 'О', 'У', 'Ў', 'Э', 'Ю', 'Я',
]);

function isLatinLetter(ch: string | undefined): boolean {
  return Boolean(ch && /[A-Za-z]/.test(ch));
}

function isCyrillicLetter(ch: string | undefined): boolean {
  return Boolean(ch && /[\u0400-\u04FF]/.test(ch));
}

function isApostropheChar(ch: string | undefined): boolean {
  if (!ch) return false;
  APOSTROPHE_VARIANTS_RE.lastIndex = 0;
  return APOSTROPHE_VARIANTS_RE.test(ch);
}

const SINGLE_LATIN_TO_CYRL: Readonly<Record<string, string>> = {
  a: 'а', A: 'А',
  b: 'б', B: 'Б',
  d: 'д', D: 'Д',
  f: 'ф', F: 'Ф',
  g: 'г', G: 'Г',
  h: 'ҳ', H: 'Ҳ',
  i: 'и', I: 'И',
  j: 'ж', J: 'Ж',
  k: 'к', K: 'К',
  l: 'л', L: 'Л',
  m: 'м', M: 'М',
  n: 'н', N: 'Н',
  o: 'о', O: 'О',
  p: 'п', P: 'П',
  q: 'қ', Q: 'Қ',
  r: 'р', R: 'Р',
  s: 'с', S: 'С',
  t: 'т', T: 'Т',
  u: 'у', U: 'У',
  v: 'в', V: 'В',
  x: 'х', X: 'Х',
  y: 'й', Y: 'Й',
  z: 'з', Z: 'З',
};

/**
 * Deterministic Uzbek Latin -> Uzbek Cyrillic transliterator.
 * Handles: oʻ->ў, gʻ->ғ, sh->ш, ch->ч, sʼh->сҳ, yo->ё, yu->ю, ya->я,
 * ye->е, word-initial/post-vowel e->э, post-consonant e->е, ts->ц (medial),
 * and ʼ (tutuq belgisi)->ъ.
 */
export function uzLatinToCyrillic(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    const prev = text[i - 1];
    const next = text[i + 1];
    const next2 = text[i + 2];

    const lower = ch.toLowerCase();
    const nextLower = next?.toLowerCase();
    const isCap = isUpperCaseChar(ch);

    // sʼh -> сҳ (explicitly separated s + h, not sh)
    if (lower === 's' && isApostropheChar(next) && next2?.toLowerCase() === 'h') {
      out += isCap ? 'С' : 'с';
      out += isUpperCaseChar(next2) ? 'Ҳ' : 'ҳ';
      i += 2;
      continue;
    }

    // oʻ -> ў, gʻ -> ғ
    if (lower === 'o' && isApostropheChar(next)) {
      out += isCap ? 'Ў' : 'ў';
      i += 1;
      continue;
    }
    if (lower === 'g' && isApostropheChar(next)) {
      out += isCap ? 'Ғ' : 'ғ';
      i += 1;
      continue;
    }

    // Digraphs: sh, ch, yo, yu, ya, ye, ts
    if (lower === 's' && nextLower === 'h') {
      out += isCap ? 'Ш' : 'ш';
      i += 1;
      continue;
    }
    if (lower === 'c' && nextLower === 'h') {
      out += isCap ? 'Ч' : 'ч';
      i += 1;
      continue;
    }
    if (lower === 'y' && nextLower === 'o') {
      // Check for yoʻ -> йў (e.g. yoʻq -> йўқ, yoʻl -> йўл)
      if (isApostropheChar(next2)) {
        out += isCap ? 'Й' : 'й';
        out += isUpperCaseChar(next) ? 'Ў' : 'ў';
        i += 2;
        continue;
      }
      out += isCap ? 'Ё' : 'ё';
      i += 1;
      continue;
    }
    if (lower === 'y' && nextLower === 'u') {
      out += isCap ? 'Ю' : 'ю';
      i += 1;
      continue;
    }
    if (lower === 'y' && nextLower === 'a') {
      out += isCap ? 'Я' : 'я';
      i += 1;
      continue;
    }
    if (lower === 'y' && nextLower === 'e') {
      out += isCap ? 'Е' : 'е';
      i += 1;
      continue;
    }
    if (lower === 't' && nextLower === 's') {
      // Medial/final Latin 'ts' after a vowel (e.g. litsey, konstitutsiya) -> ц
      if (prev && LATIN_VOWELS.has(prev)) {
        out += isCap ? 'Ц' : 'ц';
        i += 1;
        continue;
      }
    }

    // e: word-initial or after vowel/apostrophe -> э; after consonant -> е
    if (lower === 'e') {
      const prevIsStartOrVowel =
        !isLatinLetter(prev) || LATIN_VOWELS.has(prev!) || isApostropheChar(prev);
      out += prevIsStartOrVowel ? (isCap ? 'Э' : 'э') : isCap ? 'Е' : 'е';
      continue;
    }

    // Standalone tutuq belgisi between letters -> ъ
    if (isApostropheChar(ch) && isLatinLetter(prev) && isLatinLetter(next)) {
      out += 'ъ';
      continue;
    }

    out += SINGLE_LATIN_TO_CYRL[ch] ?? ch;
  }
  return out;
}

const SINGLE_CYRL_TO_LATIN: Readonly<Record<string, string>> = {
  а: 'a', А: 'A',
  б: 'b', Б: 'B',
  в: 'v', В: 'V',
  г: 'g', Г: 'G',
  д: 'd', Д: 'D',
  ж: 'j', Ж: 'J',
  з: 'z', З: 'Z',
  и: 'i', И: 'I',
  й: 'y', Й: 'Y',
  к: 'k', К: 'K',
  л: 'l', Л: 'L',
  м: 'm', М: 'M',
  н: 'n', Н: 'N',
  о: 'o', О: 'O',
  п: 'p', П: 'P',
  р: 'r', Р: 'R',
  с: 's', С: 'S',
  т: 't', Т: 'T',
  у: 'u', У: 'U',
  ф: 'f', Ф: 'F',
  х: 'x', Х: 'X',
  э: 'e', Э: 'E',
  ў: 'oʻ', Ў: 'Oʻ',
  қ: 'q', Қ: 'Q',
  ғ: 'gʻ', Ғ: 'Gʻ',
  ҳ: 'h', Ҳ: 'H',
  ъ: 'ʼ', Ъ: 'ʼ',
  ь: '', Ь: '',
};

/**
 * Deterministic Uzbek Cyrillic -> classic Uzbek Latin (U+02BB ʻ / U+02BC ʼ).
 * Handles: е -> ye (word-initial/post-vowel/post-ъ) vs e (post-consonant),
 * ё->yo, ю->yu, я->ya, ш->sh, ч->ch, ц->ts (post-vowel) / s (word-initial),
 * сҳ -> sʼh, preserving Title Case vs ALL CAPS.
 */
export function uzCyrillicToLatin(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    const prev = text[i - 1];
    const next = text[i + 1];
    const lower = ch.toLowerCase();
    const isCap = isUpperCaseChar(ch);
    const allCapsContext =
      isCap && (isUpperCaseChar(next) || (isUpperCaseChar(prev) && !next));

    const capDigraph = (d: string): string => {
      if (!isCap) return d;
      return allCapsContext ? d.toUpperCase() : d[0]!.toUpperCase() + d.slice(1);
    };

    // сҳ -> sʼh so it doesn't collide with ш (sh)
    if (lower === 'с' && next?.toLowerCase() === 'ҳ') {
      out += isCap ? 'S' : 's';
      out += 'ʼ';
      out += isUpperCaseChar(next) ? 'H' : 'h';
      i += 1;
      continue;
    }

    if (lower === 'ш') {
      out += capDigraph('sh');
      continue;
    }
    if (lower === 'ч') {
      out += capDigraph('ch');
      continue;
    }
    if (lower === 'ё') {
      out += capDigraph('yo');
      continue;
    }
    if (lower === 'ю') {
      out += capDigraph('yu');
      continue;
    }
    if (lower === 'я') {
      out += capDigraph('ya');
      continue;
    }
    if (lower === 'ц') {
      const afterVowel = Boolean(prev && CYRILLIC_VOWELS.has(prev));
      out += afterVowel ? capDigraph('ts') : isCap ? 'S' : 's';
      continue;
    }
    if (lower === 'е') {
      const needsYe =
        !isCyrillicLetter(prev) ||
        CYRILLIC_VOWELS.has(prev!) ||
        prev === 'ъ' ||
        prev === 'Ъ' ||
        prev === 'ь' ||
        prev === 'Ь';
      out += needsYe ? capDigraph('ye') : isCap ? 'E' : 'e';
      continue;
    }

    out += SINGLE_CYRL_TO_LATIN[ch] ?? ch;
  }
  return out;
}
