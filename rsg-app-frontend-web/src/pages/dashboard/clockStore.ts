import { useSyncExternalStore } from 'react';

/**
 * Shared singleton clock store so the entire Dashboard uses ONE timer
 * instead of per-component intervals. Automatically pauses when the browser
 * tab is hidden (Page Visibility API) and cleans up when 0 listeners remain.
 */
type Listener = () => void;

const secondListeners = new Set<Listener>();
const minuteListeners = new Set<Listener>();
const visibilityListeners = new Set<Listener>();

let nowMs = Date.now();
let lastMinuteBucket = Math.floor(nowMs / 60000);
let intervalId: number | null = null;
let visibilityBound = false;

function isTabVisible(): boolean {
  if (typeof document === 'undefined') return true;
  return !document.hidden;
}

function emitTick() {
  nowMs = Date.now();
  secondListeners.forEach((fn) => fn());

  const minuteBucket = Math.floor(nowMs / 60000);
  if (minuteBucket !== lastMinuteBucket) {
    lastMinuteBucket = minuteBucket;
    minuteListeners.forEach((fn) => fn());
  }
}

function handleVisibilityChange() {
  visibilityListeners.forEach((fn) => fn());
  if (isTabVisible()) {
    emitTick();
    ensureTimer();
  } else {
    stopTimer();
  }
}

function bindVisibility() {
  if (visibilityBound || typeof document === 'undefined') return;
  document.addEventListener('visibilitychange', handleVisibilityChange);
  visibilityBound = true;
}

function stopTimer() {
  if (intervalId !== null) {
    window.clearInterval(intervalId);
    intervalId = null;
  }
}

function ensureTimer() {
  if (typeof window === 'undefined') return;
  bindVisibility();
  const hasClockSubscribers = secondListeners.size > 0 || minuteListeners.size > 0;
  if (!hasClockSubscribers || !isTabVisible()) {
    stopTimer();
    return;
  }
  if (intervalId === null) {
    intervalId = window.setInterval(emitTick, 1000);
  }
}

function subscribeSeconds(listener: Listener): () => void {
  secondListeners.add(listener);
  ensureTimer();
  return () => {
    secondListeners.delete(listener);
    ensureTimer();
  };
}

function subscribeMinutes(listener: Listener): () => void {
  minuteListeners.add(listener);
  ensureTimer();
  return () => {
    minuteListeners.delete(listener);
    ensureTimer();
  };
}

function subscribeVisibility(listener: Listener): () => void {
  bindVisibility();
  visibilityListeners.add(listener);
  return () => {
    visibilityListeners.delete(listener);
  };
}

/** Subscribes to 1-second updates from the shared Dashboard clock. */
export function useSecondTick(): number {
  return useSyncExternalStore(
    subscribeSeconds,
    () => nowMs,
    () => nowMs
  );
}

/** Subscribes to 1-minute updates (for live "on duty for Xh Ym" timers). */
export function useMinuteTick(): number {
  return useSyncExternalStore(
    subscribeMinutes,
    () => lastMinuteBucket,
    () => lastMinuteBucket
  );
}

/** Reactively tracks whether the browser tab is currently visible. */
export function usePageVisible(): boolean {
  return useSyncExternalStore(
    subscribeVisibility,
    isTabVisible,
    () => true
  );
}
