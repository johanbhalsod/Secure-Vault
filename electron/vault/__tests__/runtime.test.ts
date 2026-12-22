import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { throttleDelayMs } from '../throttle';
import { IdleLock } from '../autolock';
import { ClipboardGuard, type ClipboardAdapter } from '../../clipboard';

describe('throttleDelayMs', () => {
  it('increases exponentially and caps at 8 seconds', () => {
    expect(throttleDelayMs(0)).toBe(0);
    expect(throttleDelayMs(-3)).toBe(0);
    expect(throttleDelayMs(Number.NaN)).toBe(0);
    expect(throttleDelayMs(1)).toBe(250);
    expect(throttleDelayMs(2)).toBe(500);
    expect(throttleDelayMs(3)).toBe(1000);
    expect(throttleDelayMs(6)).toBe(8000);
    expect(throttleDelayMs(50)).toBe(8000);
  });
});

describe('IdleLock', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('fires after the scheduled idle period', () => {
    const onIdle = vi.fn();
    const lock = new IdleLock(onIdle);
    lock.schedule(1);
    expect(lock.pending).toBe(true);
    vi.advanceTimersByTime(59_999);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onIdle).toHaveBeenCalledTimes(1);
    expect(lock.pending).toBe(false);
  });

  it('reschedules on activity and cancels cleanly', () => {
    const onIdle = vi.fn();
    const lock = new IdleLock(onIdle);
    lock.schedule(5);
    vi.advanceTimersByTime(4 * 60_000);
    lock.schedule(5);
    vi.advanceTimersByTime(4 * 60_000);
    expect(onIdle).not.toHaveBeenCalled();
    lock.cancel();
    expect(lock.pending).toBe(false);
    vi.advanceTimersByTime(60 * 60_000);
    expect(onIdle).not.toHaveBeenCalled();
  });

  it('treats zero/negative as disabled and ignores non-finite values', () => {
    const onIdle = vi.fn();
    const lock = new IdleLock(onIdle);
    lock.schedule(0);
    expect(lock.pending).toBe(false);
    lock.schedule(-1);
    expect(lock.pending).toBe(false);
    lock.schedule(Number.NaN);
    expect(lock.pending).toBe(false);
    vi.advanceTimersByTime(60 * 60_000);
    expect(onIdle).not.toHaveBeenCalled();
  });
});

function makeClipboard() {
  const state = { text: null as string | null, sensitive: [] as Array<boolean | undefined> };
  const adapter: ClipboardAdapter = {
    write: vi.fn(async (text: string, sensitive: boolean) => {
      state.text = text;
      state.sensitive.push(sensitive);
    }),
    readText: vi.fn(async () => state.text ?? ''),
    clear: vi.fn(() => {
      state.text = null;
    }),
  };
  return { state, adapter };
}

describe('ClipboardGuard', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('marks sensitive copies and clears them after the timeout', async () => {
    const { state, adapter } = makeClipboard();
    const guard = new ClipboardGuard(adapter);
    await guard.copy('hunter2', true, 30);
    expect(state.text).toBe('hunter2');
    expect(state.sensitive).toEqual([true]);
    expect(guard.hasPendingSensitive).toBe(true);

    await vi.advanceTimersByTimeAsync(29_999);
    expect(adapter.clear).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(adapter.clear).toHaveBeenCalledTimes(1);
    expect(state.text).toBeNull();
    expect(guard.hasPendingSensitive).toBe(false);
  });

  it('does not clear once the clipboard has been replaced by something else', async () => {
    const { state, adapter } = makeClipboard();
    const guard = new ClipboardGuard(adapter);
    await guard.copy('hunter2', true, 30);
    state.text = 'unrelated text the user copied elsewhere';
    await vi.advanceTimersByTimeAsync(31_000);
    expect(adapter.clear).not.toHaveBeenCalled();
    expect(state.text).toBe('unrelated text the user copied elsewhere');
    expect(guard.hasPendingSensitive).toBe(false);
  });

  it('does not mark non-sensitive copies and does not clear them on lock', async () => {
    const { state, adapter } = makeClipboard();
    const guard = new ClipboardGuard(adapter);
    await guard.copy('johan@example.com', false, 5);
    expect(state.sensitive).toEqual([false]);
    expect(guard.hasPendingSensitive).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    guard.clearSensitive();
    expect(adapter.clear).not.toHaveBeenCalled();
    expect(state.text).toBe('johan@example.com');
  });

  it('clears immediately on lock while a sensitive copy is pending', async () => {
    const { state, adapter } = makeClipboard();
    const guard = new ClipboardGuard(adapter);
    await guard.copy('hunter2', true, 120);
    guard.clearSensitive();
    expect(adapter.clear).toHaveBeenCalledTimes(1);
    expect(state.text).toBeNull();
    expect(guard.hasPendingSensitive).toBe(false);
    // The cancelled timer must not fire later and clear an unrelated clipboard.
    state.text = 'later user copy';
    await vi.advanceTimersByTimeAsync(180_000);
    expect(adapter.clear).toHaveBeenCalledTimes(1);
    expect(state.text).toBe('later user copy');
  });

  it('cancels the pending timer when a newer copy supersedes it', async () => {
    const { state, adapter } = makeClipboard();
    const guard = new ClipboardGuard(adapter);
    await guard.copy('first-secret', true, 30);
    await guard.copy('public username', false, 30);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(adapter.clear).not.toHaveBeenCalled();
    expect(state.text).toBe('public username');

    await guard.copy('second-secret', true, 30);
    await vi.advanceTimersByTimeAsync(20_000);
    await guard.copy('third-secret', true, 30);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(adapter.clear).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(adapter.clear).toHaveBeenCalledTimes(1);
    expect(state.text).toBeNull();
  });

  it('leaves sensitive text on the clipboard when the timeout is disabled, but still clears on lock', async () => {
    const { state, adapter } = makeClipboard();
    const guard = new ClipboardGuard(adapter);
    await guard.copy('hunter2', true, 0);
    expect(guard.hasPendingSensitive).toBe(true);
    await vi.advanceTimersByTimeAsync(24 * 60 * 60_000);
    expect(adapter.clear).not.toHaveBeenCalled();
    expect(state.text).toBe('hunter2');
    guard.clearSensitive();
    expect(state.text).toBeNull();
  });

  it('serializes concurrent copies in call order', async () => {
    const writes: string[] = [];
    let releaseFirst: (() => void) | null = null;
    const adapter: ClipboardAdapter = {
      write: vi.fn(async (text: string) => {
        if (text === 'first') await new Promise<void>((resolve) => (releaseFirst = resolve));
        writes.push(text);
      }),
      readText: vi.fn(async () => writes[writes.length - 1] ?? ''),
      clear: vi.fn(),
    };
    const guard = new ClipboardGuard(adapter);
    const first = guard.copy('first', false, 0);
    const second = guard.copy('second', false, 0);
    await vi.advanceTimersByTimeAsync(0);
    await Promise.resolve();
    expect(writes).toEqual([]);
    releaseFirst!();
    await Promise.all([first, second]);
    expect(writes).toEqual(['first', 'second']);
  });
});
