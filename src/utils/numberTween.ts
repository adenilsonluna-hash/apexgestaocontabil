export type EasingFunction = (t: number) => number;

/**
 * Clamps a numeric progress value into [0, 1].
 */
export function clampUnit(t: number): number {
  if (!Number.isFinite(t)) return 0;
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t;
}

/**
 * Smooth cubic ease-out curve: fast initial momentum, refined deceleration into final value.
 */
export function easeOutCubic(t: number): number {
  const u = clampUnit(t);
  return 1 - Math.pow(1 - u, 3);
}

/**
 * Computes normalized [0, 1] progress for a tween given elapsed time, duration, and optional delay.
 */
export function computeTweenProgress(
  elapsedMs: number,
  durationMs: number,
  delayMs = 0,
): number {
  const safeDelay = Math.max(0, Number.isFinite(delayMs) ? delayMs : 0);
  const effectiveElapsed = elapsedMs - safeDelay;
  if (effectiveElapsed <= 0) return 0;
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 1;
  return clampUnit(effectiveElapsed / durationMs);
}

/**
 * Interpolates smoothly between `from` and `to` using an easing function.
 * Guarantees exact `from` at progress <= 0 and exact `to` at progress >= 1.
 */
export function interpolateTweenValue(
  from: number,
  to: number,
  progress: number,
  easing: EasingFunction = easeOutCubic,
): number {
  const safeFrom = Number.isFinite(from) ? from : 0;
  const safeTo = Number.isFinite(to) ? to : 0;
  const p = clampUnit(progress);
  if (p <= 0) return safeFrom;
  if (p >= 1 || safeFrom === safeTo) return safeTo;
  const eased = clampUnit(easing(p));
  return safeFrom + (safeTo - safeFrom) * eased;
}

/**
 * Determines whether the first-load count-up animation should play.
 */
export function shouldRunFirstLoadTween(
  hasPlayedInSession: boolean,
  prefersReducedMotion: boolean,
  enabled = true,
): boolean {
  if (!enabled) return false;
  if (hasPlayedInSession) return false;
  if (prefersReducedMotion) return false;
  return true;
}
