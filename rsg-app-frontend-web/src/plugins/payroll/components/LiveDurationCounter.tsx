import React, { useEffect, useState } from 'react';
import { formatDurationHms } from '../utils';

interface LiveDurationCounterProps {
  clockInAt: string;
  serverTime?: string;
  initialSeconds?: number;
  className?: string;
}

function calcElapsedSeconds(
  clockInAt: string,
  serverTime?: string,
  fallbackSeconds?: number
): number {
  const inMs = new Date(clockInAt).getTime();
  if (Number.isNaN(inMs)) return Math.max(0, fallbackSeconds ?? 0);
  const nowMs = Date.now();
  let driftMs = 0;
  if (serverTime) {
    const srvMs = new Date(serverTime).getTime();
    if (!Number.isNaN(srvMs)) {
      const rawDrift = srvMs - nowMs;
      if (Math.abs(rawDrift) > 60_000) driftMs = rawDrift;
    }
  }
  return Math.max(0, Math.floor((nowMs + driftMs - inMs) / 1000));
}

/**
 * Isolated memoized 1-second counter so ticking time-on-duty never causes
 * parent tables, cards, or pages to re-render each second.
 * Automatically pauses while the browser tab is hidden.
 */
export const LiveDurationCounter: React.FC<LiveDurationCounterProps> = React.memo(
  ({ clockInAt, serverTime, initialSeconds, className }) => {
    const [seconds, setSeconds] = useState<number>(() =>
      initialSeconds !== undefined
        ? Math.max(0, initialSeconds)
        : calcElapsedSeconds(clockInAt, serverTime, initialSeconds)
    );

    useEffect(() => {
      let timerId: number | null = null;
      const tick = () => {
        setSeconds(calcElapsedSeconds(clockInAt, serverTime, initialSeconds));
      };
      const start = () => {
        if (timerId !== null) return;
        timerId = window.setInterval(tick, 1000);
      };
      const stop = () => {
        if (timerId !== null) {
          window.clearInterval(timerId);
          timerId = null;
        }
      };
      const handleVisibility = () => {
        if (document.hidden) {
          stop();
        } else {
          tick();
          start();
        }
      };

      if (typeof document === 'undefined' || !document.hidden) {
        start();
      }
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', handleVisibility);
      }

      return () => {
        stop();
        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', handleVisibility);
        }
      };
    }, [clockInAt, serverTime, initialSeconds]);

    return <span className={`pr-mono ${className || ''}`.trim()}>{formatDurationHms(seconds)}</span>;
  }
);

LiveDurationCounter.displayName = 'LiveDurationCounter';
