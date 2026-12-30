import { useEffect, useRef, useState } from 'react';
import { prefersReducedMotionNow, useReducedMotion } from './useReducedMotion';

export interface SpringOptions {
  stiffness?: number;
  damping?: number;
  mass?: number;
  precision?: number;
  enabled?: boolean;
}

function stepSpringComponent(
  x: number,
  v: number,
  t: number,
  stiffness: number,
  damping: number,
  mass: number,
  precision: number,
  dt: number,
): { pos: number; vel: number; settled: boolean } {
  const force = -stiffness * (x - t);
  const damper = -damping * v;
  const acc = (force + damper) / mass;
  const nv = v + acc * dt;
  const nx = x + nv * dt;
  if (Math.abs(nx - t) < precision && Math.abs(nv) < precision) {
    return { pos: t, vel: 0, settled: true };
  }
  return { pos: nx, vel: nv, settled: false };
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

  const [values, setValues] = useState<number[]>(() => targets.slice());
  const posRef = useRef<number[]>(targets.slice());
  const velRef = useRef<number[]>(targets.map(() => 0));
  const targetRef = useRef<number[]>(targets.slice());
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);

  const key = targets.map((v) => v.toFixed(4)).join(',');

  useEffect(() => {
    targetRef.current = targets.slice();

    if (posRef.current.length !== targets.length || reduced || prefersReducedMotionNow()) {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      posRef.current = targets.slice();
      velRef.current = targets.map(() => 0);
      setValues(targets.slice());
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

      const tgts = targetRef.current;
      const curPos = posRef.current;
      const curVel = velRef.current;
      const nextPos = new Array<number>(tgts.length);
      const nextVel = new Array<number>(tgts.length);
      let settled = true;

      for (let i = 0; i < tgts.length; i += 1) {
        const step = stepSpringComponent(
          curPos[i] ?? tgts[i],
          curVel[i] ?? 0,
          tgts[i],
          stiffness,
          damping,
          mass,
          precision,
          dt,
        );
        nextPos[i] = step.pos;
        nextVel[i] = step.vel;
        if (!step.settled) settled = false;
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
  const arr = useSpringArray(target === null ? [] : [target], {
    stiffness,
    damping,
    mass,
    precision,
    enabled: enabled && target !== null,
  });
  return target === null ? null : (arr[0] ?? target);
}
