import { describe, it, expect } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  encryptVault,
  unlockVault,
  resealVault,
  parseVaultFile,
  WrongPasswordError,
  VaultFormatError,
  type VaultFile,
} from '../crypto';
import {
  VaultStore,
  createEntry,
  updateEntry,
  normalizePayload,
  sanitizeSettings,
  DEFAULT_SETTINGS,
  MAX_FAILED_ATTEMPTS,
} from '../store';
import { importVault, reencryptVault } from '../operations';

describe('crypto', () => {
  it('encrypts and decrypts a payload round-trip', () => {
    const payload = { entries: [{ title: 'GitHub', password: 'hunter2' }], settings: DEFAULT_SETTINGS };
    const { file, key } = encryptVault(payload, 'correct horse battery staple');
    expect(file.version).toBe(1);
    expect(file.kdf.algo).toBe('argon2id');
    // Plaintext must not appear anywhere in the file.
    expect(JSON.stringify(file)).not.toContain('hunter2');
    expect(JSON.stringify(file)).not.toContain('GitHub');
    const opened = unlockVault(file, 'correct horse battery staple');
    expect(opened.payload).toEqual(payload);
    expect(Buffer.from(opened.key).equals(Buffer.from(key))).toBe(true);
  });

  it('rejects a wrong password', () => {
    const { file } = encryptVault({ entries: [] }, 'right-password');
    expect(() => unlockVault(file, 'wrong-password')).toThrow(WrongPasswordError);
  });

  it('detects tampered ciphertext and header fields', () => {
    const { file } = encryptVault({ entries: [] }, 'pw');
    const tamperedData: VaultFile = { ...file, data: flipByte(file.data) };
    expect(() => unlockVault(tamperedData, 'pw')).toThrow(WrongPasswordError);
    const tamperedNonce: VaultFile = { ...file, nonce: flipByte(file.nonce) };
    expect(() => unlockVault(tamperedNonce, 'pw')).toThrow(WrongPasswordError);
    const tamperedSalt: VaultFile = {
      ...file,
      kdf: { ...file.kdf, salt: flipByte(file.kdf.salt) },
    };
    expect(() => unlockVault(tamperedSalt, 'pw')).toThrow(WrongPasswordError);
  });

  it('re-encrypts with a fresh nonce when resealing', () => {
    const { file, key } = encryptVault({ entries: [1] }, 'pw');
    const resealed = resealVault({ entries: [1, 2] }, key, file.kdf);
    expect(resealed.nonce).not.toBe(file.nonce);
    expect(resealed.data).not.toBe(file.data);
    expect(unlockVault(resealed, 'pw').payload).toEqual({ entries: [1, 2] });
  });

  it('rejects malformed vault files', () => {
    expect(() => parseVaultFile('not json')).toThrow(VaultFormatError);
    expect(() => parseVaultFile('{}')).toThrow(VaultFormatError);
    expect(() => parseVaultFile(JSON.stringify({ version: 2 }))).toThrow(VaultFormatError);
  });

  it('rejects unreasonable KDF parameters before deriving a key', () => {
    const { file } = encryptVault({ entries: [] }, 'pw');
    const withKdf = (patch: Record<string, unknown>): VaultFile =>
      ({ ...file, kdf: { ...file.kdf, ...patch } }) as VaultFile;

    // Each of these would otherwise make Argon2id allocate or iterate excessively.
    for (const bad of [
      { m: 262_145 },
      { m: 4096 },
      { m: 65_536.5 },
      { t: 11 },
      { t: 0 },
      { p: 5 },
      { p: 0 },
    ]) {
      const start = Date.now();
      expect(() => unlockVault(withKdf(bad), 'pw')).toThrow(VaultFormatError);
      expect(Date.now() - start).toBeLessThan(1000);
    }
    // The largest accepted parameters are still accepted (and still fail on wrong password).
    expect(() => unlockVault(withKdf({ m: 8192, t: 1, p: 1 }), 'pw')).toThrow(WrongPasswordError);
  });

  it('reports authenticated non-JSON plaintext as a format error, not wrong password', () => {
    const { file } = encryptVault(undefined, 'pw');
    try {
      unlockVault(file, 'pw');
      throw new Error('expected unlockVault to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(VaultFormatError);
      expect(err).not.toBeInstanceOf(WrongPasswordError);
    }
  });
});

function flipByte(b64: string): string {
  const buf = Buffer.from(b64, 'base64');
  buf[0] ^= 0xff;
  return buf.toString('base64');
}

describe('store', () => {
  it('creates, updates and normalizes entries', () => {
    const entry = createEntry({
      title: '  GitHub  ',
      username: ' me ',
      password: 'abc',
      tags: ['Work', 'work', ' dev ', '  '],
    });
    expect(entry.title).toBe('GitHub');
    expect(entry.username).toBe('me');
    expect(entry.tags).toEqual(['Work', 'dev']);
    const updated = updateEntry(entry, { title: 'GitHub', password: 'new' }, entry.createdAt + 1000);
    expect(updated.title).toBe('GitHub');
    expect(updated.passwordUpdatedAt).toBe(entry.createdAt + 1000);
    expect(updated.createdAt).toBe(entry.createdAt);
    const renamed = updateEntry(updated, { title: '  GH  ' }, entry.createdAt + 2000);
    expect(renamed.title).toBe('GH');
    expect(renamed.passwordUpdatedAt).toBe(updated.passwordUpdatedAt);
    const payload = normalizePayload({
      entries: [{ title: '  x  ' }],
      settings: { autoLockMinutes: 9999, clipboardClearSeconds: 'nope' },
    });
    expect(payload.entries).toHaveLength(1);
    expect(payload.entries[0].title).toBe('x');
    // Out-of-range values snap to the nearest allowed preset.
    expect(payload.settings).toEqual({ autoLockMinutes: 60, clipboardClearSeconds: 30 });
  });

  it('deduplicates and repairs entry ids during normalization', () => {
    const payload = normalizePayload({
      entries: [
        { id: 'dup', title: 'One' },
        { id: 'dup', title: 'Two' },
        { id: 'bad"id]', title: 'Three' },
        { id: 'ok_id-1', title: 'Four' },
        { id: 'ok_id-1', title: 'Five' },
      ],
    });
    const ids = payload.entries.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(5);
    expect(ids[3]).toBe('ok_id-1');
    for (const id of ids) {
      expect(id).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
    }
    expect(payload.entries.map((entry) => entry.title)).toEqual([
      'One',
      'Two',
      'Three',
      'Four',
      'Five',
    ]);
  });

  it('sanitizes settings onto allowed presets', () => {
    expect(sanitizeSettings({ autoLockMinutes: -5, clipboardClearSeconds: 999 }, DEFAULT_SETTINGS)).toEqual({
      autoLockMinutes: 0,
      clipboardClearSeconds: 120,
    });
    // Ties prefer the safer, smaller preset.
    expect(sanitizeSettings({ autoLockMinutes: 45, clipboardClearSeconds: 45 }, DEFAULT_SETTINGS)).toEqual({
      autoLockMinutes: 30,
      clipboardClearSeconds: 30,
    });
    expect(sanitizeSettings({ autoLockMinutes: 16, clipboardClearSeconds: 16 }, DEFAULT_SETTINGS)).toEqual({
      autoLockMinutes: 15,
      clipboardClearSeconds: 15,
    });
    expect(sanitizeSettings({}, DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
    expect(
      sanitizeSettings(
        { autoLockMinutes: undefined, clipboardClearSeconds: undefined },
        { autoLockMinutes: 30, clipboardClearSeconds: 60 },
      ),
    ).toEqual({ autoLockMinutes: 30, clipboardClearSeconds: 60 });
  });

  it('writes atomically, keeps a backup and exports', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'securevault-test-'));
    try {
      const store = new VaultStore(dir);
      expect(await store.exists()).toBe(false);
      expect(await store.hasValidBackup()).toBe(false);
      expect(await store.restoreBackup()).toBe(false);

      const first = encryptVault({ entries: [], settings: DEFAULT_SETTINGS }, 'pw1').file;
      await store.write(first);
      expect(await store.exists()).toBe(true);
      expect(await store.read()).toEqual(first);

      const second = encryptVault({ entries: [], settings: DEFAULT_SETTINGS }, 'pw2').file;
      await store.write(second);
      expect(await store.read()).toEqual(second);
      // Backup holds the previous version.
      expect(parseVaultFile(await fs.readFile(store.backupPath, 'utf8'))).toEqual(first);
      expect(await store.hasValidBackup()).toBe(true);

      const dest = path.join(dir, 'backup-export.pmv');
      await store.exportTo(dest);
      expect(await store.readFrom(dest)).toEqual(second);

      expect(await store.restoreBackup()).toBe(true);
      expect(await store.read()).toEqual(first);

      // A corrupted backup is rejected and never overwrites the vault.
      await fs.writeFile(store.backupPath, '{"broken":true}', 'utf8');
      expect(await store.hasValidBackup()).toBe(false);
      expect(await store.restoreBackup()).toBe(false);
      expect(await store.read()).toEqual(first);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('removes the old backup when keepBackup is false', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'securevault-test-'));
    try {
      const store = new VaultStore(dir);
      const first = encryptVault({ entries: [], settings: DEFAULT_SETTINGS }, 'pw1').file;
      const second = encryptVault({ entries: [], settings: DEFAULT_SETTINGS }, 'pw2').file;
      const third = encryptVault({ entries: [], settings: DEFAULT_SETTINGS }, 'pw3').file;
      await store.write(first, { keepBackup: false });
      await store.write(second, { keepBackup: false });
      expect(await store.hasValidBackup()).toBe(false);
      await store.write(third);
      expect(await store.hasValidBackup()).toBe(true);
      // Replacing without a backup must remove the stale old-key copy too.
      await store.write(first, { keepBackup: false });
      expect(await store.hasValidBackup()).toBe(false);
      await expect(fs.access(store.backupPath)).rejects.toBeTruthy();
      expect(await store.read()).toEqual(first);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('persists the failed-attempt counter best-effort and caps it', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'securevault-test-'));
    try {
      const store = new VaultStore(dir);
      expect(await store.readFailedAttempts()).toBe(0);
      await store.writeFailedAttempts(3);
      expect(await store.readFailedAttempts()).toBe(3);
      await store.writeFailedAttempts(9999);
      expect(await store.readFailedAttempts()).toBe(MAX_FAILED_ATTEMPTS);
      await fs.writeFile(store.throttlePath, 'not json', 'utf8');
      expect(await store.readFailedAttempts()).toBe(0);
      await store.writeFailedAttempts(2);
      await store.writeFailedAttempts(0);
      await expect(fs.access(store.throttlePath)).rejects.toBeTruthy();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('vault operations', () => {
  it('re-encrypts under a new password and removes the old-key backup', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'securevault-test-'));
    try {
      const store = new VaultStore(dir);
      const payload = {
        entries: [createEntry({ title: 'GitHub', password: 'hunter2' })],
        settings: DEFAULT_SETTINGS,
      };
      const first = encryptVault({ entries: [], settings: DEFAULT_SETTINGS }, 'old-password').file;
      await store.write(first, { keepBackup: false });
      // A normal save keeps a backup of the old-key vault; changing the password must remove it.
      await store.write(resealVault(payload, unlockVault(first, 'old-password').key, first.kdf));
      expect(await store.hasValidBackup()).toBe(true);

      const result = await reencryptVault(store, 'old-password', 'new-password');
      expect(result.payload.entries).toHaveLength(1);
      expect(result.key).toHaveLength(32);
      expect(result.kdf.salt).not.toBe(first.kdf.salt);
      result.key.fill(0);

      expect(await store.hasValidBackup()).toBe(false);
      await expect(fs.access(store.backupPath)).rejects.toBeTruthy();
      const opened = await store.read();
      expect(() => unlockVault(opened, 'old-password')).toThrow(WrongPasswordError);
      const withNew = unlockVault(opened, 'new-password');
      expect(withNew.payload).toMatchObject({ entries: [{ title: 'GitHub', password: 'hunter2' }] });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('leaves the vault untouched when the current password is wrong', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'securevault-test-'));
    try {
      const store = new VaultStore(dir);
      const first = encryptVault({ entries: [], settings: DEFAULT_SETTINGS }, 'right-password').file;
      await store.write(first, { keepBackup: false });
      const second = encryptVault({ entries: [], settings: DEFAULT_SETTINGS }, 'right-password').file;
      await store.write(second);
      await expect(reencryptVault(store, 'wrong-password', 'new-password')).rejects.toThrow(
        WrongPasswordError,
      );
      expect(await store.read()).toEqual(second);
      expect(await store.hasValidBackup()).toBe(true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('imports a backup under a fresh salt and clears the replaced backup', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'securevault-test-'));
    try {
      const store = new VaultStore(dir);
      const current = encryptVault({ entries: [], settings: DEFAULT_SETTINGS }, 'current-pw').file;
      await store.write(current, { keepBackup: false });
      await store.write(encryptVault({ entries: [], settings: DEFAULT_SETTINGS }, 'current-pw').file);
      expect(await store.hasValidBackup()).toBe(true);

      const exported = encryptVault(
        { entries: [createEntry({ title: 'Imported', password: 'secret' })], settings: DEFAULT_SETTINGS },
        'import-pw',
      );
      const src = path.join(dir, 'exported.pmv');
      await fs.writeFile(src, JSON.stringify(exported.file), 'utf8');

      await importVault(store, src, 'import-pw');
      expect(await store.hasValidBackup()).toBe(false);
      const opened = await store.read();
      expect(opened.kdf.salt).not.toBe(exported.file.kdf.salt);
      expect(() => unlockVault(opened, 'current-pw')).toThrow(WrongPasswordError);
      const withImport = unlockVault(opened, 'import-pw');
      expect(withImport.payload).toMatchObject({ entries: [{ title: 'Imported' }] });

      // A wrong password or malformed file never replaces the current vault.
      await expect(importVault(store, src, 'nope')).rejects.toThrow(WrongPasswordError);
      expect(unlockVault(await store.read(), 'import-pw').payload).toMatchObject({
        entries: [{ title: 'Imported' }],
      });
      const bad = path.join(dir, 'bad.pmv');
      await fs.writeFile(bad, 'garbage', 'utf8');
      await expect(importVault(store, bad, 'import-pw')).rejects.toThrow(VaultFormatError);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
