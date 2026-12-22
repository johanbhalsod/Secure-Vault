import type { Entry } from '../types';
import { measureStrength } from './strength';

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export interface ReusedGroup {
  password: string;
  entries: Entry[];
}

export interface HealthReport {
  total: number;
  weak: Entry[];
  reused: ReusedGroup[];
  /** Number of entries that share a reused password. */
  reusedCount: number;
  old: Entry[];
  /** Entries with no password saved. Never counted as healthy. */
  empty: Entry[];
  /** Entries with a non-empty password and no weak/reused/old issue. */
  healthy: number;
  /** Number of entries with at least one issue (weak, reused, old, or empty). */
  issues: number;
}

/**
 * Classify entries into disjoint categories so counts never double-count:
 * weak > reused > old > empty. `healthy` excludes entries without a password.
 */
export function analyzeHealth(entries: Entry[], now = Date.now()): HealthReport {
  const empty = entries.filter((entry) => entry.password === '');
  const emptySet = new Set(empty);

  const weak = entries.filter(
    (entry) => entry.password !== '' && measureStrength(entry.password).score <= 2,
  );
  const weakSet = new Set(weak);

  const byPassword = new Map<string, Entry[]>();
  for (const entry of entries) {
    if (entry.password === '' || weakSet.has(entry)) continue;
    const group = byPassword.get(entry.password);
    if (group) group.push(entry);
    else byPassword.set(entry.password, [entry]);
  }
  const reused = [...byPassword.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([password, group]) => ({ password, entries: group }));
  const reusedEntries = reused.flatMap((group) => group.entries);
  const reusedSet = new Set(reusedEntries);

  const old = entries.filter(
    (entry) =>
      entry.password !== '' &&
      !weakSet.has(entry) &&
      !reusedSet.has(entry) &&
      now - entry.passwordUpdatedAt > YEAR_MS,
  );
  const oldSet = new Set(old);

  const flagged = new Set<Entry>([
    ...weakSet,
    ...reusedSet,
    ...oldSet,
    ...emptySet,
  ]);

  return {
    total: entries.length,
    weak,
    reused,
    reusedCount: reusedEntries.length,
    old,
    empty,
    healthy: entries.length - flagged.size,
    issues: flagged.size,
  };
}
