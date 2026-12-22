import { createHash } from 'node:crypto';

export interface ClipboardAdapter {
  /** Write text; sensitive copies may also set platform flags to stay out of history. */
  write(text: string, sensitive: boolean): Promise<void>;
  readText(): Promise<string>;
  clear(): void;
}

function digest(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Tracks sensitive clipboard copies and clears them after the configured timeout or when
 * the vault locks/quits. Only a SHA-256 digest of the pending secret is retained, never
 * another plaintext copy. `unref()` keeps the timer from holding the process alive.
 */
export class ClipboardGuard {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pendingDigest: string | null = null;
  private generation = 0;
  private chain: Promise<void> = Promise.resolve();

  constructor(private readonly adapter: ClipboardAdapter) {}

  /** Serialize clipboard writes in call order. */
  copy(value: string, sensitive: boolean, clearAfterSeconds: number): Promise<void> {
    const run = this.chain.then(() => this.performCopy(value, sensitive, clearAfterSeconds));
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async performCopy(value: string, sensitive: boolean, clearAfterSeconds: number): Promise<void> {
    const generation = ++this.generation;
    this.cancelTimer();
    this.pendingDigest = null;
    await this.adapter.write(value, sensitive);
    if (!sensitive) return;
    const pending = digest(value);
    this.pendingDigest = pending;
    const seconds = Number.isFinite(clearAfterSeconds) ? clearAfterSeconds : 0;
    if (seconds > 0) {
      this.timer = setTimeout(() => {
        this.timer = null;
        void this.expire(generation, pending);
      }, seconds * 1000);
      this.timer.unref?.();
    }
  }

  private async expire(generation: number, pending: string): Promise<void> {
    if (this.generation !== generation || this.pendingDigest !== pending) return;
    try {
      const current = await this.adapter.readText();
      // A newer copy or a lock may have happened while reading.
      if (this.generation !== generation || this.pendingDigest !== pending) return;
      this.pendingDigest = null;
      // Only clear if the clipboard still holds the secret we copied.
      if (digest(current) === pending) this.adapter.clear();
    } catch {
      if (this.generation === generation) this.pendingDigest = null;
    }
  }

  /** Immediately clear the clipboard if it may still hold a sensitive value we copied. */
  clearSensitive(): void {
    this.generation++;
    this.cancelTimer();
    if (this.pendingDigest === null) return;
    this.pendingDigest = null;
    try {
      this.adapter.clear();
    } catch {
      // Clipboard unavailable (e.g. during shutdown).
    }
  }

  get hasPendingSensitive(): boolean {
    return this.pendingDigest !== null;
  }

  private cancelTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
