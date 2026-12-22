/** Increasing delay after consecutive wrong passwords: 250ms, 500ms, ... capped at 8s. */
export function throttleDelayMs(failedAttempts: number): number {
  if (!Number.isFinite(failedAttempts) || failedAttempts <= 0) return 0;
  const exponent = Math.min(Math.floor(failedAttempts) - 1, 10);
  return Math.min(250 * 2 ** exponent, 8000);
}
