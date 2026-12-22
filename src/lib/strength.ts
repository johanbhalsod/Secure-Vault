import zxcvbn from 'zxcvbn';

export interface Strength {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  warning: string;
}

const LABELS = ['Very weak', 'Weak', 'Fair', 'Strong', 'Very strong'] as const;

export const MIN_MASTER_PASSWORD_LENGTH = 8;
export const MAX_MASTER_PASSWORD_LENGTH = 1024;
/** zxcvbn cost grows sharply with input length; 128 chars is far beyond any realistic weak password. */
const MAX_SCORED_LENGTH = 128;

export function measureStrength(password: string): Strength {
  if (!password) return { score: 0, label: 'Empty', warning: '' };
  // Bound the work zxcvbn has to do if a giant pasted string is ever passed in.
  const sample =
    password.length > MAX_SCORED_LENGTH ? password.slice(0, MAX_SCORED_LENGTH) : password;
  const result = zxcvbn(sample);
  const score = result.score as 0 | 1 | 2 | 3 | 4;
  return {
    score,
    label: LABELS[score],
    warning: result.feedback.warning ?? '',
  };
}

export type MasterPasswordProblem = 'password-too-short' | 'password-too-long' | 'password-too-weak';

/**
 * Single source of truth for master-password policy. Used by the renderer for inline
 * feedback and by the Electron main process (which enforces it for create/change/import).
 */
export function masterPasswordProblem(password: string): MasterPasswordProblem | null {
  if (typeof password !== 'string' || password.length < MIN_MASTER_PASSWORD_LENGTH) {
    return 'password-too-short';
  }
  if (password.length > MAX_MASTER_PASSWORD_LENGTH) return 'password-too-long';
  if (measureStrength(password).score < 2) return 'password-too-weak';
  return null;
}

/** Minimum bar for a master password. */
export function isAcceptableMasterPassword(password: string): boolean {
  return masterPasswordProblem(password) === null;
}
