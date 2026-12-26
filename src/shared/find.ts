/**
 * Search, the same on the server and in the sample. Text is kept as lowercase
 * words with 1 space around each, so " cat " is the whole word, " cat" starts
 * one, and letters inside a word are never found.
 */

// These scripts put no spaces between words, so each character counts as one.
const SOLO = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}';
const LETTER = `(?![${SOLO}])[\\p{L}\\p{N}\\p{M}]`;
const WORD = new RegExp(`[${SOLO}]|(?:${LETTER})+|\\p{Extended_Pictographic}`, 'gu');
const LETTERS = new RegExp(`^${LETTER}`, 'u');

const split = (text: string): string[] => text.normalize('NFC').toLowerCase().match(WORD) ?? [];

export const findable = (text: string) => ` ${split(text).join(' ')} `;

/** What someone typed, as the parts that must all be found. "don't" is 1 part. */
export const partsOf = (query: string): string[] =>
  query.split(/\s+/).map((part) => split(part).join(' ')).filter(Boolean).slice(0, 8);

/** 2 when every part is a whole word, 1 when every part starts a word, or 0. */
export const rank = (text: string, parts: string[]): 0 | 1 | 2 =>
  parts.every((p) => text.includes(` ${p} `)) ? 2 : parts.every((p) => text.includes(` ${p}`)) ? 1 : 0;

/** Finds the same words in text as people read it, to mark them. */
export function finder(query: string): RegExp | undefined {
  const parts = partsOf(query).sort((a, b) => b.length - a.length);
  if (!parts.length) return undefined;
  const made = parts.map((part) => {
    const words = part.split(' ');
    const plain = words.map((w) => LETTERS.test(w));
    const body = words
      .map((w, i) => (i ? `[^\\p{L}\\p{N}\\p{M}]${plain[i] && plain[i - 1] ? '+' : '*'}` : '') + w)
      .join('');
    return `${plain[0] ? `(?<!${LETTER})` : ''}${body}${plain.at(-1) ? `(?:${LETTER})*` : ''}`;
  });
  return new RegExp(`(${made.join('|')})`, 'giu');
}

/** Text in pieces. Every second piece is a found word. */
export const pieces = (text: string, find: RegExp) => text.split(find);
