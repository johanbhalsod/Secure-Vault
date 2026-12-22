import { argon2id } from '@noble/hashes/argon2.js';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { randomBytes } from 'node:crypto';

export interface KdfParams {
  algo: 'argon2id';
  /** Memory cost in KiB */
  m: number;
  /** Time cost (iterations) */
  t: number;
  /** Parallelism */
  p: number;
  /** 16-byte salt, base64 */
  salt: string;
}

export interface VaultFile {
  version: 1;
  kdf: KdfParams;
  /** 24-byte XChaCha20 nonce, base64 */
  nonce: string;
  /** Ciphertext + Poly1305 tag, base64 */
  data: string;
}

export const DEFAULT_KDF = { m: 65536, t: 3, p: 1 } as const;
export const KEY_LENGTH = 32;

const SALT_LENGTH = 16;
const NONCE_LENGTH = 24;
const AAD = new TextEncoder().encode('secure-vault:v1');
const enc = new TextEncoder();
const dec = new TextDecoder();

export class WrongPasswordError extends Error {
  constructor() {
    super('Incorrect master password');
    this.name = 'WrongPasswordError';
  }
}

export class VaultFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VaultFormatError';
  }
}

export function deriveKey(
  password: string,
  salt: Uint8Array,
  params: { m: number; t: number; p: number },
): Uint8Array {
  return argon2id(enc.encode(password.normalize('NFKC')), salt, {
    t: params.t,
    m: params.m,
    p: params.p,
    dkLen: KEY_LENGTH,
  });
}

function encryptWithKey(payload: unknown, key: Uint8Array, kdf: KdfParams): VaultFile {
  const nonce = randomBytes(NONCE_LENGTH);
  const plaintext = enc.encode(JSON.stringify(payload));
  const ciphertext = xchacha20poly1305(key, nonce, AAD).encrypt(plaintext);
  return {
    version: 1,
    kdf,
    nonce: nonce.toString('base64'),
    data: Buffer.from(ciphertext).toString('base64'),
  };
}

/** Encrypt a payload with a brand-new key derived from `password`. */
export function encryptVault(payload: unknown, password: string): { file: VaultFile; key: Uint8Array } {
  const salt = randomBytes(SALT_LENGTH);
  const kdf: KdfParams = { algo: 'argon2id', ...DEFAULT_KDF, salt: salt.toString('base64') };
  const key = deriveKey(password, salt, kdf);
  return { file: encryptWithKey(payload, key, kdf), key };
}

/** Re-encrypt a payload with an already-derived key (fresh random nonce). */
export function resealVault(payload: unknown, key: Uint8Array, kdf: KdfParams): VaultFile {
  return encryptWithKey(payload, key, kdf);
}

/**
 * Decrypt a vault file. Throws WrongPasswordError on a bad password or tampered
 * ciphertext, and VaultFormatError when the authenticated plaintext is not valid JSON.
 */
export function unlockVault(file: VaultFile, password: string): { payload: unknown; key: Uint8Array } {
  validateFile(file);
  const salt = Buffer.from(file.kdf.salt, 'base64');
  const key = deriveKey(password, salt, file.kdf);
  let plaintext: Uint8Array;
  try {
    const nonce = Buffer.from(file.nonce, 'base64');
    const ciphertext = Buffer.from(file.data, 'base64');
    plaintext = xchacha20poly1305(key, nonce, AAD).decrypt(ciphertext);
  } catch {
    key.fill(0);
    throw new WrongPasswordError();
  }
  try {
    return { payload: JSON.parse(dec.decode(plaintext)), key };
  } catch {
    key.fill(0);
    throw new VaultFormatError('Vault contents are not valid JSON');
  }
}

export function validateFile(file: unknown): asserts file is VaultFile {
  if (typeof file !== 'object' || file === null) throw new VaultFormatError('Vault file is not an object');
  const f = file as Record<string, unknown>;
  if (f.version !== 1) throw new VaultFormatError('Unsupported vault version');
  const kdf = f.kdf as Record<string, unknown> | undefined;
  if (!kdf || kdf.algo !== 'argon2id') throw new VaultFormatError('Unsupported key derivation');
  const int = (v: unknown) => typeof v === 'number' && Number.isInteger(v);
  // Cap KDF cost so a crafted or imported vault file cannot force an unbounded Argon2id run.
  if (!int(kdf.m) || (kdf.m as number) < 8192 || (kdf.m as number) > 262_144) {
    throw new VaultFormatError('Invalid KDF memory parameter');
  }
  if (!int(kdf.t) || (kdf.t as number) < 1 || (kdf.t as number) > 10) {
    throw new VaultFormatError('Invalid KDF time parameter');
  }
  if (!int(kdf.p) || (kdf.p as number) < 1 || (kdf.p as number) > 4) {
    throw new VaultFormatError('Invalid KDF parallelism parameter');
  }
  if (typeof kdf.salt !== 'string' || Buffer.from(kdf.salt, 'base64').length !== SALT_LENGTH) {
    throw new VaultFormatError('Invalid KDF salt');
  }
  if (typeof f.nonce !== 'string' || Buffer.from(f.nonce, 'base64').length !== NONCE_LENGTH) {
    throw new VaultFormatError('Invalid nonce');
  }
  if (typeof f.data !== 'string' || f.data.length === 0) {
    throw new VaultFormatError('Missing vault data');
  }
}

export function parseVaultFile(text: string): VaultFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new VaultFormatError('Vault file is not valid JSON');
  }
  validateFile(raw);
  return raw;
}
