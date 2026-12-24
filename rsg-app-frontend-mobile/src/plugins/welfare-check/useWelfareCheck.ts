import {
  useState,
  useEffect,
  useCallback } from 'react';
import { Alert,
  AppState,
} from 'react-native';
import { AppAlert } from '../../components/common/AppAlertModal';
import { ActiveWelfareCheck, PendingWelfareResponse, ShiftWelfareSettings } from './types';
import { welfareMobileApi } from './api';
import { welfareStorage } from './storage';
import { isRateLimited } from '../../api/client';
import { locationService, LocationServiceError } from '../../services/location';
import { generateRequestId } from '../../utils/uuid';
import { Branch, Shift } from '../../types/shift';
import { formatTimeInZone, resolveBranchTimeZone } from '../../utils/timezone';

export interface WelfareCheckState {
  isClockedIn: boolean;
  activeShift: Shift | null;
  currentAttendance: any | null;
  activeCheck: ActiveWelfareCheck | null;
  remainingSeconds: number; // Seconds left in active 10-min window
  nextCheckSeconds: number; // Seconds until next scheduled welfare check
  nextCheckTimeStr: string;
  settings: ShiftWelfareSettings | null;
  pendingOffline: PendingWelfareResponse | null;
  lastAckMessage: string | null;
  isSubmitting: boolean;
  locationStatus: string | null;
  successMessage: string | null;
  errorMessage: string | null;
  bannerDismissed: boolean;
}

const DEFAULT_INTERVAL_MINUTES = 60;

const getActiveWelfareTimeZone = (): string =>
  resolveBranchTimeZone(state.activeCheck, state.activeShift, state.currentAttendance);

export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

// ─── Shared Singleton Store ────────────────────────────────────────────────
let state: WelfareCheckState = {
  isClockedIn: false,
  activeShift: null,
  currentAttendance: null,
  activeCheck: null,
  remainingSeconds: 600,
  nextCheckSeconds: DEFAULT_INTERVAL_MINUTES * 60,
  nextCheckTimeStr: '--:--',
  settings: null,
  pendingOffline: null,
  lastAckMessage: null,
  isSubmitting: false,
  locationStatus: null,
  successMessage: null,
  errorMessage: null,
  bannerDismissed: false,
};

const listeners = new Set<(s: WelfareCheckState) => void>();
let pollTimer: ReturnType<typeof setInterval> | null = null;
let tickTimer: ReturnType<typeof setInterval> | null = null;
let lastPolledShiftId: string | null = null;
let isPollingWelfare = false;
let lastSettingsFetchedAtMs = 0;
let lastSettingsAttemptedAtMs = 0;
let lastDuePollAtMs = 0;

const WELFARE_POLL_INTERVAL_MS = 20_000;
const SETTINGS_REFRESH_INTERVAL_MS = 120_000;
const SETTINGS_RETRY_COOLDOWN_MS = 30_000;

function notify() {
  for (const listener of listeners) {
    listener(state);
  }
}

function setState(patch: Partial<WelfareCheckState>) {
  state = { ...state, ...patch };
  notify();
}

function computeNextCheckTiming(): { nextCheckSeconds: number; nextCheckTimeStr: string } {
  const intervalMinutes = state.settings?.interval_minutes || DEFAULT_INTERVAL_MINUTES;
  const intervalMs = intervalMinutes * 60 * 1000;
  const baseMs = state.currentAttendance?.check_in_at
    ? new Date(state.currentAttendance.check_in_at).getTime()
    : Date.now();
  const safeBaseMs = Number.isFinite(baseMs) ? baseMs : Date.now();
  const now = Date.now();

  let targetMs = safeBaseMs + intervalMs;
  while (targetMs <= now) {
    targetMs += intervalMs;
  }

  const branchTz = getActiveWelfareTimeZone();
  return {
    nextCheckSeconds: Math.max(0, Math.floor((targetMs - now) / 1000)),
    nextCheckTimeStr: formatTimeInZone(new Date(targetMs), branchTz),
  };
}

