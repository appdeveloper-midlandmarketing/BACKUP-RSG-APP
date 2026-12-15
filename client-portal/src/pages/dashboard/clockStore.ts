import { useSyncExternalStore } from 'react';

type Listener = () => void;

const secondListeners = new Set<Listener>();
const visibilityListeners = new Set<Listener>();

let nowMs = Date.now();
let intervalId: number | null = null;
let visibilityBound = false;

function isTabVisible(): boolean {
  if (typeof document === 'undefined') return true;
  return !document.hidden;
}

function emitTick() {
  nowMs = Date.now();
  secondListeners.forEach((fn) => fn());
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
  if (secondListeners.size === 0 || !isTabVisible()) {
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

function subscribeVisibility(listener: Listener): () => void {
  bindVisibility();
  visibilityListeners.add(listener);
  return () => {
    visibilityListeners.delete(listener);
  };
}

/** Shared 1-second clock store so ticking components stay isolated and pause when tab is hidden. */
export function useSecondTick(): number {
  return useSyncExternalStore(
    subscribeSeconds,
    () => nowMs,
    () => nowMs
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
