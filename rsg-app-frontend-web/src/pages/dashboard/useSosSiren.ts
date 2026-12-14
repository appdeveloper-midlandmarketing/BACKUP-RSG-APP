import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Self-contained Web Audio API siren for critical Dashboard alerts.
 * Matches the existing SOS alert cadence (880Hz -> 620Hz -> 880Hz sawtooth sweep)
 * and cleans up cleanly on unmount or mute.
 */
export function useSosSiren(hasCriticalUnacknowledged: boolean) {
  const [isMuted, setIsMuted] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const intervalRef = useRef<number | null>(null);

  const stopSiren = useCallback(() => {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const playBurst = useCallback(() => {
    if (isMuted || typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {
          setAudioBlocked(true);
        });
      }
      if (ctx.state === 'running') {
        setAudioBlocked(false);
      } else {
        setAudioBlocked(true);
        return;
      }

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(620, now + 0.18);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.36);

      gain.gain.setValueAtTime(0.01, now);
      gain.gain.linearRampToValueAtTime(0.14, now + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.38);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.4);
    } catch {
      // Ignore Web Audio restrictions
    }
  }, [isMuted]);

  const unlockAudio = useCallback(() => {
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current
        .resume()
        .then(() => setAudioBlocked(false))
        .catch(() => setAudioBlocked(true));
    }
  }, []);

  useEffect(() => {
    if (hasCriticalUnacknowledged && !isMuted) {
      playBurst();
      if (intervalRef.current === null) {
        intervalRef.current = window.setInterval(playBurst, 900);
      }
    } else {
      stopSiren();
    }
    return () => {
      stopSiren();
    };
  }, [hasCriticalUnacknowledged, isMuted, playBurst, stopSiren]);

  useEffect(() => {
    return () => {
      stopSiren();
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [stopSiren]);

  return {
    isMuted,
    audioBlocked,
    toggleMute: () => setIsMuted((m) => !m),
    unlockAudio,
  };
}