async function attemptSyncOfflineItem(item: PendingWelfareResponse) {
  try {
    await welfareMobileApi.respondCheck({
      check_id: item.checkId,
      status: 'I AM SAFE',
      lat: item.lat,
      lng: item.lng,
      accuracy_m: item.accuracy_m,
      device_time: item.device_time,
      request_id: item.requestId,
    });
    await welfareStorage.removePendingResponse(item.requestId);
    const { nextCheckTimeStr } = computeNextCheckTiming();
    setState({
      pendingOffline: null,
      lastAckMessage: `Thank you, response synced (Next check at ${nextCheckTimeStr})`,
    });
  } catch {
    // Still offline; will retry on next poll
  }
}

async function checkPendingOffline() {
  const list = await welfareStorage.getPendingResponses();
  if (list.length > 0) {
    setState({ pendingOffline: list[0] });
    await attemptSyncOfflineItem(list[0]);
  } else if (state.pendingOffline) {
    setState({ pendingOffline: null });
  }
}

function resolveActiveShiftId(
  activeShift?: Shift | null,
  currentAttendance?: any | null
): string | null {
  return (
    activeShift?.id ??
    currentAttendance?.shift?.id ??
    currentAttendance?.shift_id ??
    null
  );
}

async function refreshShiftSettings(shiftId: string, force = false) {
  if (isRateLimited()) return;
  const now = Date.now();
  if (!force) {
    if (
      lastPolledShiftId === shiftId &&
      state.settings &&
      now - lastSettingsFetchedAtMs < SETTINGS_REFRESH_INTERVAL_MS
    ) {
      return;
    }
    if (now - lastSettingsAttemptedAtMs < SETTINGS_RETRY_COOLDOWN_MS) {
      return;
    }
  }
  lastSettingsAttemptedAtMs = now;

  const res = await welfareMobileApi.getShiftSettings(shiftId);
  if (!res || !state.isClockedIn) return;

  const currentShiftId = resolveActiveShiftId(state.activeShift, state.currentAttendance);
  if (currentShiftId !== shiftId) return;

  const parsedInterval = Number(res.interval_minutes);
  const normalizedSettings: ShiftWelfareSettings = {
    ...res,
    enabled: Boolean(res.enabled),
    interval_minutes:
      Number.isFinite(parsedInterval) && parsedInterval > 0
        ? parsedInterval
        : DEFAULT_INTERVAL_MINUTES,
  };

  lastPolledShiftId = shiftId;
  lastSettingsFetchedAtMs = Date.now();
  state = { ...state, settings: normalizedSettings };
  const updatedTiming = computeNextCheckTiming();
  setState({
    settings: normalizedSettings,
    nextCheckSeconds: updatedTiming.nextCheckSeconds,
    nextCheckTimeStr: updatedTiming.nextCheckTimeStr,
  });
}

async function pollActiveWelfare() {
  if (!state.isClockedIn || isPollingWelfare || isRateLimited()) return;
  if (AppState.currentState && AppState.currentState !== 'active') return;

  isPollingWelfare = true;
  try {
    await checkPendingOffline();

    const shiftId = resolveActiveShiftId(state.activeShift, state.currentAttendance);
    if (shiftId) {
      await refreshShiftSettings(shiftId);
    }

    if (isRateLimited()) return;

    const active = await welfareMobileApi.getActiveCheck();
    if (active && active.status === 'pending') {
      const isNewCheck = state.activeCheck?.id !== active.id;
      setState({
        activeCheck: active,
        remainingSeconds: active.remaining_seconds || 600,
        errorMessage: null,
        ...(isNewCheck ? { bannerDismissed: false, locationStatus: null } : {}),
      });
    } else if (state.activeCheck) {
      setState({
        activeCheck: null,
        bannerDismissed: false,
      });
    }
  } finally {
    isPollingWelfare = false;
  }
}

