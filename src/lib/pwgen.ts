import { WORDS } from './words';

const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%^&*()-_=+[]{};:,.?/';

export interface PasswordOptions {
  length: number;
  lower: boolean;
  upper: boolean;
  digits: boolean;
  symbols: boolean;
}

export const DEFAULT_PASSWORD_OPTIONS: PasswordOptions = {
  length: 20,
  lower: true,
  upper: true,
  digits: true,
  symbols: true,
};

/** Unbiased random integer in [0, max) using the Web Crypto CSPRNG. */
export function randomInt(max: number): number {
  if (max <= 0) throw new Error('max must be positive');
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  do {
    crypto.getRandomValues(buf);
  } while (buf[0] >= limit);
  return buf[0] % max;
}

function shuffle(chars: string[]): string[] {
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars;
}

export function generatePassword(options: PasswordOptions): string {
  const sets: string[] = [];
  if (options.lower) sets.push(LOWER);
  if (options.upper) sets.push(UPPER);
  if (options.digits) sets.push(DIGITS);
  if (options.symbols) sets.push(SYMBOLS);
  const rawLength = Number.isFinite(options.length)
    ? Math.round(options.length)
    : DEFAULT_PASSWORD_OPTIONS.length;
  const length = Math.max(4, Math.min(128, rawLength));
  if (sets.length === 0) sets.push(LOWER);

  const all = sets.join('');
  const setIndex = new Map<string, number>();
  sets.forEach((set, index) => {
    for (const ch of set) setIndex.set(ch, index);
  });

  // Rejection sampling: draw the whole password uniformly from the combined alphabet and
  // keep it only if every selected character set is represented. This is unbiased, unlike
  // placing one random character per set and shuffling (which over-weights some strings).
  for (let attempt = 0; attempt < 4096; attempt++) {
    const chars: string[] = [];
    const seen = new Array<boolean>(sets.length).fill(false);
    let seenCount = 0;
    for (let i = 0; i < length; i++) {
      const ch = all[randomInt(all.length)];
      chars.push(ch);
      const index = setIndex.get(ch)!;
      if (!seen[index]) {
        seen[index] = true;
        seenCount++;
      }
    }
    if (seenCount === sets.length) return chars.join('');
  }

  // Vanishingly unlikely fallback: guarantee one per set, fill the rest, then shuffle.
  const chars: string[] = sets.map((set) => set[randomInt(set.length)]);
  while (chars.length < length) chars.push(all[randomInt(all.length)]);
  return shuffle(chars).join('');
}

export interface PassphraseOptions {
  words: number;
  separator: string;
}

export const PASSPHRASE_WORD_COUNT = WORDS.length;
/** log2(7776) = 12.925 bits per word. */
export const PASSPHRASE_BITS_PER_WORD = Math.log2(WORDS.length);
export const MIN_PASSPHRASE_WORDS = 4;
export const MAX_PASSPHRASE_WORDS = 12;
export const DEFAULT_PASSPHRASE_OPTIONS: PassphraseOptions = { words: 6, separator: '-' };

export function effectivePassphraseWords(words: number): number {
  const value = Number.isFinite(words)
    ? Math.round(words)
    : DEFAULT_PASSPHRASE_OPTIONS.words;
  return Math.max(MIN_PASSPHRASE_WORDS, Math.min(MAX_PASSPHRASE_WORDS, value));
}

/** True entropy of a uniformly generated passphrase, in bits. */
export function passphraseEntropyBits(words: number): number {
  return effectivePassphraseWords(words) * PASSPHRASE_BITS_PER_WORD;
}

export function generatePassphrase(options: PassphraseOptions): string {
  const count = effectivePassphraseWords(options.words);
  const words: string[] = [];
  for (let i = 0; i < count; i++) words.push(WORDS[randomInt(WORDS.length)]);
  return words.join(options.separator || '-');
}
