/** Idle auto-lock scheduler (setTimeout-based so it can be unit-tested with fake timers). */
export class IdleLock {
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly onIdle: () => void) {}

  /** (Re)start the idle timer. `minutes <= 0` disables auto-lock. */
  schedule(minutes: number): void {
    this.cancel();
    if (!Number.isFinite(minutes) || minutes <= 0) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.onIdle();
    }, minutes * 60_000);
  }

  cancel(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  get pending(): boolean {
    return this.timer !== null;
  }
}
