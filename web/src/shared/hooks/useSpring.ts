import { useEffect, useRef, useState } from 'react';
import { prefersReducedMotionNow, useReducedMotion } from './useReducedMotion';

export interface SpringOptions {
  stiffness?: number;
  damping?: number;
  mass?: number;
  precision?: number;
  enabled?: boolean;
}

/**
 * Interruptible, velocity-preserving damped harmonic oscillator spring hook.
 * Short-circuits immediately under prefers-reduced-motion: reduce.
 */
export function useSpring(
  target: number | null,
  options: SpringOptions = {},
): number | null {
  const {
    stiffness = 320,
    damping = 28,
    mass = 1,
    precision = 0.25,
    enabled = true,
  } = options;
  const reduced = useReducedMotion();

  const [value, setValue] = useState<number | null>(target);
  const posRef = useRef<number | null>(target);
  const velRef = useRef<number>(0);
  const targetRef = useRef<number | null>(target);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);

  useEffect(() => {
    targetRef.current = target;

    if (target === null) {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      posRef.current = null;
      velRef.current = 0;
      setValue(null);
      return;
    }

    if (reduced || prefersReducedMotionNow() || posRef.current === null) {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      posRef.current = target;
      velRef.current = 0;
      setValue(target);
      return;
    }

    if (!enabled) {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    if (rafRef.current !== null) {
      // Loop is already running — preserve velocity and seamlessly redirect.
      return;
    }

    lastTimeRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.064, Math.max(0.001, (now - lastTimeRef.current) / 1000));
      lastTimeRef.current = now;

      const t = targetRef.current;
      const x = posRef.current;
      if (t === null || x === null) {
        rafRef.current = null;
        return;
      }

      const force = -stiffness * (x - t);
      const damper = -damping * velRef.current;
      const acc = (force + damper) / mass;
      const nextVel = velRef.current + acc * dt;
      const nextPos = x + nextVel * dt;

      if (Math.abs(nextPos - t) < precision && Math.abs(nextVel) < precision) {
        posRef.current = t;
        velRef.current = 0;
        setValue(t);
        rafRef.current = null;
        return;
      }

      posRef.current = nextPos;
      velRef.current = nextVel;
      setValue(nextPos);
      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
  }, [target, stiffness, damping, mass, precision, enabled, reduced]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  return value;
}

/**
 * Vector spring hook for smoothly morphing numeric arrays (e.g. radar radii)
 * while preserving per-component velocity across rapid target updates.
 */
export function useSpringArray(
  targets: number[],
  options: SpringOptions = {},
): number[] {
  const {
    stiffness = 240,
    damping = 24,
    mass = 1,
    precision = 0.002,
    enabled = true,
  } = options;
  const reduced = useReducedMotion();

  const [values, setValues] = useState<number[]>(targets);
  const posRef = useRef<number[]>([...targets]);
  const velRef = useRef<number[]>(targets.map(() => 0));
  const targetRef = useRef<number[]>([...targets]);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const key = targets.map((v) => v.toFixed(4)).join('|');

  useEffect(() => {
    targetRef.current = [...targets];

    if (reduced || prefersReducedMotionNow() || posRef.current.length !== targets.length) {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      posRef.current = [...targets];
      velRef.current = targets.map(() => 0);
      setValues([...targets]);
      return;
    }

    if (!enabled) {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    if (rafRef.current !== null) {
      return;
    }

    lastTimeRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.064, Math.max(0.001, (now - lastTimeRef.current) / 1000));
      lastTimeRef.current = now;

      const tArr = targetRef.current;
      const pArr = posRef.current;
      const vArr = velRef.current;
      let settled = true;
      const nextPos = new Array<number>(tArr.length);
      const nextVel = new Array<number>(tArr.length);

      for (let i = 0; i < tArr.length; i++) {
        const force = -stiffness * (pArr[i] - tArr[i]);
        const damper = -damping * vArr[i];
        const acc = (force + damper) / mass;
        const nv = vArr[i] + acc * dt;
        const np = pArr[i] + nv * dt;
        if (Math.abs(np - tArr[i]) < precision && Math.abs(nv) < precision) {
          nextPos[i] = tArr[i];
          nextVel[i] = 0;
        } else {
          nextPos[i] = np;
          nextVel[i] = nv;
          settled = false;
        }
      }

      posRef.current = nextPos;
      velRef.current = nextVel;
      setValues(nextPos);

      if (settled) {
        rafRef.current = null;
        return;
      }
      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, stiffness, damping, mass, precision, enabled, reduced]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  return values;
}
