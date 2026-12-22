import { encryptVault, unlockVault, type KdfParams } from './crypto';
import { normalizePayload, type Payload, type VaultStore } from './store';

export interface ReencryptedVault {
  payload: Payload;
  /** Freshly derived key for the new password; the caller owns and must zero this buffer. */
  key: Uint8Array;
  kdf: KdfParams;
}

/**
 * Re-encrypt the vault with a new master password. Verifies the current password against
 * the file on disk, writes the new vault without keeping the old-key `.bak` copy, and
 * returns the new session material. Throws WrongPasswordError when `currentPassword` is wrong.
 */
export async function reencryptVault(
  store: VaultStore,
  currentPassword: string,
  nextPassword: string,
): Promise<ReencryptedVault> {
  const file = await store.read();
  const unlocked = unlockVault(file, currentPassword);
  unlocked.key.fill(0);
  const payload = normalizePayload(unlocked.payload);
  const created = encryptVault(payload, nextPassword);
  try {
    await store.write(created.file, { keepBackup: false });
  } catch (err) {
    created.key.fill(0);
    throw err;
  }
  return { payload, key: created.key, kdf: created.file.kdf };
}

/**
 * Unlock an exported/imported vault file with `password`, re-encrypt it under a fresh salt,
 * and replace the current vault. No backup of the replaced vault is kept.
 */
export async function importVault(store: VaultStore, src: string, password: string): Promise<void> {
  const file = await store.readFrom(src);
  const unlocked = unlockVault(file, password);
  unlocked.key.fill(0);
  const payload = normalizePayload(unlocked.payload);
  const created = encryptVault(payload, password);
  try {
    await store.write(created.file, { keepBackup: false });
  } finally {
    created.key.fill(0);
  }
}
