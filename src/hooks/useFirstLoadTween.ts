import { useEffect, useRef, useState } from 'react';
import {
  computeTweenProgress,
  easeOutCubic,
  interpolateTweenValue,
  shouldRunFirstLoadTween,
} from '../utils/numberTween';

/**
 * Tracks which dashboard scopes have already played their initial page-load tween
 * during the current browser session, so switching tabs does not replay from zero.
 */
const completedFirstLoadScopes = new Set<string>();

function detectPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export interface FirstLoadTweenGroupResult {
  /** Normalized progress [0..1] for each staggered slot index */
  getValue: (target: number, slotIndex?: number) => number;
  /** Integer rounded tweened value for counts and percentages */
  getRounded: (target: number, slotIndex?: number) => number;
  isAnimating: boolean;
}

/**
 * Runs a single smooth requestAnimationFrame tween loop (0 -> 1) on the first load
 * of a scope, with subtle per-card stagger so all financial KPI cards count up in
 * synchronized harmony without spawning dozens of independent animation loops.
 */
export function useFirstLoadKpiTween(options?: {
  scopeKey?: string;
  durationMs?: number;
  staggerMs?: number;
  maxSlots?: number;
  enabled?: boolean;
}): FirstLoadTweenGroupResult {
  const scopeKey = options?.scopeKey ?? 'dashboard-financial-kpis';
  const durationMs = options?.durationMs ?? 920;
  const staggerMs = options?.staggerMs ?? 75;
  const maxSlots = options?.maxSlots ?? 4;
  const enabled = options?.enabled ?? true;

  const shouldAnimateInitialRef = useRef<boolean | null>(null);
  if (shouldAnimateInitialRef.current === null) {
    shouldAnimateInitialRef.current = shouldRunFirstLoadTween(
      completedFirstLoadScopes.has(scopeKey),
      detectPrefersReducedMotion(),
      enabled,
    );
  }

  const [elapsedMs, setElapsedMs] = useState<number>(() =>
    shouldAnimateInitialRef.current ? 0 : durationMs + staggerMs * maxSlots + 100,
  );
  const [isAnimating, setIsAnimating] = useState<boolean>(() =>
    Boolean(shouldAnimateInitialRef.current),
  );

  useEffect(() => {
    if (!shouldAnimateInitialRef.current) {
      completedFirstLoadScopes.add(scopeKey);
      setIsAnimating(false);
      return;
    }

    const totalRunMs = durationMs + staggerMs * Math.max(0, maxSlots - 1);
    let rafId = 0;
    let startTs: number | null = null;
    let cancelled = false;

    const tick = (now: number) => {
      if (cancelled) return;
      if (startTs === null) startTs = now;
      const elapsed = Math.max(0, now - startTs);
      setElapsedMs(elapsed);

      if (elapsed < totalRunMs) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        completedFirstLoadScopes.add(scopeKey);
        setElapsedMs(totalRunMs + 1);
        setIsAnimating(false);
      }
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      // Mark completed if user leaves mid-animation so returning shows crisp final values
      completedFirstLoadScopes.add(scopeKey);
    };
  }, [scopeKey, durationMs, staggerMs, maxSlots]);

  const getValue = (target: number, slotIndex = 0): number => {
    if (!isAnimating) return target;
    const delay = Math.max(0, slotIndex) * staggerMs;
    const progress = computeTweenProgress(elapsedMs, durationMs, delay);
    return interpolateTweenValue(0, target, progress, easeOutCubic);
  };

  const getRounded = (target: number, slotIndex = 0): number => {
    if (!isAnimating) return Math.round(target);
    return Math.round(getValue(target, slotIndex));
  };

  return {
    getValue,
    getRounded,
    isAnimating,
  };
}
