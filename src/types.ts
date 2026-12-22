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
  autoLockMinutes: number;
  clipboardClearSeconds: number;
}

export type EntryInput = Partial<
  Pick<Entry, 'title' | 'username' | 'password' | 'url' | 'notes' | 'tags' | 'favorite'>
>;

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export const DEFAULT_SETTINGS: Settings = { autoLockMinutes: 5, clipboardClearSeconds: 30 };

/** Preset values accepted for auto-lock (minutes; 0 = never). Kept in sync with electron/vault/store.ts. */
export const AUTO_LOCK_PRESETS = [0, 1, 5, 15, 30, 60] as const;
/** Preset values accepted for clipboard clearing (seconds; 0 = never). Kept in sync with electron/vault/store.ts. */
export const CLIPBOARD_CLEAR_PRESETS = [0, 5, 15, 30, 60, 120] as const;
