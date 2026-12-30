import { useEffect, useRef, useState } from 'react';
import { prefersReducedMotionNow, useReducedMotion } from './useReducedMotion';

export interface AnimatedNumberOptions {
  durationMs?: number;
  animateFromZero?: boolean;
  enabled?: boolean;
}

/**
 * Tweens a numeric readout smoothly via requestAnimationFrame (gentle ease-out).
 * Short-circuits immediately when prefers-reduced-motion: reduce is active or
 * when target is null/non-finite.
 */
export function useAnimatedNumber(
  target: number | null | undefined,
  optionsOrDuration: number | AnimatedNumberOptions = 900,
): number | null {
  const durationMs =
    typeof optionsOrDuration === 'number'
      ? optionsOrDuration
      : (optionsOrDuration.durationMs ?? 900);
  const animateFromZero =
    typeof optionsOrDuration === 'number'
      ? false
      : Boolean(optionsOrDuration.animateFromZero);
  const enabled =
    typeof optionsOrDuration === 'number'
      ? true
      : (optionsOrDuration.enabled ?? true);

  const validTarget =
    typeof target === 'number' && Number.isFinite(target) ? target : null;
  const reduced = useReducedMotion();
  const initialDisplay =
    validTarget !== null && animateFromZero && !reduced && durationMs > 0
      ? 0
      : validTarget;

  const [display, setDisplay] = useState<number | null>(initialDisplay);
  const currentRef = useRef<number | null>(initialDisplay);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (validTarget === null) {
      currentRef.current = null;
      setDisplay(null);
      return;
    }

    if (reduced || prefersReducedMotionNow() || durationMs <= 0) {
      currentRef.current = validTarget;
      setDisplay(validTarget);
      return;
    }

    if (!enabled) {
      return;
    }

    if (currentRef.current === null) {
      if (!animateFromZero) {
        currentRef.current = validTarget;
        setDisplay(validTarget);
        return;
      }
      currentRef.current = 0;
      setDisplay(0);
    }

    const from = currentRef.current;
    if (Math.abs(validTarget - from) < 1e-6) {
      currentRef.current = validTarget;
      setDisplay(validTarget);
      return;
    }

    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 2.2);
      const next = from + (validTarget - from) * eased;
      currentRef.current = next;
      setDisplay(next);
      if (t < 1) {
        rafRef.current = window.requestAnimationFrame(tick);
      } else {
        currentRef.current = validTarget;
        setDisplay(validTarget);
        rafRef.current = null;
      }
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [validTarget, durationMs, animateFromZero, enabled, reduced]);

  return display;
}
