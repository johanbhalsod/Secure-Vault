import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseVaultFile, type VaultFile } from './crypto';

export interface Entry {
  id: string;
  title: string;
  username: string;
  password: string;
  url: string;
  notes: string;
  tags: string[];
  favorite: boolean;
  createdAt: number;
  updatedAt: number;
  passwordUpdatedAt: number;
}

export interface Settings {
  /** Idle minutes before auto-lock; 0 = never */
  autoLockMinutes: number;
  /** Seconds before the clipboard is cleared; 0 = never */
  clipboardClearSeconds: number;
}

export interface Payload {
  entries: Entry[];
  settings: Settings;
}

export const DEFAULT_SETTINGS: Settings = { autoLockMinutes: 5, clipboardClearSeconds: 30 };
export const VAULT_FILENAME = 'securevault.pmv';
export const MAX_FAILED_ATTEMPTS = 20;

/** Keep in sync with src/types.ts (renderer presets). */
export const AUTO_LOCK_PRESETS = [0, 1, 5, 15, 30, 60] as const;
export const CLIPBOARD_CLEAR_PRESETS = [0, 5, 15, 30, 60, 120] as const;

export type EntryInput = Partial<Omit<Entry, 'id' | 'createdAt' | 'updatedAt' | 'passwordUpdatedAt'>>;

export function createEntry(input: EntryInput, now = Date.now()): Entry {
  return {
    id: randomUUID(),
    title: cleanText(input.title, 200) || 'Untitled',
    username: cleanText(input.username, 500),
    password: typeof input.password === 'string' ? input.password : '',
    url: cleanText(input.url, 1000),
    notes: cleanText(input.notes, 20000),
    tags: cleanTags(input.tags),
    favorite: Boolean(input.favorite),
    createdAt: now,
    updatedAt: now,
    passwordUpdatedAt: now,
  };
}

export function updateEntry(existing: Entry, input: EntryInput, now = Date.now()): Entry {
  const next: Entry = {
    ...existing,
    title: cleanText(input.title ?? existing.title, 200) || 'Untitled',
    username: cleanText(input.username ?? existing.username, 500),
    password: typeof input.password === 'string' ? input.password : existing.password,
    url: cleanText(input.url ?? existing.url, 1000),
    notes: cleanText(input.notes ?? existing.notes, 20000),
    tags: input.tags === undefined ? existing.tags : cleanTags(input.tags),
    favorite: input.favorite === undefined ? existing.favorite : Boolean(input.favorite),
    updatedAt: now,
    passwordUpdatedAt: existing.passwordUpdatedAt,
  };
  if (next.password !== existing.password) next.passwordUpdatedAt = now;
  return next;
}

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function cleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of value) {
    if (typeof raw !== 'string') continue;
    const tag = raw.trim().slice(0, 40);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= 20) break;
  }
  return out;
}

/** Snap an arbitrary stored number onto the nearest allowed preset (ties prefer the safer, smaller value). */
function snapToPreset(value: unknown, presets: readonly number[], fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const first = presets[0];
  const last = presets[presets.length - 1];
  const clamped = Math.min(last, Math.max(first, value));
  let best = first;
  let bestDiff = Infinity;
  for (const preset of presets) {
    const diff = Math.abs(preset - clamped);
    if (diff < bestDiff) {
      best = preset;
      bestDiff = diff;
    }
  }
  return best;
}

const ENTRY_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

