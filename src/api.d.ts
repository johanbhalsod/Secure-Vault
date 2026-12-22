import type { Entry, EntryInput, Result, Settings } from './types';

declare global {
  interface Window {
    vaultApi: {
      info(): Promise<Result<{ vaultPath: string; version: string }>>;
      status(): Promise<Result<{ exists: boolean; unlocked: boolean; hasBackup: boolean }>>;
      create(password: string): Promise<Result<{ entries: Entry[]; settings: Settings }>>;
      unlock(password: string): Promise<Result<{ entries: Entry[]; settings: Settings }>>;
      lock(): Promise<Result<boolean>>;
      listEntries(): Promise<Result<{ entries: Entry[]; settings: Settings }>>;
      addEntry(input: EntryInput): Promise<Result<Entry>>;
      updateEntry(id: string, input: EntryInput): Promise<Result<Entry>>;
      deleteEntry(id: string): Promise<Result<boolean>>;
      changeMasterPassword(current: string, next: string): Promise<Result<boolean>>;
      exportBackup(): Promise<Result<string>>;
      pickImportFile(): Promise<Result<string>>;
      importBackup(password: string): Promise<Result<boolean>>;
      restoreBackup(): Promise<Result<boolean>>;
      setSettings(partial: Partial<Settings>): Promise<Result<Settings>>;
      copy(text: string, sensitive: boolean): Promise<Result<boolean>>;
      revealVault(): Promise<Result<boolean>>;
      activity(): void;
      onLocked(callback: (reason: string) => void): () => void;
    };
  }
}

export {};
