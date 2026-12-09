import React, { useState, useEffect, useRef, useCallback } from 'react';
import ReactDOM from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import { ShieldAlert, Volume2, VolumeX, ArrowRight, CheckCircle2, MapPin } from 'lucide-react';
import { sosApi } from '../api';
import type { SosAlert, SosActiveSummary } from '../types';

export const SOSNavIconAndBanner: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();

  const [summary, setSummary] = useState<SosActiveSummary>({
    activeCount: 0,
    unacknowledgedCount: 0,
    activeAlerts: [],
  });

  const [isMuted, setIsMuted] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const isSirenPlayingRef = useRef<boolean>(false);
  const sirenIntervalRef = useRef<any>(null);

  const isFetchingRef = useRef<boolean>(false);
  const backoffUntilRef = useRef<number>(0);

  // Fetch active alerts
  const fetchActive = useCallback(async () => {
    if (isFetchingRef.current || Date.now() < backoffUntilRef.current) return;
    isFetchingRef.current = true;
    try {
      const res = await sosApi.getActiveSummary();
      setSummary(res);
    } catch (err: any) {
      const status = err?.status ?? err?.response?.status;
      if (status === 429) {
        backoffUntilRef.current = Date.now() + 30_000;
      }
      // Suppress network or auth errors during polling
    } finally {
      isFetchingRef.current = false;
    }
  }, []);

  useEffect(() => {
    fetchActive();
    const interval = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        fetchActive();
      }
    }, 5000);

    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        fetchActive();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }

    return () => {
      clearInterval(interval);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  }, [fetchActive]);

  // Siren Audio via Web Audio API
  const stopSiren = useCallback(() => {
    if (sirenIntervalRef.current) {
      clearInterval(sirenIntervalRef.current);
      sirenIntervalRef.current = null;
    }
    isSirenPlayingRef.current = false;
  }, []);

  const playSirenBurst = useCallback(() => {
    if (isMuted) return;

    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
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
        return;
      }

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      // Alarm frequency modulation (sweep between 880Hz and 660Hz)
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(620, now + 0.18);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.36);

      gain.gain.setValueAtTime(0.01, now);
      gain.gain.linearRampToValueAtTime(0.18, now + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.38);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.4);
    } catch {
      // AudioContext unavailable
    }
  }, [isMuted]);

  useEffect(() => {
    const shouldPlay = summary.unacknowledgedCount > 0 && !isMuted;

    if (shouldPlay) {
      if (!isSirenPlayingRef.current) {
        isSirenPlayingRef.current = true;
        playSirenBurst();
        sirenIntervalRef.current = setInterval(playSirenBurst, 750);
      }
    } else {
      stopSiren();
    }

    return () => {
      stopSiren();
    };
  }, [summary.unacknowledgedCount, isMuted, playSirenBurst, stopSiren]);

  // Unlock audio context on user gesture if blocked
  const unlockAudio = () => {
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().then(() => {
        setAudioBlocked(false);
      });
    }
  };

  const handleAcknowledgeLatest = async (alertId: string) => {
    try {
      await sosApi.acknowledgeSos(alertId);
      await fetchActive();
    } catch (err: any) {
      // eslint-disable-next-line no-console
      console.error('Failed to acknowledge alert:', err);
    }
  };

  const isDashboard = location.pathname === '/dashboard' || location.pathname === '/';
  const latestAlert = summary.activeAlerts[0] as SosAlert | undefined;
  const hasUnacknowledged = summary.unacknowledgedCount > 0;
  const hasAnyActive = summary.activeCount > 0;

  return (
    <>
      <style>{`
        @keyframes rsgEmergencyFlash {
          0% { background-color: #eb0505; }
          50% { background-color: #c80404; }
          100% { background-color: #eb0505; }
        }
        @keyframes rsgSirenPulse {
          0% { transform: scale(1); opacity: 1; }
          50% { transform: scale(1.15); opacity: 0.85; }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes rsgGlowBorder {
          0% { box-shadow: 0 4px 14px rgba(235, 5, 5, 0.7); }
          50% { box-shadow: 0 4px 28px rgba(235, 5, 5, 0.95); }
          100% { box-shadow: 0 4px 14px rgba(235, 5, 5, 0.7); }
        }
      `}</style>

      {/* ─── 1. SIDEBAR ICON & BADGE ────────────────────────────────────────── */}
      <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
        <ShieldAlert
          size={20}
          style={{
            color: hasAnyActive ? 'var(--color-primary)' : 'currentColor',
            transition: 'color 0.2s ease',
          }}
        />
        {hasAnyActive && (
          <span
            style={{
              position: 'absolute',
              top: '-7px',
              right: '-9px',
              backgroundColor: 'var(--color-primary)',
              color: '#ffffff',
              fontSize: '10px',
              fontWeight: 800,
              padding: '1px 5px',
              borderRadius: '10px',
              border: '2px solid var(--color-surface)',
              animation: hasUnacknowledged ? 'rsgSirenPulse 1.2s infinite' : 'none',
              boxShadow: '0 0 6px rgba(235, 5, 5, 0.8)',
            }}
          >
            {summary.activeCount}
          </span>
        )}
      </div>

      {/* ─── 2. GLOBAL TOP RED BANNER (Active on every open page until acknowledged) ── */}
      {hasUnacknowledged &&
        typeof document !== 'undefined' &&
        ReactDOM.createPortal(
          <div
            onClick={unlockAudio}
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              zIndex: 99999,
              backgroundColor: '#eb0505',
              color: '#ffffff',
              padding: '12px 24px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '16px',
              flexWrap: 'wrap',
              boxShadow: '0 6px 20px rgba(0, 0, 0, 0.65)',
              animation: 'rsgEmergencyFlash 2s infinite, rsgGlowBorder 1.5s infinite',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: '280px' }}>
              <div
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '50%',
                  backgroundColor: '#ffffff',
                  color: '#eb0505',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  animation: 'rsgSirenPulse 0.9s infinite',
                }}
              >
                <ShieldAlert size={22} />
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span
                    style={{
                      fontSize: '14px',
                      fontWeight: 900,
                      letterSpacing: '0.04em',
                      textTransform: 'uppercase',
                    }}
                  >
                    🚨 CRITICAL SOS ALERT: {latestAlert?.user_name || 'Guard'} at{' '}
                    {latestAlert?.branch_name || 'Site'}
                  </span>
                  {summary.unacknowledgedCount > 1 && (
                    <span
                      style={{
                        backgroundColor: '#ffffff',
                        color: '#eb0505',
                        fontSize: '11px',
                        fontWeight: 800,
                        padding: '1px 7px',
                        borderRadius: '10px',
                      }}
                    >
                      +{summary.unacknowledgedCount - 1} MORE
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '12px', opacity: 0.92, marginTop: '2px' }}>
                  Emergency panic signal active • Immediate managerial intervention required.
                  {latestAlert?.lat && (
                    <span style={{ marginLeft: '8px', opacity: 0.85 }}>
                      (GPS: {Number(latestAlert.lat).toFixed(4)}, {Number(latestAlert.lng).toFixed(4)})
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Banner Controls & Actions */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              {/* Audio mute / unmute button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  unlockAudio();
                  setIsMuted(!isMuted);
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 12px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: isMuted ? 'rgba(0,0,0,0.4)' : '#ffffff',
                  color: isMuted ? '#ffffff' : '#eb0505',
                  border: '1px solid rgba(255,255,255,0.4)',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
                title={isMuted ? 'Unmute Siren Alarm' : 'Mute Siren Alarm'}
              >
                {isMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                <span>{isMuted ? 'Alarm Muted' : audioBlocked ? 'Click to Sound' : 'Mute Alarm'}</span>
              </button>

              {/* Quick Acknowledge button */}
              {latestAlert && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleAcknowledgeLatest(latestAlert.id);
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '7px 14px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'rgba(0,0,0,0.45)',
                    color: '#ffffff',
                    border: '1px solid #ffffff',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <CheckCircle2 size={15} />
                  <span>Acknowledge</span>
                </button>
              )}

              {/* View Details / Console button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  navigate('/sos');
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 16px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: '#ffffff',
                  color: '#eb0505',
                  border: 'none',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
                }}
              >
                <span>Open SOS Console</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