function startTimers() {
  if (!tickTimer) {
    tickTimer = setInterval(() => {
      if (!state.isClockedIn) return;

      if (state.activeCheck) {
        if (state.remainingSeconds <= 1) {
          setState({
            activeCheck: null,
            remainingSeconds: 0,
            bannerDismissed: false,
          });
          pollActiveWelfare();
          AppAlert.alert(
            'Welfare Window Expired',
            'No response was recorded within 10 minutes. An operational alert was escalated to operations.'
          );
        } else {
          setState({ remainingSeconds: state.remainingSeconds - 1 });
        }
      } else {
        const wasAboutToTrigger = state.nextCheckSeconds <= 1 && Boolean(state.settings?.enabled);
        const timing = computeNextCheckTiming();
        setState({
          nextCheckSeconds: timing.nextCheckSeconds,
          nextCheckTimeStr: timing.nextCheckTimeStr,
        });
        if (wasAboutToTrigger && Date.now() - lastDuePollAtMs > 15_000) {
          lastDuePollAtMs = Date.now();
          pollActiveWelfare();
        }
      }
    }, 1000);
  }

  if (!pollTimer) {
    pollTimer = setInterval(() => {
      pollActiveWelfare();
    }, WELFARE_POLL_INTERVAL_MS);
  }
}

