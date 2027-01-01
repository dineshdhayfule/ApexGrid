import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTabVisibility } from './TabVisibilityContext';
import { useReducedMotion } from './useReducedMotion';

export interface UseInViewOptions {
  threshold?: number | number[];
  rootMargin?: string;
  triggerOnce?: boolean;
}

/**
 * Observes whether an element is visible in the viewport, gated on the active
 * tab and page visibility. Resolves immediately to `true` under
 * `prefers-reduced-motion: reduce` or when `IntersectionObserver` is unavailable.
 */
export function useInView<T extends Element = Element>(
  options: UseInViewOptions = {},
): { ref: (node: T | null) => void; inView: boolean } {
  const { threshold = 0.15, rootMargin = '0px 0px -24px 0px', triggerOnce = true } = options;
  const thresholdKey = Array.isArray(threshold) ? threshold.join(',') : String(threshold);
  const stableThreshold = useMemo<number | number[]>(() => {
    if (!thresholdKey.includes(',')) {
      return Number(thresholdKey);
    }
    return thresholdKey.split(',').map((part) => Number(part));
  }, [thresholdKey]);
  const { isTabActive, isPageVisible } = useTabVisibility();
  const reduced = useReducedMotion();
  const [node, setNode] = useState<T | null>(null);
  const [observedInView, setObservedInView] = useState<boolean>(
    () => reduced || typeof IntersectionObserver === 'undefined',
  );

  const ref = useCallback((el: T | null) => {
    setNode(el);
  }, []);

  useEffect(() => {
    if (reduced || typeof IntersectionObserver === 'undefined') {
      setObservedInView(true);
      return;
    }
    if (!node || !isTabActive || !isPageVisible) {
      return;
    }
    if (triggerOnce && observedInView) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting || entry.intersectionRatio > 0) {
            setObservedInView(true);
            if (triggerOnce) {
              observer.disconnect();
            }
          } else if (!triggerOnce) {
            setObservedInView(false);
          }
        }
      },
      { threshold: stableThreshold, rootMargin },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [node, isTabActive, isPageVisible, reduced, stableThreshold, rootMargin, triggerOnce, observedInView]);

  return {
    ref,
    inView: reduced || observedInView,
  };
}
