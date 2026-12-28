/** The longest delay `setTimeout` keeps; a longer one fires at once. */
const MAX_TIMER_MS = 2_147_483_647;

/**
 * Calls `expired` after `timeoutMs`, a timeout the app chose. `0` and
 * `Infinity` are no limit: no timer runs and `undefined` is returned, which
 * `clearTimeout` takes.
 */
export function startTimeout(
  expired: () => void,
  timeoutMs: number,
): ReturnType<typeof setTimeout> | undefined {
  if (timeoutMs === 0 || timeoutMs === Infinity) return undefined;
  return setTimeout(expired, Math.min(timeoutMs, MAX_TIMER_MS));
}
