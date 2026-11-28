import { useEffect, useRef, useState } from 'react';

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Animate a number towards `target` (ease-out, ~450 ms). Jumps straight there with reduced motion. */
export function useTween(target: number | null, duration = 450): number | null {
  const [value, setValue] = useState(target);
  const from = useRef(target);

  useEffect(() => {
    if (target === null) {
      setValue(null);
      return;
    }
    const start = from.current ?? target;
    if (reducedMotion() || start === target) {
      from.current = target;
      setValue(target);
      return;
    }
    let frame = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = start + (target - start) * eased;
      from.current = next;
      setValue(next);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);

  return value;
}
