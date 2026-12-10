import { useEffect, useRef, useState } from 'react';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Counts up from 0 to `target` ONCE when data first becomes ready (~600ms via rAF).
 * Subsequent live data refreshes update directly without replaying the count-up.
 * Respects prefers-reduced-motion.
 */
export function useCountUp(target: number, ready: boolean, durationMs = 600): number {
  const [display, setDisplay] = useState<number>(() => (ready ? target : 0));
  const hasAnimatedRef = useRef(false);

  useEffect(() => {
    if (!ready) return;

    if (hasAnimatedRef.current || prefersReducedMotion() || target === 0) {
      hasAnimatedRef.current = true;
      setDisplay(target);
      return;
    }

    hasAnimatedRef.current = true;
    let frameId = 0;
    const start = performance.now();

    const step = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / durationMs);
      // Cubic ease-out for smooth finish
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(target * eased));
      if (progress < 1) {
        frameId = window.requestAnimationFrame(step);
      } else {
        setDisplay(target);
      }
    };

    frameId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(frameId);
  }, [target, ready, durationMs]);

  return display;
}
