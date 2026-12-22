import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { AppAlert } from '../../components/common/AppAlertModal';
import { Ionicons } from '@expo/vector-icons';
import { ActiveWelfareCheck, PendingWelfareResponse, ShiftWelfareSettings } from './types';
import { welfareMobileApi } from './api';
import { welfareStorage } from './storage';
import { locationService } from '../../services/location';
import { generateRequestId } from '../../utils/uuid';
import { theme } from '../../theme';

interface WelfareHomeCardProps {
  isClockedIn: boolean;
  activeShift?: any;
  currentAttendance?: any;
}

export const WelfareHomeCard: React.FC<WelfareHomeCardProps> = ({
  isClockedIn,
  activeShift,
  currentAttendance,
}) => {
  const [activeCheck, setActiveCheck] = useState<ActiveWelfareCheck | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(600);
  const [settings, setSettings] = useState<ShiftWelfareSettings | null>(null);
  const [pendingOffline, setPendingOffline] = useState<PendingWelfareResponse | null>(null);
  const [lastAckMessage, setLastAckMessage] = useState<string | null>(null);
  const [fullScreenVisible, setFullScreenVisible] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Helper: Format time as HH:mm
  const formatTimeHHmm = (date: Date): string => {
    const hours = String(date.getHours()).padStart(2, '0');
    const mins = String(date.getMinutes()).padStart(2, '0');
    return `${hours}:${mins}`;
  };

  // Helper: Calculate next check time
  const getNextCheckTimeStr = useCallback((): string => {
    const intervalMinutes = settings?.interval_minutes || 60;
    const baseTime = currentAttendance?.check_in_at
      ? new Date(currentAttendance.check_in_at).getTime()
      : Date.now();
    const now = Date.now();
    const intervalMs = intervalMinutes * 60 * 1000;

    let targetTime = baseTime + intervalMs;
    while (targetTime <= now) {
      targetTime += intervalMs;
    }
    return formatTimeHHmm(new Date(targetTime));
  }, [settings, currentAttendance]);

  // Load shift settings
  useEffect(() => {
    if (!isClockedIn || !activeShift?.id) {
      setSettings(null);
      return;
    }

    let isMounted = true;
    welfareMobileApi.getShiftSettings(activeShift.id).then((res) => {
      if (isMounted && res) {
        setSettings(res);
      }
    });

    return () => {
      isMounted = false;
    };
  }, [isClockedIn, activeShift?.id]);

  // Check offline pending items
  const checkPendingOffline = useCallback(async () => {
    const list = await welfareStorage.getPendingResponses();
    if (list.length > 0) {
      setPendingOffline(list[0]);
      // Attempt background sync
      attemptSyncOfflineItem(list[0]);
    } else {
      setPendingOffline(null);
    }
  }, []);

  const attemptSyncOfflineItem = async (item: PendingWelfareResponse) => {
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
      setPendingOffline(null);
      setLastAckMessage(`Thank you, response synced (Next check at ${getNextCheckTimeStr()})`);
    } catch {
      // Still offline, will retry next interval
    }
  };

  // Polling for active check
  const checkActiveWelfare = useCallback(async () => {
    if (!isClockedIn) return;

    await checkPendingOffline();

    const active = await welfareMobileApi.getActiveCheck();
    if (active && active.status === 'pending') {
      setActiveCheck(active);
      setRemainingSeconds(active.remaining_seconds || 600);
      setFullScreenVisible(true);
      setErrorMessage(null);
    } else {
      setActiveCheck(null);
      setFullScreenVisible(false);
    }
  }, [isClockedIn, checkPendingOffline]);

  // Main lifecycle: Start/stop timers when clock-in state changes
  useEffect(() => {
    if (!isClockedIn) {
      // Guard checked out: stop all reminders & clean up
      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      setActiveCheck(null);
      setFullScreenVisible(false);
      setLastAckMessage(null);
      setErrorMessage(null);
      setSuccessMessage(null);
      welfareStorage.clearDutyState();
      return;
    }

    // Load last ack if available
    welfareStorage.getLastAck().then((ack) => {
      if (ack) {
        setLastAckMessage(`Thank you, next check at ${ack.nextCheckTimeStr}`);
      }
    });

    // Initial check
    checkActiveWelfare();

    // Poll every 10 seconds while on duty
    pollTimerRef.current = setInterval(() => {
      checkActiveWelfare();
    }, 10000);

    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, [isClockedIn, checkActiveWelfare]);

  // Active check countdown ticker
  useEffect(() => {
    if (!activeCheck) {
      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
      return;
    }

    countdownTimerRef.current = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
          setActiveCheck(null);
          setFullScreenVisible(false);
          AppAlert.alert(
            'Welfare Window Expired',
            'No response was recorded within 10 minutes. An operational alert was escalated to operations.'
          );
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
    };
  }, [activeCheck]);

  // Confirm "I AM SAFE" handler
  const handleConfirmSafe = async () => {
    if (!activeCheck || isSubmitting) return;

    setIsSubmitting(true);
    setErrorMessage(null);
    const tapDeviceTime = new Date().toISOString();
    const requestId = generateRequestId();
    const nextTimeStr = getNextCheckTimeStr();

    let lat: number | null = null;
    let lng: number | null = null;
    let accuracy_m: number | null = null;

    try {
      // 1. Acquire current GPS
      try {
        const loc = await locationService.getCurrentPosition(100);
        lat = loc.lat;
        lng = loc.lng;
        accuracy_m = loc.accuracy_m;
      } catch (locErr: any) {
        // Fallback: don't block user safety confirmation if GPS fix is slow
        // eslint-disable-next-line no-console
        console.warn('GPS fix timeout during welfare check, proceeding with device time:', locErr);
      }

      // 2. Try sending response to backend
      try {
        await welfareMobileApi.respondCheck({
          check_id: activeCheck.id,
          status: 'I AM SAFE',
          lat,
          lng,
          accuracy_m,
          device_time: tapDeviceTime,
          request_id: requestId,
        });

        const successText = `Thank you, next check at ${nextTimeStr}`;
        setSuccessMessage(successText);
        setLastAckMessage(successText);
        await welfareStorage.saveLastAck({ checkId: activeCheck.id, nextCheckTimeStr: nextTimeStr });

        setTimeout(() => {
          setActiveCheck(null);
          setFullScreenVisible(false);
          setSuccessMessage(null);
        }, 1800);
      } catch (apiErr: any) {
        // 3. Internet is off / Network error: save on phone and send when connection returns
        const offlineItem: PendingWelfareResponse = {
          requestId,
          checkId: activeCheck.id,
          status: 'I AM SAFE',
          lat,
          lng,
          accuracy_m,
          device_time: tapDeviceTime,
          recorded_display_time: formatTimeHHmm(new Date()),
        };

        await welfareStorage.savePendingResponse(offlineItem);
        setPendingOffline(offlineItem);

        const offlineText = `Thank you, next check at ${nextTimeStr} (Saved offline)`;
        setSuccessMessage(offlineText);
        setLastAckMessage(offlineText);
        await welfareStorage.saveLastAck({ checkId: activeCheck.id, nextCheckTimeStr: nextTimeStr });

        setTimeout(() => {
          setActiveCheck(null);
          setFullScreenVisible(false);
          setSuccessMessage(null);
        }, 2200);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to submit response. Please retry.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Next check display text
  const nextCheckDisplayTime = getNextCheckTimeStr();
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  const timeFormatted = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  const isUrgent = remainingSeconds <= 300;

  return (
    <>
      {/* ─── HOME SCREEN SPOT / CARD ──────────────────────────────────── */}
      {!isClockedIn ? (
        /* CASE 0: Guard is not clocked in yet (Standby) */
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.badgeInactive}>
              <Ionicons name="shield-outline" size={14} color="#bdbdbd" />
              <Text style={styles.badgeInactiveText}>Welfare Check</Text>
            </View>
            <Text style={styles.intervalText}>Standby</Text>
          </View>

          <Text style={styles.standbyTitle}>Safety Monitoring Standby</Text>
          <Text style={styles.standbySub}>
            Automated welfare checks will activate once clocked into your shift.
          </Text>
        </View>
      ) : activeCheck ? (
        /* CASE 1: Welfare Check is DUE NOW */
        <View style={[styles.card, styles.cardDue, isUrgent && styles.cardDueUrgent]}>
          <View style={styles.cardHeader}>
            <View style={styles.badgeDue}>
              <Ionicons name="alert-circle" size={14} color="#ffffff" />
              <Text style={styles.badgeDueText}>Welfare Check Due</Text>
            </View>
            <Text style={[styles.timerSmall, isUrgent && styles.timerSmallUrgent]}>
              {timeFormatted} left
            </Text>
          </View>

          <Text style={styles.dueTitle}>Please Confirm Safety</Text>
          <Text style={styles.dueSubtitle}>
            10-minute automated verification window for {activeCheck.shift_name}
          </Text>

          <TouchableOpacity
            style={[styles.bigGreenButton, isSubmitting && styles.buttonDisabled]}
            onPress={handleConfirmSafe}
            disabled={isSubmitting}
            activeOpacity={0.85}
          >
            {isSubmitting ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <View style={styles.buttonRow}>
                <Ionicons name="checkmark-circle" size={24} color="#ffffff" />
                <Text style={styles.bigGreenButtonText}>I AM SAFE</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      ) : pendingOffline ? (
        /* CASE 2: Offline Pending Sync */
        <View style={[styles.card, styles.cardPending]}>
          <View style={styles.cardHeader}>
            <View style={styles.badgePending}>
              <Ionicons name="cloud-offline" size={14} color="#d97706" />
              <Text style={styles.badgePendingText}>Response Pending Sync</Text>
            </View>
            <TouchableOpacity onPress={checkPendingOffline}>
              <Text style={styles.retryText}>Retry</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.pendingText}>
            Response recorded at {pendingOffline.recorded_display_time}. Will sync when online.
          </Text>
        </View>
      ) : (
        /* CASE 3: Active Shift Normal Status */
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.badgeActive}>
              <Ionicons name="shield-checkmark" size={14} color="#059669" />
              <Text style={styles.badgeActiveText}>Welfare Check Active</Text>
            </View>
            <Text style={styles.intervalText}>
              Every {settings?.interval_minutes ?? 60}m
            </Text>
          </View>

          <Text style={styles.nextCheckText}>
            Next welfare check at <Text style={styles.nextCheckHighlight}>{nextCheckDisplayTime}</Text>
          </Text>

          {lastAckMessage && (
            <Text style={styles.lastAckText} numberOfLines={1}>
              ✓ {lastAckMessage}
            </Text>
          )}
        </View>
      )}
    </>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#000000',
    borderWidth: 1,
    borderColor: '#4a4a4a',
    borderRadius: 14,
    padding: 16,
    marginHorizontal: 0,
    marginVertical: 8,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 3,
  },
  cardDue: {
    borderColor: '#eb0505',
    backgroundColor: 'rgba(235, 5, 5, 0.08)',
    borderWidth: 1.5,
  },
  cardDueUrgent: {
    borderColor: '#eb0505',
    backgroundColor: 'rgba(235, 5, 5, 0.16)',
  },
  cardPending: {
    borderColor: 'rgba(217, 119, 6, 0.4)',
    backgroundColor: 'rgba(217, 119, 6, 0.08)',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  badgeInactive: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  badgeInactiveText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#bdbdbd',
  },
  standbyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#ffffff',
    marginTop: 4,
  },
  standbySub: {
    fontSize: 12,
    color: '#bdbdbd',
    marginTop: 2,
    lineHeight: 17,
  },
  badgeActive: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(5, 150, 105, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  badgeActiveText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#059669',
  },
  badgeDue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#eb0505',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  badgeDueText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#ffffff',
  },
  badgePending: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(217, 119, 6, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  badgePendingText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#d97706',
  },
  intervalText: {
    fontSize: 12,
    color: '#bdbdbd',
    fontWeight: '600',
  },
  timerSmall: {
    fontSize: 13,
    fontWeight: '800',
    color: '#ffffff',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  timerSmallUrgent: {
    color: '#eb0505',
  },
  dueTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: '#ffffff',
    marginTop: 4,
  },
  dueSubtitle: {
    fontSize: 12,
    color: '#bdbdbd',
    marginTop: 2,
    marginBottom: 14,
  },
  bigGreenButton: {
    backgroundColor: '#059669',
    height: 54,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 3,
  },
  buttonDisabled: {
    opacity: 0.65,
  },
  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  bigGreenButtonText: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  nextCheckText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#ffffff',
    marginVertical: 4,
  },
  nextCheckHighlight: {
    color: '#eb0505',
    fontWeight: '900',
  },
  lastAckText: {
    fontSize: 12,
    color: '#059669',
    marginTop: 4,
    fontWeight: '600',
  },
  pendingText: {
    fontSize: 12,
    color: '#bdbdbd',
    lineHeight: 17,
  },
  retryText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#d97706',
  },
});