/** Coerce decrypted data into a valid Payload, tolerating missing/extra fields. */
export function normalizePayload(raw: unknown): Payload {
  const obj = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const entries: Entry[] = [];
  const seenIds = new Set<string>();
  const now = Date.now();
  if (Array.isArray(obj.entries)) {
    for (const item of obj.entries) {
      if (typeof item !== 'object' || item === null) continue;
      const e = item as Record<string, unknown>;
      let id =
        typeof e.id === 'string' && ENTRY_ID_PATTERN.test(e.id) && !seenIds.has(e.id)
          ? e.id
          : randomUUID();
      while (seenIds.has(id)) id = randomUUID();
      seenIds.add(id);
      entries.push({
        id,
        title: cleanText(e.title, 200) || 'Untitled',
        username: cleanText(e.username, 500),
        password: typeof e.password === 'string' ? e.password : '',
        url: cleanText(e.url, 1000),
        notes: cleanText(e.notes, 20000),
        tags: cleanTags(e.tags),
        favorite: Boolean(e.favorite),
        createdAt: finiteOr(e.createdAt, now),
        updatedAt: finiteOr(e.updatedAt, now),
        passwordUpdatedAt: finiteOr(e.passwordUpdatedAt, now),
      });
    }
  }
  const s = (typeof obj.settings === 'object' && obj.settings !== null ? obj.settings : {}) as Record<string, unknown>;
  return { entries, settings: sanitizeSettings(s, DEFAULT_SETTINGS) };
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function sanitizeSettings(input: Partial<Settings>, current: Settings): Settings {
  const raw = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  return {
    autoLockMinutes:
      raw.autoLockMinutes === undefined
        ? snapToPreset(current.autoLockMinutes, AUTO_LOCK_PRESETS, DEFAULT_SETTINGS.autoLockMinutes)
        : snapToPreset(raw.autoLockMinutes, AUTO_LOCK_PRESETS, current.autoLockMinutes),
    clipboardClearSeconds:
      raw.clipboardClearSeconds === undefined
        ? snapToPreset(current.clipboardClearSeconds, CLIPBOARD_CLEAR_PRESETS, DEFAULT_SETTINGS.clipboardClearSeconds)
        : snapToPreset(raw.clipboardClearSeconds, CLIPBOARD_CLEAR_PRESETS, current.clipboardClearSeconds),
  };
}

export interface WriteOptions {
  /**
   * Keep the previous vault as `.bak` (default true). Pass false when re-encrypting with a
   * new key or replacing the vault via import, so no old-key copy is left behind.
   */
  keepBackup?: boolean;
}

/** File-system operations for the encrypted vault file (no crypto here). */
export class VaultStore {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  get vaultPath(): string {
    return path.join(this.dir, VAULT_FILENAME);
  }

  get backupPath(): string {
    return this.vaultPath + '.bak';
  }

  get throttlePath(): string {
    return this.vaultPath + '.throttle';
  }

  async exists(): Promise<boolean> {
    try {
      await fs.access(this.vaultPath);
      return true;
    } catch {
      return false;
    }
  }

  async read(): Promise<VaultFile> {
    return parseVaultFile(await fs.readFile(this.vaultPath, 'utf8'));
  }

  /** Atomic write: temp file, then rename. Keeps the previous vault as .bak unless disabled. */
  async write(file: VaultFile, options: WriteOptions = {}): Promise<void> {
    const keepBackup = options.keepBackup !== false;
    await fs.mkdir(this.dir, { recursive: true });
    const tmp = this.vaultPath + '.tmp';
    await fs.writeFile(tmp, JSON.stringify(file, null, 2), { encoding: 'utf8', mode: 0o600 });
    try {
      if (keepBackup) {
        try {
          await fs.copyFile(this.vaultPath, this.backupPath);
        } catch {
          // No previous vault yet.
        }
      } else {
        // Remove any stale backup before replacing the vault, so an old-key copy can never survive.
        await fs.rm(this.backupPath, { force: true });
      }
      await fs.rename(tmp, this.vaultPath);
    } catch (err) {
      await fs.rm(tmp, { force: true }).catch(() => {});
      throw err;
    }
  }

  /** True when `.bak` exists and parses as a well-formed vault file. */
  async hasValidBackup(): Promise<boolean> {
    try {
      await this.readFrom(this.backupPath);
      return true;
    } catch {
      return false;
    }
  }

  /** Atomically replace the vault with the backup, but only if the backup is a valid vault file. */
  async restoreBackup(): Promise<boolean> {
    const tmp = this.vaultPath + '.tmp';
    try {
      await this.readFrom(this.backupPath);
      await fs.copyFile(this.backupPath, tmp);
      await fs.rename(tmp, this.vaultPath);
      return true;
    } catch {
      await fs.rm(tmp, { force: true }).catch(() => {});
      return false;
    }
  }

  async exportTo(dest: string): Promise<void> {
    await fs.copyFile(this.vaultPath, dest);
  }

  async readFrom(src: string): Promise<VaultFile> {
    return parseVaultFile(await fs.readFile(src, 'utf8'));
  }

  /** Persisted wrong-password counter (best effort; 0 when missing/corrupt). */
  async readFailedAttempts(): Promise<number> {
    try {
      const raw = JSON.parse(await fs.readFile(this.throttlePath, 'utf8')) as Record<string, unknown>;
      const value = raw.failedAttempts;
      if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
      return Math.max(0, Math.min(MAX_FAILED_ATTEMPTS, Math.floor(value)));
    } catch {
      return 0;
    }
  }

  async writeFailedAttempts(count: number): Promise<void> {
    try {
      if (!Number.isFinite(count) || count <= 0) {
        await fs.rm(this.throttlePath, { force: true });
        return;
      }
      await fs.mkdir(this.dir, { recursive: true });
      const value = Math.min(MAX_FAILED_ATTEMPTS, Math.floor(count));
      const tmp = this.throttlePath + '.tmp';
      await fs.writeFile(tmp, JSON.stringify({ failedAttempts: value }), { encoding: 'utf8', mode: 0o600 });
      await fs.rename(tmp, this.throttlePath);
    } catch {
      // Throttle persistence is non-critical; the in-memory counter still applies.
    }
  }
}
