import { describe, expect, it } from 'vitest';
import {
  MIN_MASTER_PASSWORD_LENGTH,
  MAX_MASTER_PASSWORD_LENGTH,
  isAcceptableMasterPassword,
  masterPasswordProblem,
  measureStrength,
} from '../strength';
import {
  DEFAULT_PASSPHRASE_OPTIONS,
  MAX_PASSPHRASE_WORDS,
  MIN_PASSPHRASE_WORDS,
  PASSPHRASE_BITS_PER_WORD,
  PASSPHRASE_WORD_COUNT,
  effectivePassphraseWords,
  generatePassphrase,
  generatePassword,
  passphraseEntropyBits,
  randomInt,
} from '../pwgen';
import { WORDS } from '../words';
import { analyzeHealth } from '../health';
import type { Entry } from '../../types';

describe('master password policy', () => {
  it('enforces minimum and maximum length', () => {
    expect(MIN_MASTER_PASSWORD_LENGTH).toBe(8);
    expect(MAX_MASTER_PASSWORD_LENGTH).toBe(1024);
    expect(masterPasswordProblem('')).toBe('password-too-short');
    expect(masterPasswordProblem('abc1234')).toBe('password-too-short');
    expect(masterPasswordProblem('a'.repeat(MAX_MASTER_PASSWORD_LENGTH + 1))).toBe('password-too-long');
  });

  it('rejects weak passwords even when they are long enough', () => {
    for (const weak of ['password', '12345678', 'abcdefgh', 'aaaaaaaa', 'qwertyui']) {
      expect(masterPasswordProblem(weak)).toBe('password-too-weak');
      expect(isAcceptableMasterPassword(weak)).toBe(false);
    }
  });

  it('accepts strong passphrases and random passwords', () => {
    for (const strong of [
      'correct horse battery staple',
      'Tr0ub4dor&3-correct-horse',
      'Portable!Vault#2026-strong',
    ]) {
      expect(masterPasswordProblem(strong)).toBeNull();
      expect(isAcceptableMasterPassword(strong)).toBe(true);
    }
  });

  it('scores passwords with zxcvbn and bounds huge inputs', () => {
    expect(measureStrength('').score).toBe(0);
    expect(measureStrength('password').score).toBeLessThanOrEqual(1);
    expect(measureStrength('password').warning.length).toBeGreaterThan(0);
    expect(measureStrength('Tr0ub4dor&3-correct-horse').score).toBe(4);
    expect(measureStrength('x'.repeat(100_000)).score).toBeLessThanOrEqual(1);
  });
});

describe('password and passphrase generator', () => {
  it('uses the full EFF large wordlist', () => {
    expect(PASSPHRASE_WORD_COUNT).toBe(7776);
    expect(WORDS).toHaveLength(7776);
    expect(new Set(WORDS).size).toBe(7776);
    for (const word of WORDS) {
      expect(word).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
    }
    expect(PASSPHRASE_BITS_PER_WORD).toBeCloseTo(Math.log2(7776), 10);
    expect(PASSPHRASE_BITS_PER_WORD).toBeGreaterThan(12.9);
  });

  it('defaults to six words and reports true entropy', () => {
    expect(DEFAULT_PASSPHRASE_OPTIONS).toEqual({ words: 6, separator: '-' });
    expect(passphraseEntropyBits(6)).toBeCloseTo(77.55, 1);
    expect(passphraseEntropyBits(4)).toBeGreaterThan(50);
    for (const [input, expected] of [
      [1, 4],
      [3, 4],
      [4, 4],
      [7.6, 8],
      [12, 12],
      [99, 12],
      [Number.NaN, 6],
    ] as const) {
      expect(effectivePassphraseWords(input)).toBe(expected);
    }
  });

  it('generates passphrases from the wordlist with the requested separator', () => {
    const phrase = generatePassphrase(DEFAULT_PASSPHRASE_OPTIONS);
    expect(typeof phrase).toBe('string');
    expect(phrase.length).toBeGreaterThan(10);
    const spaced = generatePassphrase({ words: 6, separator: ' ' }).split(' ');
    expect(spaced).toHaveLength(6);
    for (const word of spaced) expect(WORDS).toContain(word);
    const dotted = generatePassphrase({ words: 99, separator: '.' }).split('.');
    expect(dotted).toHaveLength(MAX_PASSPHRASE_WORDS);
    for (const word of dotted) expect(WORDS).toContain(word);
    const short = generatePassphrase({ words: 1, separator: '-' });
    expect(short.split('-').length).toBeGreaterThanOrEqual(MIN_PASSPHRASE_WORDS);
  });

  it('guarantees one character from every selected set', () => {
    const options = { length: 20, lower: true, upper: true, digits: true, symbols: true };
    for (let run = 0; run < 40; run++) {
      const password = generatePassword(options);
      expect(password).toHaveLength(20);
      expect(password).toMatch(/[a-z]/);
      expect(password).toMatch(/[A-Z]/);
      expect(password).toMatch(/[2-9]/);
      expect(password).toMatch(/[^A-Za-z0-9]/);
    }
  });

  it('respects selected sets, length bounds, and the all-unchecked fallback', () => {
    const digitsOnly = generatePassword({
      length: 16,
      lower: false,
      upper: false,
      digits: true,
      symbols: false,
    });
    expect(digitsOnly).toMatch(/^[2-9]{16}$/);

    expect(
      generatePassword({ length: 1, lower: true, upper: false, digits: false, symbols: false }),
    ).toHaveLength(4);
    expect(
      generatePassword({ length: 500, lower: true, upper: false, digits: false, symbols: false }),
    ).toHaveLength(128);
    expect(
      generatePassword({
        length: Number.NaN,
        lower: false,
        upper: false,
        digits: false,
        symbols: false,
      }),
    ).toMatch(/^[a-z]{20}$/);
  });

  it('draws unbiased random integers in range', () => {
    expect(() => randomInt(0)).toThrow();
    expect(() => randomInt(-5)).toThrow();
    expect(randomInt(1)).toBe(0);
    const buckets = new Set<number>();
    for (let i = 0; i < 500; i++) {
      const value = randomInt(10);
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(10);
      buckets.add(value);
    }
    expect(buckets.size).toBe(10);
  });
});