function stopTimers() {
  if (tickTimer) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

export const welfareController = {
  syncDutyContext(params: {
    isClockedIn: boolean;
    activeShift?: Shift | null;
    currentAttendance?: any | null;
  }) {
    const wasClockedIn = state.isClockedIn;
    const nextShiftId = resolveActiveShiftId(params.activeShift, params.currentAttendance);
    const prevShiftId = resolveActiveShiftId(state.activeShift, state.currentAttendance);

    setState({
      isClockedIn: params.isClockedIn,
      activeShift: params.activeShift ?? null,
      currentAttendance: params.currentAttendance ?? null,
      ...(nextShiftId !== prevShiftId ? { settings: null } : {}),
    });

    if (!params.isClockedIn) {
      stopTimers();
      lastPolledShiftId = null;
      lastSettingsFetchedAtMs = 0;
      lastSettingsAttemptedAtMs = 0;
      setState({
        activeCheck: null,
        settings: null,
        lastAckMessage: null,
        errorMessage: null,
        successMessage: null,
        locationStatus: null,
        bannerDismissed: false,
        nextCheckSeconds: DEFAULT_INTERVAL_MINUTES * 60,
        nextCheckTimeStr: '--:--',
      });
      welfareStorage.clearDutyState();
      return;
    }

    const timing = computeNextCheckTiming();
    setState({
      nextCheckSeconds: timing.nextCheckSeconds,
      nextCheckTimeStr: timing.nextCheckTimeStr,
    });

    if (nextShiftId && (nextShiftId !== lastPolledShiftId || !state.settings)) {
      refreshShiftSettings(nextShiftId);
    }

    if (!wasClockedIn) {
      welfareStorage.getLastAck().then((ack) => {
        if (ack) {
          setState({ lastAckMessage: `Thank you, next check at ${ack.nextCheckTimeStr}` });
        }
      });
      pollActiveWelfare();
    }

    startTimers();
  },

  reopenBanner() {
    setState({ bannerDismissed: false });
  },

  dismissBanner() {
    setState({ bannerDismissed: true });
  },

  retryOfflineSync() {
    checkPendingOffline();
  },

  async confirmSafe() {
    const currentCheck = state.activeCheck;
    if (!currentCheck || state.isSubmitting) return;

    setState({
      isSubmitting: true,
      errorMessage: null,
      locationStatus: 'Checking GPS location...',
    });

    const tapDeviceTime = new Date().toISOString();
    const requestId = generateRequestId();
    const { nextCheckTimeStr } = computeNextCheckTiming();

    let lat: number | null = null;
    let lng: number | null = null;
    let accuracy_m: number | null = null;
    let verifiedLocationLabel: string | null = null;

    try {
      // 1. Acquire & check GPS location when welfare is clicked
      try {
        const loc = await locationService.getCurrentPosition({
          maxAccuracyMeters: 150,
          requireStrictAccuracy: false,
          timeoutMs: 8000,
        });
        lat = loc.lat;
        lng = loc.lng;
        accuracy_m = loc.accuracy_m;

        const branch: Branch | undefined = state.activeShift?.branch;
        if (branch && branch.lat != null && branch.lng != null) {
          const geo = locationService.checkGeofence(loc, branch);
          verifiedLocationLabel = geo.isWithinGeofence
            ? `Location verified (${geo.distanceMeters}m from site)`
            : `Location recorded (${geo.distanceMeters}m from site, ±${loc.accuracy_m}m)`;
        } else {
          verifiedLocationLabel = `Location verified (±${loc.accuracy_m}m accuracy)`;
        }
        setState({ locationStatus: verifiedLocationLabel });
      } catch (locErr: any) {
        if (
          locErr instanceof LocationServiceError &&
          (locErr.type === 'PERMISSION_DENIED' || locErr.type === 'SERVICES_DISABLED')
        ) {
          setState({ locationStatus: 'GPS off — recorded with device time' });
          AppAlert.alert(
            'Location Check',
            locErr.message,
            [
              { text: 'Open Settings', onPress: () => locationService.openSettings() },
              { text: 'OK', style: 'cancel' },
            ]
          );
        } else {
          setState({ locationStatus: 'GPS signal weak — recorded with device time' });
        }
      }

      // 2. Submit welfare confirmation to backend
      try {
        await welfareMobileApi.respondCheck({
          check_id: currentCheck.id,
          status: 'I AM SAFE',
          lat,
          lng,
          accuracy_m,
          device_time: tapDeviceTime,
          request_id: requestId,
        });

        const successText = verifiedLocationLabel
          ? `Safe confirmed • ${verifiedLocationLabel}`
          : `Thank you, next check at ${nextCheckTimeStr}`;

        await welfareStorage.saveLastAck({
          checkId: currentCheck.id,
          nextCheckTimeStr,
        });

        const nextTiming = computeNextCheckTiming();
        setState({
          activeCheck: null,
          bannerDismissed: false,
          successMessage: successText,
          lastAckMessage: `Thank you, next check at ${nextCheckTimeStr}`,
          nextCheckSeconds: nextTiming.nextCheckSeconds,
          nextCheckTimeStr: nextTiming.nextCheckTimeStr,
        });

        setTimeout(() => {
          setState({ successMessage: null, locationStatus: null });
        }, 3000);
      } catch {
        // Offline fallback: queue response locally for sync
        const offlineItem: PendingWelfareResponse = {
          requestId,
          checkId: currentCheck.id,
          status: 'I AM SAFE',
          lat,
          lng,
          accuracy_m,
          device_time: tapDeviceTime,
          recorded_display_time: formatTimeInZone(tapDeviceTime, getActiveWelfareTimeZone()),
        };

        await welfareStorage.savePendingResponse(offlineItem);
        await welfareStorage.saveLastAck({
          checkId: currentCheck.id,
          nextCheckTimeStr,
        });

        const offlineText = `Saved offline • Next check at ${nextCheckTimeStr}`;
        const nextTiming = computeNextCheckTiming();
        setState({
          activeCheck: null,
          bannerDismissed: false,
          pendingOffline: offlineItem,
          successMessage: offlineText,
          lastAckMessage: offlineText,
          nextCheckSeconds: nextTiming.nextCheckSeconds,
          nextCheckTimeStr: nextTiming.nextCheckTimeStr,
        });

        setTimeout(() => {
          setState({ successMessage: null, locationStatus: null });
        }, 3000);
      }
    } catch (err: any) {
      setState({
        errorMessage: err?.message || 'Failed to submit welfare response. Please retry.',
      });
    } finally {
      setState({ isSubmitting: false });
    }
  },
};

export function useWelfareCheck(): WelfareCheckState {
  const [snapshot, setSnapshot] = useState<WelfareCheckState>(state);

  useEffect(() => {
    listeners.add(setSnapshot);
    setSnapshot(state);
    return () => {
      listeners.delete(setSnapshot);
    };
  }, []);

  const refresh = useCallback(() => {
    pollActiveWelfare();
  }, []);

  // Expose state directly
  void refresh;
  return snapshot;
}
