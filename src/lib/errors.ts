import type { MasterPasswordProblem } from './strength';

/** Human-readable explanation for a rejected master password. */
export function masterPasswordErrorMessage(problem: MasterPasswordProblem): string {
  switch (problem) {
    case 'password-too-short':
      return 'Master password must be at least 8 characters. Use a longer, stronger passphrase.';
    case 'password-too-long':
      return 'Master password is too long (maximum 1024 characters).';
    case 'password-too-weak':
      return 'That master password is too easy to guess. Use a longer, stronger passphrase or a mix of words, numbers, and symbols.';
  }
}

/** Map an error code returned from the main process to a friendly message. */
export function friendlyError(code: string): string {
  switch (code) {
    case 'password-too-short':
    case 'password-too-long':
    case 'password-too-weak':
      return masterPasswordErrorMessage(code);
    case 'vault-exists':
      return 'A vault already exists in this folder. Unlock it or move the vault file away.';
    case 'vault-format':
      return 'This vault file is damaged or is not a valid Secure Vault file.';
    case 'vault-locked':
      return 'The vault is locked. Unlock it and try again.';
    case 'vault-unlocked':
      return 'Lock the vault before restoring a backup.';
    case 'no-backup':
      return 'No valid backup was found to restore.';
    case 'import-not-picked':
      return 'Choose a backup file first.';
    case 'canceled':
      return 'Canceled.';
    default:
      return 'Something went wrong. Check the vault file and try again.';
  }
}