const NOW = 1_700_000_000_000;
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

function entry(id: string, password: string, overrides: Partial<Entry> = {}): Entry {
  return {
    id,
    title: id,
    username: '',
    password,
    url: '',
    notes: '',
    tags: [],
    favorite: false,
    createdAt: NOW,
    updatedAt: NOW,
    passwordUpdatedAt: NOW,
    ...overrides,
  };
}

describe('health report', () => {
  it('reports all clear for an empty vault', () => {
    const report = analyzeHealth([], NOW);
    expect(report).toMatchObject({ total: 0, healthy: 0, issues: 0, reusedCount: 0 });
    expect(report.weak).toEqual([]);
    expect(report.old).toEqual([]);
    expect(report.empty).toEqual([]);
    expect(report.reused).toEqual([]);
  });

  it('keeps weak, reused, old, and empty categories disjoint and sorted by severity', () => {
    const entries: Entry[] = [
      entry('w1', 'password'),
      entry('w2', 'abcdefgh', { passwordUpdatedAt: NOW - 2 * YEAR_MS }),
      entry('w3', 'password'),
      entry('r1', 'SuperSecret!123'),
      entry('r2', 'SuperSecret!123', { passwordUpdatedAt: NOW - 2 * YEAR_MS }),
      entry('o1', 'Xk7$mQ2vLp9#Rt4wZ', { passwordUpdatedAt: NOW - 400 * 24 * 60 * 60 * 1000 }),
      entry('e1', '', { passwordUpdatedAt: NOW - 2 * YEAR_MS }),
      entry('h1', 'Lq9!vRt2#mKz7$Wp'),
    ];
    const report = analyzeHealth(entries, NOW);

    // Weak wins over old/reused; reused wins over old; empty is never healthy.
    expect(report.weak.map((e) => e.id).sort()).toEqual(['w1', 'w2', 'w3']);
    expect(report.reused).toHaveLength(1);
    expect(report.reused[0].password).toBe('SuperSecret!123');
    expect(report.reused[0].entries.map((e) => e.id).sort()).toEqual(['r1', 'r2']);
    expect(report.reusedCount).toBe(2);
    expect(report.old.map((e) => e.id)).toEqual(['o1']);
    expect(report.empty.map((e) => e.id)).toEqual(['e1']);

    expect(report.total).toBe(8);
    expect(report.healthy).toBe(1);
    expect(report.issues).toBe(7);
    const categorized = [
      ...report.weak,
      ...report.reused.flatMap((group) => group.entries),
      ...report.old,
      ...report.empty,
    ];
    expect(new Set(categorized).size).toBe(report.issues);
    expect(categorized.some((e) => e.id === 'h1')).toBe(false);
    expect(report.healthy).toBe(report.total - report.issues);
  });

  it('does not count a weak password reused by two entries as reused', () => {
    const report = analyzeHealth([entry('a', 'password'), entry('b', 'password')], NOW);
    expect(report.weak).toHaveLength(2);
    expect(report.reused).toEqual([]);
    expect(report.reusedCount).toBe(0);
    expect(report.healthy).toBe(0);
    expect(report.issues).toBe(2);
  });

  it('does not count an empty password as old', () => {
    const report = analyzeHealth([entry('a', '', { passwordUpdatedAt: NOW - 3 * YEAR_MS })], NOW);
    expect(report.empty).toHaveLength(1);
    expect(report.old).toEqual([]);
    expect(report.weak).toEqual([]);
    expect(report.healthy).toBe(0);
    expect(report.issues).toBe(1);
  });
});
