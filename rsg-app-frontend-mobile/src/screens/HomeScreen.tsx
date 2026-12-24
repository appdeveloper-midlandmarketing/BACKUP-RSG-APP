import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  Pressable,
  Image,
  Modal,
} from 'react-native';
import { AppAlert } from '../components/common/AppAlertModal';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useOffline } from '../context/OfflineContext';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import { theme } from '../theme';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { SwipeButton } from '../components/common/SwipeButton';
import { Badge } from '../components/common/Badge';
import { ShiftGpsCard } from '../components/home/ShiftGpsCard';
import { api } from '../services/api';
import { offlineDb } from '../services/database';
import { authStorage } from '../services/storage';
import {
  locationService,
  LocationSnapshot,
  GeofenceCheckResult,
  LocationServiceError,
  LocationErrorType,
} from '../services/location';
import { generateRequestId } from '../utils/uuid';
import { notificationMonitor } from '../plugins/notifications';
import { Shift, RotaItem, Branch } from '../types/shift';
import { AttendanceRecord } from '../types/attendance';
import {
  LIVENESS_CHECKIN_PLUGIN,
  LivenessCameraModal,
  uploadCheckInPhoto,
} from '../plugins/livenessCheckIn';
import { getPluginHomeWidgets, notifyMobileAttendanceEvent } from '../plugins';
import { WelfareCountdownBadge, welfareCheckPlugin } from '../plugins/welfare-check';
import {
  addDaysPlain,
  formatPlainDate,
  formatTimeInZone,
  formatWallClockWithZone,
  getLocalPartsInZone,
  isDeviceTimeZoneDifferent,
  parsePlainDate,
  resolveBranchTimeZone,
} from '../utils/timezone';

const DATE_CARD_WIDTH = 62;
const DATE_CARD_HEIGHT = 62;
const DATE_CARD_GAP = theme.spacing.sm;
const DATE_STRIP_STEP = DATE_CARD_WIDTH + DATE_CARD_GAP;
const DATE_STRIP_START_OFFSET = -14;
const DATE_STRIP_END_OFFSET = 7;
const TODAY_DATE_INDEX = -DATE_STRIP_START_OFFSET;
const INITIAL_VISIBLE_DATE_INDEX = -3 - DATE_STRIP_START_OFFSET;

const formatBranchTime = (iso: string | null | undefined, timeZone: string): string => {
  if (!iso) return '--:--';
  const formatted = formatTimeInZone(iso, timeZone);
  return formatted === '—' ? '--:--' : formatted;
};

const getRecordBranchDate = (
  rec: Partial<AttendanceRecord>,
  fallbackBranch: unknown
): string | null => {
  const raw = rec.check_in_at || rec.device_time || rec.created_at || rec.date;
  if (!raw) return null;
  const str = String(raw);
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const recTz = resolveBranchTimeZone(rec, fallbackBranch);
  return getLocalPartsInZone(str, recTz).date;
};

export const HomeScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const insets = useSafeAreaInsets();
  const { isUnfolded, horizontalPadding, paneGap, bottomTabClearance } = useResponsiveLayout();
  const { user, refreshUser } = useAuth();
  const { pendingCount, isSyncing, syncNow } = useOffline();

  const [rotaList, setRotaList] = useState<RotaItem[]>([]);
  const [attendanceHistory, setAttendanceHistory] = useState<AttendanceRecord[]>([]);
  const [activeShift, setActiveShift] = useState<Shift | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [currentAttendance, setCurrentAttendance] = useState<Partial<AttendanceRecord> | null>(null);

  const activeBranchTz = useMemo(
    () => resolveBranchTimeZone(activeShift, currentAttendance, user?.branch),
    [activeShift, currentAttendance, user?.branch]
  );

  const [branchNow, setBranchNow] = useState<Date>(() => new Date());
  const branchNowParts = useMemo(
    () => getLocalPartsInZone(branchNow, activeBranchTz),
    [branchNow, activeBranchTz]
  );
  const todayStr = branchNowParts.date;
  const nowMinutes = branchNowParts.minutesSinceMidnight;

  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const prevTodayRef = useRef<string>(todayStr);
  useEffect(() => {
    if (prevTodayRef.current !== todayStr) {
      if (selectedDate === prevTodayRef.current) {
        setSelectedDate(todayStr);
      }
      prevTodayRef.current = todayStr;
    }
  }, [todayStr, selectedDate]);

  const showBranchTimeNote = useMemo(
    () => isDeviceTimeZoneDifferent(activeBranchTz),
    [activeBranchTz]
  );
  const branchCurrentTimeStr = useMemo(
    () => formatTimeInZone(branchNow, activeBranchTz),
    [branchNow, activeBranchTz]
  );
  const [isClockedIn, setIsClockedIn] = useState<boolean>(false);
  const [isAttendancePending, setIsAttendancePending] = useState<boolean>(false);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [isActionLoading, setIsActionLoading] = useState<boolean>(false);
  const [isSwiping, setIsSwiping] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [swipeResetCounter, setSwipeResetCounter] = useState<number>(0);
  const [lastClockOutEvent, setLastClockOutEvent] = useState<{
    timestamp: number;
    branchId?: string;
    shiftId?: string | null;
  } | null>(null);
  const [pendingLivenessCheckIn, setPendingLivenessCheckIn] = useState<{
    loc: LocationSnapshot;
    targetShift: Shift | undefined;
    targetShiftId: string;
  } | null>(null);

  // Break Time Calculator State
  const [isOnBreak, setIsOnBreak] = useState<boolean>(false);
  const [breakStartMs, setBreakStartMs] = useState<number | null>(null);
  const [accumulatedBreakSeconds, setAccumulatedBreakSeconds] = useState<number>(0);
  const [currentBreakSeconds, setCurrentBreakSeconds] = useState<number>(0);
  const [showOutReasonModal, setShowOutReasonModal] = useState<boolean>(false);

  // Live Location State
  const [locationSnapshot, setLocationSnapshot] = useState<LocationSnapshot | null>(null);
  const [geofenceResult, setGeofenceResult] = useState<GeofenceCheckResult | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [locationErrorType, setLocationErrorType] = useState<LocationErrorType | null>(null);
  const [isRefreshingGps, setIsRefreshingGps] = useState<boolean>(false);

  const activeShiftRef = useRef<Shift | null>(activeShift);
  const promptedRemoteCheckoutIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    activeShiftRef.current = activeShift;
  }, [activeShift]);

  const dateScrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const hasInitialScrolledDateStripRef = useRef(false);
  const [dateStripScrollX, setDateStripScrollX] = useState(
    INITIAL_VISIBLE_DATE_INDEX * DATE_STRIP_STEP
  );
  const [dateStripWidth, setDateStripWidth] = useState(0);

  const userRef = useRef(user);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const isLoadingShiftDataRef = useRef<boolean>(false);
  const lastUserRefreshMsRef = useRef<number>(0);

  const isRefreshingGpsRef = useRef<boolean>(false);

  const timerRef = useRef<any>(null);
  const breakTimerRef = useRef<any>(null);
  const hasPromptedOutOfRangeRef = useRef<boolean>(false);
  const hasNotifiedBreakExceededRef = useRef<boolean>(false);
  const scheduledBreakNotifRef = useRef<{ id: string; fireAtMs: number } | null>(null);

  useEffect(() => {
    const id = setInterval(() => {
      setBranchNow(new Date());
    }, 15000);
    return () => clearInterval(id);
  }, []);

  const isBeforeShiftStart = useMemo(() => {
    if (!activeShift?.start_time || user?.restrict_early_start === false) return false;
    const [sh, sm] = activeShift.start_time.split(':').map(Number);
    const [eh, em] = (activeShift.end_time || '23:59').split(':').map(Number);
    if (Number.isNaN(sh) || Number.isNaN(sm)) return false;
    const startMinutes = sh * 60 + sm;
    const endMinutes = eh * 60 + em;
    const isOvernight = endMinutes < startMinutes;
    if (isOvernight && nowMinutes < endMinutes) {
      return false;
    }
    return nowMinutes < startMinutes;
  }, [activeShift, nowMinutes, user?.restrict_early_start]);

  const isAfterShiftEnd = useMemo(() => {
    if (!activeShift?.end_time) return false;
    const [sh, sm] = (activeShift.start_time || '00:00').split(':').map(Number);
    const [eh, em] = activeShift.end_time.split(':').map(Number);
    if (Number.isNaN(eh) || Number.isNaN(em)) return false;
    const startMinutes = Number.isNaN(sh) || Number.isNaN(sm) ? 0 : sh * 60 + sm;
    const endMinutes = eh * 60 + em;
    const isOvernight = endMinutes < startMinutes;
    if (isOvernight) {
      return nowMinutes >= endMinutes && nowMinutes < startMinutes;
    }
    return nowMinutes >= endMinutes;
  }, [activeShift, nowMinutes]);

  const lastAutoRefreshMinuteRef = useRef<number>(-1);
  useEffect(() => {
    if (!isClockedIn || !activeShift?.end_time || !user?.auto_checkout) {
      return;
    }
    const [sh, sm] = (activeShift.start_time || '00:00').split(':').map(Number);
    const [eh, em] = activeShift.end_time.split(':').map(Number);
    if (Number.isNaN(eh) || Number.isNaN(em)) return;
    const startMinutes = Number.isNaN(sh) || Number.isNaN(sm) ? 0 : sh * 60 + sm;
    const endMinutes = eh * 60 + em;
    const isOvernight = endMinutes < startMinutes;
    const pastShiftEnd = isOvernight
      ? nowMinutes >= endMinutes && nowMinutes < startMinutes
      : nowMinutes >= endMinutes;

    if (pastShiftEnd && lastAutoRefreshMinuteRef.current !== nowMinutes) {
      lastAutoRefreshMinuteRef.current = nowMinutes;
      loadShiftData();
    }
  }, [isClockedIn, activeShift, nowMinutes, user?.auto_checkout]);

  useEffect(() => {
    if (!isClockedIn) return;
    const id = setInterval(() => {
      loadShiftData();
    }, 30_000);
    return () => clearInterval(id);
  }, [isClockedIn]);

  // Scrollable date strip centered near branch today (plain-date arithmetic)
  const dateStrip = useMemo(() => {
    const items: Array<{
      iso: string;
      dayNum: string;
      weekday: string;
      isToday: boolean;
    }> = [];
    for (let offset = DATE_STRIP_START_OFFSET; offset <= DATE_STRIP_END_OFFSET; offset += 1) {
      const iso = addDaysPlain(todayStr, offset);
      const parsed = parsePlainDate(iso);
      items.push({
        iso,
        dayNum: String(parsed?.day ?? 1).padStart(2, '0'),
        weekday: formatPlainDate(iso, { weekday: 'short' }),
        isToday: iso === todayStr,
      });
    }
    return items;
  }, [todayStr]);

  const todayLeft = TODAY_DATE_INDEX * DATE_STRIP_STEP;
  const todayRight = todayLeft + DATE_CARD_WIDTH;
  const isTodayOffLeft =
    dateStripWidth > 0 && todayRight < dateStripScrollX + DATE_CARD_WIDTH * 0.5;
  const isTodayOffRight =
    dateStripWidth > 0 &&
    todayLeft > dateStripScrollX + dateStripWidth - DATE_CARD_WIDTH * 0.5;

  const scrollToToday = useCallback(() => {
    const x = Math.max(0, INITIAL_VISIBLE_DATE_INDEX * DATE_STRIP_STEP);
    dateScrollRef.current?.scrollTo({ x, animated: true });
    setSelectedDate(todayStr);
  }, [todayStr]);

  // 1. Load shift data, active attendance & monthly attendance history
  const loadShiftData = useCallback(async (forceUserRefresh: boolean = false) => {
    if (isLoadingShiftDataRef.current) return;
    isLoadingShiftDataRef.current = true;
    setServerError(null);

    const nowMs = Date.now();
    if (forceUserRefresh || nowMs - lastUserRefreshMsRef.current > 60_000) {
      lastUserRefreshMsRef.current = nowMs;
      refreshUser().catch(() => {});
    }

    try {
      let activeAtt: any = null;
      try {
        activeAtt = await api.getCurrentAttendance();
      } catch {
        activeAtt = await offlineDb.getCache<Partial<AttendanceRecord>>('active_attendance');
      }

      if (activeAtt && (activeAtt.status === 'checked_in' || activeAtt.status === 'in_progress')) {
        const rawDeviceMoment =
          activeAtt.device_time ||
          activeAtt.created_at ||
          activeAtt.server_time ||
          activeAtt.check_in_time ||
          activeAtt.check_in_at;

        const normalizedAtt = {
          ...activeAtt,
          device_time: rawDeviceMoment,
          check_in_at: rawDeviceMoment,
        };
        setCurrentAttendance(normalizedAtt);
        setIsClockedIn(true);
        if (activeAtt.shift) {
          setActiveShift(activeAtt.shift);
        }

        if (
          typeof activeAtt.daily_break_seconds === 'number' ||
          typeof activeAtt.break_seconds === 'number' ||
          typeof activeAtt.is_on_break === 'boolean'
        ) {
          const dbAccumulated =
            typeof activeAtt.daily_break_seconds === 'number'
              ? activeAtt.daily_break_seconds
              : typeof activeAtt.break_seconds === 'number'
                ? activeAtt.break_seconds
                : 0;
          const dbIsOnBreak = Boolean(activeAtt.is_on_break);
          const dbStartMs =
            dbIsOnBreak && activeAtt.break_started_at
              ? new Date(activeAtt.break_started_at).getTime()
              : null;
          setAccumulatedBreakSeconds(dbAccumulated);
          setIsOnBreak(dbIsOnBreak);
          setBreakStartMs(dbStartMs);
          setCurrentBreakSeconds(
            dbStartMs !== null
              ? Math.max(0, Math.floor((Date.now() - dbStartMs) / 1000))
              : 0
          );
          await authStorage.setBreakState({
            date: todayStr,
            accumulatedSeconds: dbAccumulated,
            startMs: dbStartMs,
          });
        }
      } else {
        setCurrentAttendance(null);
        setIsClockedIn(false);
        setElapsedSeconds(0);
        setIsOnBreak(false);
        setBreakStartMs(null);
        setCurrentBreakSeconds(0);
        await authStorage.clearDutyStartTime();
      }

      const [rota, history] = await Promise.all([
        api.getMyRota(),
        api.getMyAttendance({ userId: userRef.current?.id, limit: 60 }).catch(() => [] as AttendanceRecord[]),
      ]);

      setRotaList(rota);
      setAttendanceHistory(history);

      if (!activeAtt || (activeAtt.status !== 'checked_in' && activeAtt.status !== 'in_progress')) {
        const todayHistory = history.filter((rec) => {
          const recDate = getRecordBranchDate(rec, userRef.current?.branch);
          return recDate === todayStr;
        });
        const historyDailyBreak = (() => {
          let maxDaily: number | null = null;
          let sumPerRecord = 0;
          for (const rec of todayHistory) {
            if (typeof rec.daily_break_seconds === 'number') {
              maxDaily = maxDaily === null ? rec.daily_break_seconds : Math.max(maxDaily, rec.daily_break_seconds);
            }
            sumPerRecord +=
              typeof rec.break_seconds === 'number'
                ? rec.break_seconds
                : (rec.break_minutes ?? 0) * 60;
          }
          return maxDaily !== null ? Math.max(maxDaily, sumPerRecord) : sumPerRecord;
        })();
        if (todayHistory.length > 0) {
          setAccumulatedBreakSeconds(historyDailyBreak);
          await authStorage.setBreakState({
            date: todayStr,
            accumulatedSeconds: historyDailyBreak,
            startMs: null,
          });

          const latestRemoteCheckout = todayHistory
            .filter((rec) => {
              if (!rec?.id || !rec.check_out_at) return false;
              const notesLower = String(rec.notes || '').toLowerCase();
              return (
                Boolean(rec.system_generated) ||
                notesLower.includes('auto check-out') ||
                notesLower.includes('force checked-out')
              );
            })
            .sort(
              (a, b) =>
                new Date(b.check_out_at!).getTime() - new Date(a.check_out_at!).getTime()
            )[0];

          if (latestRemoteCheckout?.id) {
            const cacheKey = `prompted_remote_checkout_${userRef.current?.id || 'anon'}`;
            const cachedIds =
              (await offlineDb.getCache<string[]>(cacheKey)) || [];
            for (const cid of cachedIds) {
              promptedRemoteCheckoutIdsRef.current.add(cid);
            }

            if (!promptedRemoteCheckoutIdsRef.current.has(latestRemoteCheckout.id)) {
              promptedRemoteCheckoutIdsRef.current.add(latestRemoteCheckout.id);
              const nextIds = Array.from(promptedRemoteCheckoutIdsRef.current).slice(-50);
              await offlineDb.setCache(cacheKey, nextIds);
              setLastClockOutEvent({
                timestamp: Date.now(),
                branchId:
                  (latestRemoteCheckout as any).shift?.branch?.id ||
                  activeShiftRef.current?.branch?.id ||
                  userRef.current?.branch?.id,
                shiftId:
                  latestRemoteCheckout.shift_id ||
                  activeShiftRef.current?.id ||
                  null,
              });
            }
          }
        } else {
          const stored = await authStorage.getBreakState();
          if (stored && stored.date === todayStr) {
            setAccumulatedBreakSeconds(stored.accumulatedSeconds);
          } else {
            setAccumulatedBreakSeconds(0);
            await authStorage.clearBreakState();
          }
        }
      }

      const pickBestTodayRotaItem = (items: RotaItem[]): RotaItem | undefined => {
        const now = new Date();

        const getItemBranchNow = (r: RotaItem) => {
          const itemTz = resolveBranchTimeZone(r, r.shift, userRef.current?.branch);
          return getLocalPartsInZone(now, itemTz);
        };

        const matching = items.filter((r) => {
          const parts = getItemBranchNow(r);
          const itemToday = parts.date;
          const itemDow = parts.weekday;
          const start = String(r.start_date || '').slice(0, 10);
          const end = r.end_date ? String(r.end_date).slice(0, 10) : null;
          const isExcluded = Boolean(r.excluded_dates?.includes(itemToday));
          const dowMatches =
            !r.days_of_week ||
            !Array.isArray(r.days_of_week) ||
            r.days_of_week.length === 0 ||
            r.days_of_week.includes(itemDow);
          return start <= itemToday && (!end || end >= itemToday) && !isExcluded && dowMatches;
        });

        if (matching.length <= 1) return matching[0];

        const activeNow = matching.find((r) => {
          const curMin = getItemBranchNow(r).minutesSinceMidnight;
          const [sh, sm] = (r.shift?.start_time || '00:00').split(':').map(Number);
          const [eh, em] = (r.shift?.end_time || '23:59').split(':').map(Number);
          const sMin = sh * 60 + sm;
          const eMin = eh * 60 + em;
          if (eMin <= sMin) {
            return curMin >= sMin - 30 || curMin <= eMin;
          }
          return curMin >= sMin - 30 && curMin <= eMin;
        });
        if (activeNow) return activeNow;

        const upcoming = [...matching]
          .map((r) => {
            const curMin = getItemBranchNow(r).minutesSinceMidnight;
            const [sh, sm] = (r.shift?.start_time || '00:00').split(':').map(Number);
            return { r, diff: sh * 60 + sm - curMin };
          })
          .filter((x) => x.diff >= 0)
          .sort((a, b) => a.diff - b.diff)[0];

        return upcoming?.r ?? matching[0];
      };

      if (rota && rota.length > 0) {
        const todayItem = pickBestTodayRotaItem(rota);

        if (todayItem) {
          if (!activeAtt || !activeAtt.shift) {
            setActiveShift(todayItem.shift);
            activeShiftRef.current = todayItem.shift;
            refreshLocation(true, todayItem.shift);
          }
        } else if (!activeAtt || !activeAtt.shift) {
          // Guard has no shift scheduled today (or is off duty / excluded)
          setActiveShift(null);
          activeShiftRef.current = null;
        }
      } else if (!activeAtt || !activeAtt.shift) {
        setActiveShift(null);
        activeShiftRef.current = null;
      }
    } catch (err: any) {
      setServerError(err.message || 'Failed to load shifts from server.');
      const cachedRota = await offlineDb.getCache<RotaItem[]>('my_rota');
      if (cachedRota && cachedRota.length > 0) {
        setRotaList(cachedRota);
        const now = new Date();
        const getItemBranchNow = (r: RotaItem) => {
          const itemTz = resolveBranchTimeZone(r, r.shift, userRef.current?.branch);
          return getLocalPartsInZone(now, itemTz);
        };
        const matchingCached = cachedRota.filter((r) => {
          const parts = getItemBranchNow(r);
          const itemToday = parts.date;
          const itemDow = parts.weekday;
          const start = String(r.start_date || '').slice(0, 10);
          const end = r.end_date ? String(r.end_date).slice(0, 10) : null;
          const isExcluded = Boolean(r.excluded_dates?.includes(itemToday));
          const dowMatches =
            !r.days_of_week ||
            !Array.isArray(r.days_of_week) ||
            r.days_of_week.length === 0 ||
            r.days_of_week.includes(itemDow);
          return start <= itemToday && (!end || end >= itemToday) && !isExcluded && dowMatches;
        });
        const todayItem =
          matchingCached.find((r) => {
            const curMin = getItemBranchNow(r).minutesSinceMidnight;
            const [sh, sm] = (r.shift?.start_time || '00:00').split(':').map(Number);
            const [eh, em] = (r.shift?.end_time || '23:59').split(':').map(Number);
            const sMin = sh * 60 + sm;
            const eMin = eh * 60 + em;
            return eMin <= sMin
              ? curMin >= sMin - 30 || curMin <= eMin
              : curMin >= sMin - 30 && curMin <= eMin;
          }) ?? matchingCached[0];
        if (todayItem && !activeShiftRef.current) {
          setActiveShift(todayItem.shift);
          activeShiftRef.current = todayItem.shift;
          refreshLocation(true, todayItem.shift);
        } else if (!activeShiftRef.current) {
          setActiveShift(null);
          activeShiftRef.current = null;
        }
      } else if (!activeShiftRef.current) {
        setRotaList([]);
        activeShiftRef.current = null;
      }
    } finally {
      isLoadingShiftDataRef.current = false;
    }
  }, [refreshUser, todayStr]);

  // 2. Acquire live GPS position and update Geofence Ranging Meter
  const refreshLocation = async (silent: boolean = false, overrideShift?: Shift | null) => {
    if (isRefreshingGpsRef.current) return;
    isRefreshingGpsRef.current = true;
    if (!silent) {
      setIsRefreshingGps(true);
    }

    try {
      const pos = await locationService.getCurrentPosition({ requireStrictAccuracy: false });
      setLocationSnapshot(pos);
      setLocationError(null);
      setLocationErrorType(null);

      const currentShift = overrideShift !== undefined ? overrideShift : activeShiftRef.current;
      const latestUser = userRef.current;
      const targetBranch =
        currentShift?.branch ||
        (latestUser?.branch ? { ...latestUser.branch, is_active: latestUser.branch.is_active ?? true } : undefined);

      if (targetBranch) {
        const check = locationService.checkGeofence(pos, targetBranch);
        setGeofenceResult(check);
      }
    } catch (err: any) {
      if (err instanceof LocationServiceError) {
        // In silent auto-refresh mode, do not disrupt an existing valid fix on transient glitches
        if (silent && locationSnapshot && (err.type === 'TIMEOUT' || err.type === 'POOR_ACCURACY')) {
          return;
        }
        setLocationError(err.message);
        setLocationErrorType(err.type);
      } else {
        if (!silent || !locationSnapshot) {
          setLocationError(err.message || 'GPS location error');
          setLocationErrorType('UNKNOWN');
        }
      }
      if (!silent) {
        setLocationSnapshot(null);
        setGeofenceResult(null);
      }
    } finally {
      isRefreshingGpsRef.current = false;
      if (!silent) {
        setIsRefreshingGps(false);
      }
    }
  };

  // Recalculate geofence immediately whenever activeShift, branch, or locationSnapshot updates
  useEffect(() => {
    const branchToUse =
      activeShift?.branch ||
      (user?.branch ? { ...user.branch, is_active: user.branch.is_active ?? true } : undefined);
    if (branchToUse && locationSnapshot) {
      const check = locationService.checkGeofence(locationSnapshot, branchToUse);
      setGeofenceResult(check);
    }
  }, [activeShift, user?.branch, locationSnapshot]);

  // Automatically ask for out reason when checked-in guard leaves the branch geofence
  useEffect(() => {
    if (!isClockedIn || selectedDate !== todayStr) {
      hasPromptedOutOfRangeRef.current = false;
      return;
    }

    if (!geofenceResult) return;

    if (geofenceResult.isWithinGeofence) {
      hasPromptedOutOfRangeRef.current = false;
      return;
    }

    if (!isOnBreak && !showOutReasonModal && !isActionLoading && !hasPromptedOutOfRangeRef.current) {
      hasPromptedOutOfRangeRef.current = true;
      if (user?.id) {
        const branchName =
          activeShift?.branch?.name || user?.branch?.name;
        notificationMonitor
          .notifyGeofenceExit(user.id, branchName, geofenceResult.distanceMeters)
          .catch(() => {});
      }
      setShowOutReasonModal(true);
    }
  }, [isClockedIn, selectedDate, todayStr, geofenceResult, isOnBreak, showOutReasonModal, isActionLoading, user?.id, user?.branch?.name, activeShift?.branch?.name]);

  const loadBreakState = useCallback(async () => {
    const stored = await authStorage.getBreakState();
    if (stored && stored.date === todayStr) {
      setAccumulatedBreakSeconds(stored.accumulatedSeconds);
      if (stored.startMs !== null) {
        setBreakStartMs(stored.startMs);
        setIsOnBreak(true);
        setCurrentBreakSeconds(Math.max(0, Math.floor((Date.now() - stored.startMs) / 1000)));
      } else {
        setBreakStartMs(null);
        setIsOnBreak(false);
        setCurrentBreakSeconds(0);
      }
    } else {
      if (stored) {
        await authStorage.clearBreakState();
      }
      setAccumulatedBreakSeconds(0);
      setBreakStartMs(null);
      setIsOnBreak(false);
      setCurrentBreakSeconds(0);
    }
  }, [todayStr]);

  useFocusEffect(
    useCallback(() => {
      loadShiftData();
      refreshLocation(false);
      loadBreakState();

      // Auto-refresh geofence range meter every 10 seconds while on screen
      const gpsInterval = setInterval(() => {
        refreshLocation(true);
      }, 10000);

      return () => {
        clearInterval(gpsInterval);
      };
    }, [user?.id, loadShiftData, loadBreakState])
  );

  // 3. Live timer anchored to clock-in timestamp
  useEffect(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    if (!isClockedIn) {
      setElapsedSeconds(0);
      return;
    }

    let isCancelled = false;

    const startLiveTimer = async () => {
      const now = Date.now();
      let startMs = await authStorage.getDutyStartTime();

      const checkInIso =
        currentAttendance?.device_time ||
        (currentAttendance as any)?.created_at ||
        currentAttendance?.server_time ||
        currentAttendance?.check_in_time ||
        currentAttendance?.check_in_at;

      if (!startMs && checkInIso) {
        const parsed = new Date(checkInIso).getTime();
        if (!isNaN(parsed)) {
          startMs = parsed > now ? now : parsed;
          await authStorage.setDutyStartTime(startMs);
        }
      }

      if (!startMs || startMs > now) {
        startMs = now;
        await authStorage.setDutyStartTime(startMs);
      }

      if (isCancelled) return;

      const shiftBreakSeconds =
        typeof currentAttendance?.break_seconds === 'number'
          ? currentAttendance.break_seconds
          : 0;

      // Pause duty timer while on break, freezing at breakStartMs
      if (isOnBreak) {
        const freezeAtMs = breakStartMs ?? now;
        const frozenSec = Math.max(
          0,
          Math.floor((freezeAtMs - startMs!) / 1000) - shiftBreakSeconds
        );
        setElapsedSeconds(frozenSec);
        return;
      }

      const tick = () => {
        const diffSec = Math.floor((Date.now() - startMs!) / 1000) - shiftBreakSeconds;
        setElapsedSeconds(diffSec > 0 ? diffSec : 0);
      };

      tick();
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(tick, 1000);
    };

    startLiveTimer();

    return () => {
      isCancelled = true;
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [
    isClockedIn,
    isOnBreak,
    breakStartMs,
    currentAttendance?.id,
    currentAttendance?.device_time,
    currentAttendance?.check_in_at,
    currentAttendance?.break_seconds,
  ]);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([loadShiftData(true), refreshLocation(), syncNow()]);
    setRefreshing(false);
  };

  // 4. Live Break Time Calculator timer
  useEffect(() => {
    if (breakTimerRef.current) {
      clearInterval(breakTimerRef.current);
      breakTimerRef.current = null;
    }

    if (!isOnBreak || breakStartMs === null) {
      setCurrentBreakSeconds(0);
      return;
    }

    const tickBreak = () => {
      const diffMs = Date.now() - breakStartMs;
      setCurrentBreakSeconds(diffMs > 0 ? Math.floor(diffMs / 1000) : 0);
    };

    tickBreak();
    breakTimerRef.current = setInterval(tickBreak, 1000);

    return () => {
      if (breakTimerRef.current) {
        clearInterval(breakTimerRef.current);
        breakTimerRef.current = null;
      }
    };
  }, [isOnBreak, breakStartMs]);

  const startBreakAction = async () => {
    if (!isClockedIn) {
      AppAlert.alert(
        'Clock In Required',
        'Please check in to your shift before starting a break.'
      );
      return;
    }
    if (isOnBreak) return;

    const targetShift = activeShift || (currentAttendance as any)?.shift;
    const targetShiftId = targetShift?.id || currentAttendance?.shift_id;
    const nowMs = Date.now();
    const deviceIso = new Date(nowMs).toISOString();

    setIsActionLoading(true);
    try {
      const result = await api.startBreak({
        shift_id: targetShiftId,
        device_time: deviceIso,
        request_id: generateRequestId(),
      });

      const serverAccumulated =
        'data' in result
          ? (result.data?.daily_break_seconds ?? result.data?.break_seconds)
          : ((result as AttendanceRecord)?.daily_break_seconds ??
              (result as AttendanceRecord)?.break_seconds);
      const nextAccumulated =
        typeof serverAccumulated === 'number'
          ? serverAccumulated
          : accumulatedBreakSeconds;

      setAccumulatedBreakSeconds(nextAccumulated);
      setBreakStartMs(nowMs);
      setCurrentBreakSeconds(0);
      setIsOnBreak(true);
      setCurrentAttendance((prev) =>
        prev
          ? {
              ...prev,
              is_on_break: true,
              break_started_at: deviceIso,
            }
          : prev
      );
      await authStorage.setBreakState({
        date: todayStr,
        accumulatedSeconds: nextAccumulated,
        startMs: nowMs,
      });
      notifyMobileAttendanceEvent();
    } catch (err: any) {
      AppAlert.alert('Break Error', err?.message || 'Unable to start break.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const endBreakAction = async () => {
    if (!isOnBreak) return;

    const targetShift = activeShift || (currentAttendance as any)?.shift;
    const targetShiftId = targetShift?.id || currentAttendance?.shift_id;
    const nowMs = Date.now();
    const deviceIso = new Date(nowMs).toISOString();

    setIsActionLoading(true);
    try {
      const result = await api.endBreak({
        shift_id: targetShiftId,
        device_time: deviceIso,
        request_id: generateRequestId(),
      });

      const serverBreakSeconds =
        'data' in result
          ? (result.data?.daily_break_seconds ?? result.data?.break_seconds)
          : ((result as AttendanceRecord)?.daily_break_seconds ??
              (result as AttendanceRecord)?.break_seconds);
      const elapsed =
        breakStartMs !== null
          ? Math.max(0, Math.floor((nowMs - breakStartMs) / 1000))
          : currentBreakSeconds;
      const nextAccumulated =
        typeof serverBreakSeconds === 'number'
          ? serverBreakSeconds
          : accumulatedBreakSeconds + elapsed;

      const serverShiftBreakSeconds =
        'data' in result
          ? result.data?.break_seconds
          : (result as AttendanceRecord)?.break_seconds;

      setAccumulatedBreakSeconds(nextAccumulated);
      setCurrentBreakSeconds(0);
      setBreakStartMs(null);
      setIsOnBreak(false);
      setCurrentAttendance((prev) =>
        prev
          ? {
              ...prev,
              is_on_break: false,
              break_started_at: null,
              break_seconds:
                typeof serverShiftBreakSeconds === 'number'
                  ? serverShiftBreakSeconds
                  : (prev.break_seconds ?? 0) + elapsed,
            }
          : prev
      );
      await authStorage.setBreakState({
        date: todayStr,
        accumulatedSeconds: nextAccumulated,
        startMs: null,
      });
      notifyMobileAttendanceEvent();
    } catch (err: any) {
      AppAlert.alert('Break Error', err?.message || 'Unable to stop break.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleBreakToggle = async () => {
    if (selectedDate !== todayStr || isActionLoading) return;

    if (!isOnBreak) {
      await startBreakAction();
    } else {
      await endBreakAction();
    }
  };

  const performCheckOut = async () => {
    const targetShift = activeShift || (currentAttendance as any)?.shift;
    const targetShiftId = targetShift?.id || currentAttendance?.shift_id;
    if (!targetShiftId) {
      AppAlert.alert('Attendance Error', 'No active shift identifier found to clock out.');
      return;
    }

    setIsActionLoading(true);
    try {
      let loc: LocationSnapshot;
      try {
        loc = await locationService.getCurrentPosition({ requireStrictAccuracy: false });
        setLocationSnapshot(loc);
        setLocationError(null);
        setLocationErrorType(null);
      } catch {
        loc = locationSnapshot || {
          lat: 0,
          lng: 0,
          accuracy_m: 1,
          device_time: new Date().toISOString(),
        };
      }

      const targetBranch: Branch | undefined =
        targetShift?.branch ||
        (user?.branch ? { ...user.branch, is_active: user.branch.is_active ?? true } : undefined);

      if (targetBranch && loc.lat !== 0 && loc.lng !== 0) {
        const geofence = locationService.checkGeofence(loc, targetBranch);
        setGeofenceResult(geofence);
      }

      const requestId = generateRequestId();
      const result = await api.checkOut({
        shift_id: targetShiftId,
        lat: loc.lat,
        lng: loc.lng,
        accuracy_m: loc.accuracy_m,
        device_time: loc.device_time,
        method: 'gps',
        request_id: requestId,
      });

      const activeBreakElapsed =
        isOnBreak && breakStartMs !== null
          ? Math.max(0, Math.floor((Date.now() - breakStartMs) / 1000))
          : currentBreakSeconds;
      const serverDailyBreak =
        'data' in result
          ? (result.data?.daily_break_seconds ?? result.data?.break_seconds)
          : ((result as AttendanceRecord)?.daily_break_seconds ??
              (result as AttendanceRecord)?.break_seconds);
      const nextDailyBreakSeconds =
        typeof serverDailyBreak === 'number'
          ? serverDailyBreak
          : accumulatedBreakSeconds + (isOnBreak ? activeBreakElapsed : 0);

      await authStorage.clearDutyStartTime();
      await authStorage.setBreakState({
        date: todayStr,
        accumulatedSeconds: nextDailyBreakSeconds,
        startMs: null,
      });
      setCurrentBreakSeconds(0);
      setBreakStartMs(null);
      setIsOnBreak(false);
      setAccumulatedBreakSeconds(nextDailyBreakSeconds);
      setIsClockedIn(false);
      setCurrentAttendance(null);
      setElapsedSeconds(0);

      const resolvedBranchId =
        targetBranch?.id || targetShift?.branch?.id || user?.branch?.id;
      let clockOutEventTriggered = false;
      const triggerClockOutEvent = () => {
        if (clockOutEventTriggered) return;
        clockOutEventTriggered = true;
        setLastClockOutEvent({
          timestamp: Date.now(),
          branchId: resolvedBranchId,
          shiftId: targetShiftId || null,
        });
      };

      if ('isOffline' in result && result.isOffline) {
        AppAlert.alert(
          'Clock-Out Saved Offline',
          'Clock-out has been recorded locally in the offline queue and will sync automatically.',
          [{ text: 'OK', onPress: triggerClockOutEvent }],
          { cancelable: true, onDismiss: triggerClockOutEvent }
        );
      } else {
        const checkoutRecord: Partial<AttendanceRecord> =
          'data' in result ? (result.data as Partial<AttendanceRecord>) : (result as AttendanceRecord);
        const breakMins = checkoutRecord?.break_minutes ?? 0;
        const breakSummary = breakMins > 0 ? ` Break time recorded: ${breakMins}m.` : '';
        if (checkoutRecord?.status === 'absent') {
          AppAlert.alert(
            'Marked Absent',
            `Checked out 3 times during ${targetShift?.name || 'this shift'}. Shift marked absent; you cannot check in again.${breakSummary}`,
            [{ text: 'OK', onPress: triggerClockOutEvent }],
            { cancelable: true, onDismiss: triggerClockOutEvent }
          );
        } else {
          AppAlert.alert(
            'Shift Concluded',
            `Successfully clocked out of ${targetShift?.name || 'shift'}.${breakSummary}`,
            [{ text: 'OK', onPress: triggerClockOutEvent }],
            { cancelable: true, onDismiss: triggerClockOutEvent }
          );
        }
      }

      await loadShiftData();
      notifyMobileAttendanceEvent();
    } catch (err: any) {
      setSwipeResetCounter((c) => c + 1);
      AppAlert.alert(
        'Check-Out Failed',
        err?.message || 'Unable to complete check-out.'
      );
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleOutReasonBreak = async () => {
    setShowOutReasonModal(false);
    setSwipeResetCounter((c) => c + 1);
    if (!isOnBreak) {
      await startBreakAction();
    } else {
      await endBreakAction();
    }
  };

  const handleOutReasonCheckOut = async () => {
    setShowOutReasonModal(false);
    await performCheckOut();
  };

  const formatTimer = (totalSeconds: number): string => {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  };

  const submitCheckIn = async (
    loc: LocationSnapshot,
    targetShift: Shift | undefined,
    targetShiftId: string,
    options?: { checkInPhotoUrl?: string | null; livenessVerified?: boolean }
  ) => {
    const requestId = generateRequestId();
    const result = await api.checkIn({
      shift_id: targetShiftId,
      lat: loc.lat,
      lng: loc.lng,
      accuracy_m: loc.accuracy_m,
      device_time: loc.device_time,
      method: 'gps',
      request_id: requestId,
      check_in_photo_url: options?.checkInPhotoUrl ?? null,
      liveness_verified: options?.livenessVerified ?? false,
    });

    const recordData: any =
      'data' in result ? (result.data as Partial<AttendanceRecord>) : result;

    const fullRecord = {
      ...recordData,
      device_time: recordData.device_time || loc.device_time,
      check_in_at:
        recordData.device_time ||
        recordData.check_in_time ||
        recordData.check_in_at ||
        loc.device_time,
      shift: recordData.shift || targetShift,
    };

    const nowMs = Date.now();
    await authStorage.setDutyStartTime(nowMs);
    setElapsedSeconds(0);
    setCurrentAttendance(fullRecord);
    setIsClockedIn(true);

    if ('isOffline' in result && result.isOffline) {
      setIsAttendancePending(true);
      AppAlert.alert(
        'Clock-In Saved Offline',
        'Offline. Check-in saved locally and will sync automatically when online.'
      );
    } else {
      setIsAttendancePending(false);
      AppAlert.alert('Shift Started', `Clocked into ${targetShift?.name || 'shift'} successfully.`);
      loadShiftData();
      notifyMobileAttendanceEvent();
    }
  };

  const handleLivenessCancel = () => {
    if (isActionLoading) return;
    setPendingLivenessCheckIn(null);
    setSwipeResetCounter((c) => c + 1);
  };

  const handleLivenessVerified = async (photoUri: string) => {
    if (!pendingLivenessCheckIn) return;
    const { loc, targetShift, targetShiftId } = pendingLivenessCheckIn;
    setIsActionLoading(true);
    try {
      let checkInPhotoUrl: string | null = null;
      try {
        checkInPhotoUrl = await uploadCheckInPhoto(photoUri);
      } catch (uploadErr: any) {
        if (!uploadErr?.isNetworkError) {
          throw uploadErr;
        }
      }

      await submitCheckIn(loc, targetShift, targetShiftId, {
        checkInPhotoUrl,
        livenessVerified: true,
      });
      setPendingLivenessCheckIn(null);
    } catch (err: any) {
      setPendingLivenessCheckIn(null);
      setSwipeResetCounter((c) => c + 1);
      AppAlert.alert(
        'Check-In Failed',
        err?.message || 'Unable to complete verified check-in.'
      );
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleClockToggle = async () => {
    if (isActionLoading) return;

    if (!isViewingToday && !isClockedIn) {
      AppAlert.alert('Cannot Clock In', 'Check-in is only available for today.');
      return;
    }

    const targetShift = activeShift || (currentAttendance as any)?.shift;
    const targetShiftId = targetShift?.id || currentAttendance?.shift_id;

    if (!isClockedIn && !targetShift) {
      AppAlert.alert('No Shift Assigned', 'You do not currently have a shift assigned to clock in.');
      return;
    }

    if (!isClockedIn && isBeforeShiftStart) {
      AppAlert.alert(
        'Early Check-In Restricted',
        `You cannot check in before your shift starts at ${targetShift?.start_time}.`
      );
      return;
    }

    if (!isClockedIn && isAfterShiftEnd) {
      AppAlert.alert(
        'Shift Ended',
        `Your shift ended at ${targetShift?.end_time}. Check-in is closed.`
      );
      return;
    }

    if (isClockedIn && !targetShiftId) {
      AppAlert.alert('Attendance Error', 'No active shift identifier found to clock out.');
      return;
    }

    if (isClockedIn) {
      setShowOutReasonModal(true);
      return;
    }

    setIsActionLoading(true);

    try {
      const loc = await locationService.getCurrentPosition({ requireStrictAccuracy: true });
      setLocationSnapshot(loc);
      setLocationError(null);
      setLocationErrorType(null);

      const targetBranch: Branch | undefined =
        targetShift?.branch ||
        (user?.branch ? { ...user.branch, is_active: user.branch.is_active ?? true } : undefined);

      if (targetBranch) {
        const geofence = locationService.checkGeofence(loc, targetBranch);
        setGeofenceResult(geofence);

        if (!geofence.isWithinGeofence && targetShift?.check_type === 'gps') {
          const msg =
            geofence.errorMessage ||
            `You are ${geofence.distanceMeters} m from ${targetBranch.name}, allowed ${targetBranch.radius_m} m`;
          AppAlert.alert('Geofence Boundary Violation', msg);
          setIsActionLoading(false);
          return;
        }
      }

      if (!isClockedIn) {
        // Quarantined plugin hook: open live camera blink verification before check-in
        if (LIVENESS_CHECKIN_PLUGIN.enabled) {
          setPendingLivenessCheckIn({
            loc,
            targetShift,
            targetShiftId: targetShiftId!,
          });
          return;
        }

        await submitCheckIn(loc, targetShift, targetShiftId!);
      }
    } catch (err: any) {
      const is409 =
        err.status === 409 ||
        err.code === 'ACTIVE_SHIFT_EXISTS' ||
        (typeof err.message === 'string' &&
          err.message.toLowerCase().includes('already has an active checked-in shift'));

      if (is409) {
        try {
          const active = await api.getCurrentAttendance();
          if (active) {
            const rawDeviceMoment =
              active.device_time ||
              active.created_at ||
              active.server_time ||
              active.check_in_time ||
              active.check_in_at;

            const normalizedActive = {
              ...active,
              device_time: rawDeviceMoment,
              check_in_at: rawDeviceMoment,
            };
            setCurrentAttendance(normalizedActive);
            setIsClockedIn(true);
            if (active.shift) {
              setActiveShift(active.shift);
            }

            const nowEpoch = Date.now();
            const stored = await authStorage.getDutyStartTime();
            if (!stored) {
              const parsed = rawDeviceMoment ? new Date(rawDeviceMoment).getTime() : nowEpoch;
              await authStorage.setDutyStartTime(parsed > nowEpoch ? nowEpoch : parsed);
            }

            const activeTz = resolveBranchTimeZone(active, activeShiftRef.current, userRef.current?.branch);
            const timeStr = active.check_in_at
              ? formatTimeInZone(active.check_in_at, activeTz)
              : 'earlier';
            AppAlert.alert(
              'Already Checked In',
              `Already checked in since ${timeStr}. Check out when your shift ends.`
            );
            return;
          }
        } catch {
          setIsClockedIn(true);
          AppAlert.alert(
            'Already Checked In',
            'Already checked in. You can check out when ready.'
          );
          return;
        }
      }

      if (err instanceof LocationServiceError) {
        setLocationError(err.message);
        setLocationErrorType(err.type);
        if (err.type === 'PERMISSION_DENIED') {
          AppAlert.alert('Location Permission Denied', err.message, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Open Settings', onPress: () => locationService.openSettings() },
          ]);
        } else if (err.type === 'SERVICES_DISABLED') {
          AppAlert.alert('Location Turned Off', err.message, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Open Settings', onPress: () => locationService.openSettings() },
          ]);
        } else if (err.type === 'POOR_ACCURACY') {
          AppAlert.alert('Weak GPS Signal', err.message);
        } else {
          AppAlert.alert('Location Error', err.message);
        }
      } else {
        const errorMsg = err.message || 'Operation failed. Please try again.';
        AppAlert.alert('Attendance Error', errorMsg);
      }
    } finally {
      setIsActionLoading(false);
    }
  };

  const branch = activeShift?.branch || user?.branch;
  const checkInTimestamp =
    currentAttendance?.device_time ||
    (currentAttendance as any)?.created_at ||
    currentAttendance?.server_time ||
    currentAttendance?.check_in_time ||
    currentAttendance?.check_in_at;

  // Compute attendance metrics for selected date & current month (in branch timezone)
  const selectedDayRecords = useMemo(() => {
    return attendanceHistory.filter((rec) => {
      return getRecordBranchDate(rec, user?.branch) === selectedDate;
    });
  }, [attendanceHistory, selectedDate, user?.branch]);

  const selectedDayAttendance = selectedDayRecords[0];
  const selectedDayTz = useMemo(
    () => resolveBranchTimeZone(selectedDayAttendance, activeShift, user?.branch),
    [selectedDayAttendance, activeShift, user?.branch]
  );

  const selectedDayTotalBreakSeconds = useMemo(() => {
    if (selectedDayRecords.length === 0) return null;
    let maxDaily: number | null = null;
    let sumPerRecord = 0;
    for (const rec of selectedDayRecords) {
      if (typeof rec.daily_break_seconds === 'number') {
        maxDaily = maxDaily === null ? rec.daily_break_seconds : Math.max(maxDaily, rec.daily_break_seconds);
      }
      sumPerRecord +=
        typeof rec.break_seconds === 'number'
          ? rec.break_seconds
          : (rec.break_minutes ?? 0) * 60;
    }
    return maxDaily !== null ? Math.max(maxDaily, sumPerRecord) : sumPerRecord;
  }, [selectedDayRecords]);

  const monthPrefix = todayStr.slice(0, 7);
  const totalWorkingDaysThisMonth = useMemo(() => {
    const days = new Set<string>();
    for (const rec of attendanceHistory) {
      if (rec.status === 'absent') continue;
      const dayKey = getRecordBranchDate(rec, user?.branch) || '';
      if (dayKey.startsWith(monthPrefix)) {
        days.add(dayKey);
      }
    }
    if (isClockedIn && !days.has(todayStr)) {
      days.add(todayStr);
    }
    return days.size;
  }, [attendanceHistory, monthPrefix, isClockedIn, todayStr, user?.branch]);

  const isViewingToday = selectedDate === todayStr;

  const checkInDisplay = isViewingToday && isClockedIn
    ? formatBranchTime(checkInTimestamp, activeBranchTz)
    : selectedDayAttendance?.check_in_at
      ? formatBranchTime(selectedDayAttendance.check_in_at, selectedDayTz)
      : '--:--';

  const checkInSub = isViewingToday && isClockedIn
    ? isAttendancePending
      ? 'Pending Sync'
      : 'Checked In'
    : selectedDayAttendance
      ? selectedDayAttendance.status === 'late'
        ? 'Late Arrival'
        : 'On Time'
      : activeShift
        ? `Starts ${formatWallClockWithZone(activeShift.start_time, activeBranchTz, selectedDate)}`
        : 'Not Checked In';

  const checkOutDisplay = isViewingToday && isClockedIn
    ? formatTimer(elapsedSeconds)
    : selectedDayAttendance?.check_out_at
      ? formatBranchTime(selectedDayAttendance.check_out_at, selectedDayTz)
      : '--:--';

  const checkOutSub = isViewingToday && isClockedIn
    ? isOnBreak
      ? 'Paused on Break'
      : 'Live Duty Timer'
    : selectedDayAttendance?.check_out_at
      ? 'Go Home'
      : activeShift
        ? `Ends ${formatWallClockWithZone(activeShift.end_time, activeBranchTz, selectedDate)}`
        : 'Awaiting Shift';

  const totalBreakSeconds = isClockedIn
    ? accumulatedBreakSeconds + (isOnBreak ? currentBreakSeconds : 0)
    : (selectedDayTotalBreakSeconds ?? accumulatedBreakSeconds);
  const pastBreakSeconds =
    selectedDayTotalBreakSeconds ??
    (selectedDayAttendance?.lunch_deduction ??
      activeShift?.lunch_deduction_minutes ??
      0) *
      60;
  const breakDisplay = isViewingToday
    ? formatTimer(totalBreakSeconds)
    : formatTimer(pastBreakSeconds);
  const activeAllowedBreakMinutes =
    currentAttendance?.allowed_break_minutes ??
    user?.break_minutes ??
    null;
  const isActiveBreakExceeded =
    isClockedIn &&
    activeAllowedBreakMinutes !== null &&
    activeAllowedBreakMinutes >= 0 &&
    totalBreakSeconds > activeAllowedBreakMinutes * 60;

  // Schedule a background notification when break will exceed allowed limit
  useEffect(() => {
    let cancelled = false;

    const clearScheduled = async () => {
      if (scheduledBreakNotifRef.current) {
        const prevId = scheduledBreakNotifRef.current.id;
        scheduledBreakNotifRef.current = null;
        await notificationMonitor.cancelBreakExceededReminder(prevId).catch(() => {});
      }
    };

    if (
      !isClockedIn ||
      !isOnBreak ||
      breakStartMs === null ||
      activeAllowedBreakMinutes === null ||
      activeAllowedBreakMinutes < 0 ||
      !user?.id
    ) {
      clearScheduled();
      return;
    }

    const remainingSec =
      activeAllowedBreakMinutes * 60 - accumulatedBreakSeconds;
    const fireAtMs = breakStartMs + remainingSec * 1000 + 3000;
    const delaySeconds = Math.ceil((fireAtMs - Date.now()) / 1000);

    if (delaySeconds <= 0) {
      clearScheduled();
      return;
    }

    const schedule = async () => {
      await clearScheduled();
      if (cancelled) return;
      const id = await notificationMonitor.scheduleBreakExceededReminder(
        user.id,
        delaySeconds,
        activeAllowedBreakMinutes
      );
      if (cancelled) {
        if (id) {
          await notificationMonitor.cancelBreakExceededReminder(id).catch(() => {});
        }
        return;
      }
      if (id) {
        scheduledBreakNotifRef.current = { id, fireAtMs };
      }
    };

    schedule().catch(() => {});

    return () => {
      cancelled = true;
      clearScheduled();
    };
  }, [
    isClockedIn,
    isOnBreak,
    breakStartMs,
    accumulatedBreakSeconds,
    activeAllowedBreakMinutes,
    user?.id,
  ]);

  // Notify & show dismissible alert when break time exceeds allowed limit
  useEffect(() => {
    if (!isClockedIn || !isActiveBreakExceeded || activeAllowedBreakMinutes === null) {
      if (!isClockedIn || !isActiveBreakExceeded) {
        hasNotifiedBreakExceededRef.current = false;
      }
      return;
    }

    if (hasNotifiedBreakExceededRef.current) {
      return;
    }

    hasNotifiedBreakExceededRef.current = true;

    const usedMins = Math.floor(totalBreakSeconds / 60);
    const overMins = Math.max(
      1,
      Math.ceil((totalBreakSeconds - activeAllowedBreakMinutes * 60) / 60)
    );
    const message = `You have used ${usedMins}m of break time (${overMins}m over your ${activeAllowedBreakMinutes}m limit).`;

    let skipLocalPush = false;
    if (scheduledBreakNotifRef.current) {
      const { id, fireAtMs } = scheduledBreakNotifRef.current;
      scheduledBreakNotifRef.current = null;
      if (Date.now() >= fireAtMs) {
        skipLocalPush = true;
      } else {
        notificationMonitor.cancelBreakExceededReminder(id).catch(() => {});
      }
    }

    if (user?.id) {
      notificationMonitor
        .notifyBreakExceeded(
          user.id,
          usedMins,
          overMins,
          activeAllowedBreakMinutes,
          { skipLocalPush }
        )
        .catch(() => {});
    }

    AppAlert.alert(
      'Break Time Exceeded',
      message,
      [{ text: 'OK' }],
      { cancelable: true }
    );
  }, [
    isClockedIn,
    isActiveBreakExceeded,
    activeAllowedBreakMinutes,
    totalBreakSeconds,
    user?.id,
  ]);
  const breakSub = isViewingToday
    ? isOnBreak
      ? 'On Break • Tap to Stop'
      : totalBreakSeconds > 0
        ? isClockedIn
          ? 'Calculated • Tap to Resume'
          : 'Total Break Recorded'
        : isClockedIn
          ? 'Tap to Start Break'
          : 'Check In First'
    : selectedDayAttendance?.break_seconds !== undefined
      ? 'Break Recorded'
      : 'Lunch Deduction';

  const selectedDateLabel = useMemo(() => {
    if (isViewingToday) return 'Today Attendance Log';
    return formatPlainDate(selectedDate, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  }, [selectedDate, isViewingToday]);

  const recentActivityItems = useMemo(() => {
    const activityLimit = isUnfolded ? 10 : 3;
    const items: Array<{
      id: string;
      title: string;
      subtitle: string;
      time: string;
      status: string;
      isRed: boolean;
      icon: 'login' | 'check-circle-outline' | 'timer-sand' | 'silverware-fork-knife';
      breakDetail?: string;
    }> = [];

    if (isClockedIn && (isOnBreak || totalBreakSeconds > 0)) {
      const breakStartLabel =
        isOnBreak && breakStartMs !== null
          ? `Started ${formatBranchTime(new Date(breakStartMs).toISOString(), activeBranchTz)}`
          : activeShift?.name || branch?.name || 'Active Duty';
      items.push({
        id: 'live-break',
        title: 'Break Time',
        subtitle: breakStartLabel,
        time: formatTimer(totalBreakSeconds),
        status: isOnBreak ? 'On Break' : 'Recorded',
        isRed: isOnBreak,
        icon: isOnBreak ? 'timer-sand' : 'silverware-fork-knife',
      });
    }

    if (isClockedIn && checkInTimestamp) {
      items.push({
        id: 'live-checkin',
        title: 'Check In',
        subtitle: activeShift?.name || branch?.name || 'Active Duty',
        time: formatBranchTime(checkInTimestamp, activeBranchTz),
        status: isAttendancePending ? 'Pending' : 'On Duty',
        isRed: true,
        icon: 'login',
      });
    }

    for (const rec of attendanceHistory.slice(0, activityLimit + 1)) {
      if (isClockedIn && rec.id === currentAttendance?.id) continue;
      const recTz = resolveBranchTimeZone(rec, activeShift, user?.branch);
      const recBreakSeconds =
        typeof rec.break_seconds === 'number'
          ? rec.break_seconds
          : (rec.break_minutes ?? rec.lunch_deducted_minutes ?? rec.lunch_deduction ?? 0) * 60;
      items.push({
        id: rec.id,
        title: rec.check_out_at ? 'Shift Completed' : 'Check In',
        subtitle: rec.shift?.name || branch?.name || 'Guard Shift',
        time: formatBranchTime(rec.check_out_at || rec.check_in_at || rec.device_time, recTz),
        status: rec.status.replace('_', ' '),
        isRed: rec.status === 'late' || rec.status === 'absent',
        icon: rec.check_out_at ? 'check-circle-outline' : 'login',
        breakDetail: `Break: ${formatTimer(recBreakSeconds)}`,
      });
    }

    return items.slice(0, activityLimit);
  }, [
    isUnfolded,
    isClockedIn,
    isOnBreak,
    totalBreakSeconds,
    breakStartMs,
    checkInTimestamp,
    activeShift,
    activeBranchTz,
    branch?.name,
    user?.branch,
    isAttendancePending,
    attendanceHistory,
    currentAttendance?.id,
  ]);

  return (
    <View style={styles.root}>
      {/* Black Curved Header with Red Wave & Highlighted Logo Badge */}
      <View style={[styles.headerOuter, { paddingTop: insets.top + 6 }]}>
        <StatusBar style="light" />

        {/* Right Red Wave Arc (behind the profile button) */}
        <View pointerEvents="none" style={styles.rightRedWaveArc} />

        {/* Header Content Row */}
        <View style={[styles.topHeader, { paddingHorizontal: horizontalPadding }]}>
          {/* Brand Logo & Company Title + Tagline */}
          <View style={styles.brandGroup}>
            <View style={styles.logoFrame}>
              <View pointerEvents="none" style={styles.logoAmbientGlow} />
              <Image
                source={require('../../assets/rsg-logo.png')}
                style={styles.logoImage}
                resizeMode="contain"
              />
            </View>
            <View style={styles.brandTextCol}>
              <Text style={styles.companyName} numberOfLines={1}>
                Region Security Guarding
              </Text>
              <Text style={styles.taglineText} numberOfLines={1}>
                Safe. Secure. Together.
              </Text>
            </View>
          </View>

          {/* Right Header Actions: Offline Sync Badge + Glowing Red Profile Button */}
          <View style={styles.headerActions}>
            {pendingCount > 0 && (
              <Pressable
                onPress={() => navigation.navigate('More')}
                style={({ pressed }) => [
                  styles.syncPill,
                  pressed && styles.iconBtnPressed,
                ]}
              >
                <MaterialCommunityIcons
                  name={isSyncing ? 'cloud-sync' : 'cloud-alert'}
                  size={15}
                  color={theme.colors.warning}
                />
                <Text style={styles.syncPillText}>{pendingCount}</Text>
              </Pressable>
            )}

            {/* QR Code Scanner Button near profile button */}
            <Pressable
              onPress={() => navigation.navigate('Patrol')}
              accessibilityRole="button"
              accessibilityLabel="Scan QR patrol checkpoint"
              style={({ pressed }) => [
                styles.qrIconButton,
                pressed && styles.iconBtnPressed,
              ]}
            >
              <MaterialCommunityIcons
                name="qrcode-scan"
                size={22}
                color={theme.colors.surface}
              />
            </Pressable>

            <Pressable
              onPress={() => navigation.navigate('More')}
              accessibilityRole="button"
              accessibilityLabel="Open officer profile"
              style={({ pressed }) => [
                styles.profileIconButton,
                pressed && styles.profileIconButtonPressed,
              ]}
            >
              <MaterialCommunityIcons
                name="account"
                size={24}
                color={theme.colors.textOnPrimary}
              />
            </Pressable>
          </View>
        </View>
      </View>

      {(() => {
        const leftPaneContent = (
          <>
              {/* Scrollable Date Strip with Return-to-Today Edge Arrows */}
              <View style={styles.dateStripRow}>
                <ScrollView
                  ref={dateScrollRef}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  scrollEventThrottle={16}
                  style={styles.dateScrollView}
                  contentContainerStyle={styles.dateScrollContent}
                  onLayout={(e) => {
                    setDateStripWidth(e.nativeEvent.layout.width);
                  }}
                  onScroll={(e) => {
                    setDateStripScrollX(e.nativeEvent.contentOffset.x);
                  }}
                  onContentSizeChange={() => {
                    if (!hasInitialScrolledDateStripRef.current) {
                      hasInitialScrolledDateStripRef.current = true;
                      const x = Math.max(0, INITIAL_VISIBLE_DATE_INDEX * DATE_STRIP_STEP);
                      dateScrollRef.current?.scrollTo({ x, animated: false });
                      setDateStripScrollX(x);
                    }
                  }}
                >
                  {dateStrip.map((d) => {
                    const isSelected = d.iso === selectedDate;
                    return (
                      <Pressable
                        key={d.iso}
                        onPress={() => setSelectedDate(d.iso)}
                        style={({ pressed }) => [
                          styles.datePill,
                          isSelected && styles.datePillSelected,
                          pressed && styles.datePillPressed,
                        ]}
                      >
                        {({ pressed }) => {
                          const isActive = isSelected || pressed;
                          return (
                            <>
                              <Text
                                style={[
                                  styles.dateNum,
                                  isActive && styles.dateNumActive,
                                ]}
                              >
                                {d.dayNum}
                              </Text>
                              <Text
                                style={[
                                  styles.dateWeekday,
                                  isActive && styles.dateWeekdayActive,
                                ]}
                              >
                                {d.weekday}
                              </Text>
                            </>
                          );
                        }}
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {isTodayOffLeft && (
                  <Pressable
                    onPress={scrollToToday}
                    accessibilityRole="button"
                    accessibilityLabel="Scroll left to today"
                    style={({ pressed }) => [
                      styles.dateArrowBtn,
                      styles.dateArrowLeft,
                      pressed && styles.datePillPressed,
                    ]}
                  >
                    {({ pressed }) => (
                      <MaterialCommunityIcons
                        name="chevron-left"
                        size={28}
                        color={
                          pressed
                            ? theme.colors.dateStripActiveText
                            : theme.colors.dateStripDefaultText
                        }
                      />
                    )}
                  </Pressable>
                )}

                {isTodayOffRight && (
                  <Pressable
                    onPress={scrollToToday}
                    accessibilityRole="button"
                    accessibilityLabel="Scroll right to today"
                    style={({ pressed }) => [
                      styles.dateArrowBtn,
                      styles.dateArrowRight,
                      pressed && styles.datePillPressed,
                    ]}
                  >
                    {({ pressed }) => (
                      <MaterialCommunityIcons
                        name="chevron-right"
                        size={28}
                        color={
                          pressed
                            ? theme.colors.dateStripActiveText
                            : theme.colors.dateStripDefaultText
                        }
                      />
                    )}
                  </Pressable>
                )}
              </View>

              {/* Offline Queue Warning Banner */}
              {pendingCount > 0 && (
                <Pressable
                  style={({ pressed }) => [
                    styles.offlineBanner,
                    pressed && styles.offlineBannerPressed,
                  ]}
                  onPress={() => navigation.navigate('More')}
                >
                  <MaterialCommunityIcons
                    name="cloud-sync-outline"
                    size={20}
                    color={theme.colors.warning}
                  />
                  <Text style={styles.offlineBannerText}>
                    {pendingCount} offline {pendingCount === 1 ? 'action' : 'actions'} pending sync. Tap to view.
                  </Text>
                  {isSyncing && <Badge label="Syncing" variant="warning" />}
                </Pressable>
              )}

              {/* Real Server Error Banner */}
              {serverError && (
                <Card style={styles.errorCard}>
                  <View style={styles.errorHeaderRow}>
                    <MaterialCommunityIcons name="alert-circle" size={20} color={theme.colors.danger} />
                    <Text style={styles.errorCardTitle}>Server Error</Text>
                  </View>
                  <Text style={styles.errorCardText}>{serverError}</Text>
                  <Button
                    title="Refresh"
                    variant="primary"
                    size="sm"
                    onPress={onRefresh}
                    style={{ marginTop: 10, alignSelf: 'flex-start' }}
                  />
                </Card>
              )}

              {/* Today Attendance Header */}
              <View style={styles.sectionHeaderRow}>
                <Text
                  style={styles.sectionTitle}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                >
                  {selectedDateLabel}
                </Text>
                {welfareCheckPlugin.enabled && (
                  <View style={styles.welfareBadgeSlot}>
                    <WelfareCountdownBadge
                      isClockedIn={isClockedIn}
                      activeShift={activeShift}
                      currentAttendance={currentAttendance}
                    />
                  </View>
                )}
              </View>
              {showBranchTimeNote && (
                <View style={styles.branchTimeNoteRow}>
                  <MaterialCommunityIcons
                    name="clock-outline"
                    size={13}
                    color={theme.colors.textMuted}
                  />
                  <Text style={styles.branchTimeNoteText}>
                    Branch time: {branchCurrentTimeStr}
                  </Text>
                </View>
              )}

              {/* 2x2 Attendance Metric Grid (matches uploaded UI kit) */}
              <View style={styles.metricsGrid}>
                {/* Check In Card (display only) */}
                <View style={styles.metricCard}>
                  <View style={styles.metricTopRow}>
                    <View style={[styles.metricIconBox, styles.metricIconRed]}>
                      <MaterialCommunityIcons
                        name="login"
                        size={17}
                        color={theme.colors.primary}
                      />
                    </View>
                    <Text style={styles.metricLabel}>Check In</Text>
                  </View>
                  <Text style={styles.metricValue} numberOfLines={1}>
                    {checkInDisplay}
                  </Text>
                  <Text style={styles.metricSub} numberOfLines={1}>
                    {checkInSub}
                  </Text>
                </View>

                {/* Check Out / Live Timer Card (display only) */}
                <View style={styles.metricCard}>
                  <View style={styles.metricTopRow}>
                    <View style={[styles.metricIconBox, styles.metricIconInk]}>
                      <MaterialCommunityIcons
                        name="logout"
                        size={17}
                        color={theme.colors.ink}
                      />
                    </View>
                    <Text style={styles.metricLabel}>Check Out</Text>
                  </View>
                  <Text
                    style={[
                      styles.metricValue,
                      isViewingToday && isClockedIn && styles.metricValueLive,
                    ]}
                    numberOfLines={1}
                  >
                    {checkOutDisplay}
                  </Text>
                  <Text style={styles.metricSub} numberOfLines={1}>
                    {checkOutSub}
                  </Text>
                </View>

                {/* Break Time Calculator Button */}
                <Pressable
                  onPress={handleBreakToggle}
                  disabled={!isViewingToday}
                  accessibilityRole="button"
                  accessibilityLabel={isOnBreak ? 'Stop break time calculator' : 'Start break time calculator'}
                  style={({ pressed }) => [
                    styles.metricCard,
                    styles.breakButtonCard,
                    isOnBreak && styles.breakButtonBlack,
                    pressed && styles.breakButtonBlack,
                    pressed && isOnBreak && styles.breakButtonPressedActive,
                    !isViewingToday && styles.breakButtonDisabled,
                  ]}
                >
                  {({ pressed }) => {
                    const isBlackState = isOnBreak || pressed;
                    return (
                      <>
                        <View style={styles.breakButtonTopRow}>
                          <View style={styles.metricTopRowCompact}>
                            <View
                              style={[
                                styles.metricIconBox,
                                isBlackState ? styles.breakIconBoxBlack : styles.metricIconRed,
                              ]}
                            >
                              <MaterialCommunityIcons
                                name={isOnBreak ? 'timer-sand' : 'silverware-fork-knife'}
                                size={16}
                                color={isBlackState ? theme.colors.textOnInk : theme.colors.primary}
                              />
                            </View>
                            <Text
                              style={[
                                styles.metricLabel,
                                isBlackState && styles.breakTextOnBlack,
                              ]}
                            >
                              Break Time
                            </Text>
                          </View>
                          {isViewingToday && (
                            <View
                              style={[
                                styles.breakActionPill,
                                isOnBreak && styles.breakActionPillActive,
                                pressed && !isOnBreak && styles.breakActionPillPressed,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.breakActionPillText,
                                  isBlackState && styles.breakActionPillTextActive,
                                ]}
                              >
                                {isOnBreak ? 'STOP' : 'START'}
                              </Text>
                            </View>
                          )}
                        </View>
                        <Text
                          style={[
                            styles.metricValue,
                            isBlackState && styles.breakTextOnBlack,
                          ]}
                          numberOfLines={1}
                        >
                          {breakDisplay}
                        </Text>
                        <Text
                          style={[
                            styles.metricSub,
                            isBlackState && styles.breakSubOnBlack,
                          ]}
                          numberOfLines={1}
                        >
                          {breakSub}
                        </Text>
                      </>
                    );
                  }}
                </Pressable>

                {/* Total Days Card */}
                <Pressable
                  onPress={() => navigation.navigate('Insights')}
                  style={({ pressed }) => [
                    styles.metricCard,
                    pressed && styles.metricCardPressed,
                  ]}
                >
                  {({ pressed }) => (
                    <>
                      <View style={styles.metricTopRow}>
                        <View
                          style={[
                            styles.metricIconBox,
                            pressed ? styles.metricIconBoxPressed : styles.metricIconInk,
                          ]}
                        >
                          <MaterialCommunityIcons
                            name="calendar-check-outline"
                            size={17}
                            color={pressed ? theme.colors.textOnPrimary : theme.colors.ink}
                          />
                        </View>
                        <Text style={styles.metricLabel}>Total Days</Text>
                      </View>
                      <Text style={styles.metricValue} numberOfLines={1}>
                        {totalWorkingDaysThisMonth}
                      </Text>
                      <Text style={styles.metricSub} numberOfLines={1}>
                        Working Days
                      </Text>
                    </>
                  )}
                </Pressable>
              </View>

              {/* Inline to Check In / Clock Out directly below Break Time & Total Days */}
              <View style={styles.inlineSwipeSection}>
                <SwipeButton
                  title={
                    !isViewingToday
                      ? 'Check-In Only Available Today'
                      : isClockedIn
                        ? 'Swipe to Clock Out'
                        : !activeShift
                          ? 'No Shift Assigned'
                          : isBeforeShiftStart
                            ? `Enable at ${formatWallClockWithZone(activeShift.start_time, activeBranchTz, todayStr)}`
                            : isAfterShiftEnd
                              ? 'Shift Ended'
                              : 'Swipe to Check In'
                  }
                  loadingTitle={isClockedIn ? 'Clocking Out...' : 'Checking In...'}
                  onSwipeSuccess={handleClockToggle}
                  variant={isClockedIn ? 'danger' : 'primary'}
                  disabled={
                    (!isViewingToday || !activeShift || isBeforeShiftStart || isAfterShiftEnd) &&
                    !isClockedIn
                  }
                  isLoading={isActionLoading}
                  resetKey={`${isClockedIn ? 'clocked-in' : 'clocked-out'}-${swipeResetCounter}-${selectedDate}`}
                  onSwipeStart={() => setIsSwiping(true)}
                  onSwipeEnd={() => setIsSwiping(false)}
                />
                <Text style={styles.swipeHint}>
                  {!isViewingToday
                    ? `Switch to today's date (${todayStr}) to check in or out`
                    : isClockedIn
                      ? 'Swipe right to end shift'
                      : !activeShift
                        ? 'No shift on your rota today'
                        : isBeforeShiftStart
                          ? `Early check-in is restricted. Check-in opens at ${formatWallClockWithZone(activeShift.start_time, activeBranchTz, todayStr)}`
                          : isAfterShiftEnd
                            ? `Shift ended at ${formatWallClockWithZone(activeShift.end_time, activeBranchTz, todayStr)}. Check-in is closed.`
                            : 'Swipe right to check in'}
                </Text>
              </View>
              {/* Animated Active Shift & GPS Geofence Status Card */}
              {activeShift ? (
                <ShiftGpsCard
                  shift={activeShift}
                  branch={branch}
                  isClockedIn={isClockedIn}
                  locationSnapshot={locationSnapshot}
                  geofenceResult={geofenceResult}
                  locationError={locationError}
                  locationErrorType={locationErrorType}
                  isRefreshingGps={isRefreshingGps}
                  onRefreshGps={refreshLocation}
                  onOpenLocationSettings={() => locationService.openSettings()}
                />
              ) : !serverError ? (
                <Card style={styles.shiftCard}>
                  <View style={styles.shiftHeaderRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.shiftTitle}>No shift assigned</Text>
                      <Text style={styles.shiftSub}>
                        No shifts assigned today.
                      </Text>
                    </View>
                    <Button title="Refresh" variant="primary" size="sm" onPress={onRefresh} />
                  </View>
                </Card>
              ) : null}

              {/* Plugin Home Screen Widgets (e.g. Welfare Safety Checks, Handover, Incidents, SOS) */}
              {getPluginHomeWidgets().map((Widget, idx) => (
                <Widget
                  key={idx}
                  isClockedIn={isClockedIn}
                  activeShift={activeShift}
                  currentAttendance={currentAttendance}
                  lastClockOutEvent={lastClockOutEvent}
                />
              ))}
            </>
          );

          const rightPaneContent = (
            <>
              {/* Your Activity Section (matches uploaded UI kit) */}
              <View style={styles.activityHeaderRow}>
                <Text style={styles.sectionTitle}>Your Activity</Text>
                <Pressable
                  onPress={() => navigation.navigate('Insights')}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  {({ pressed }) => (
                    <Text
                      style={[
                        styles.viewAllText,
                        pressed && styles.viewAllTextPressed,
                      ]}
                    >
                      View All
                    </Text>
                  )}
                </Pressable>
              </View>

              {recentActivityItems.length === 0 ? (
                <Card style={styles.activityEmptyCard}>
                  <View style={styles.activityRow}>
                    <View style={styles.activityIconInk}>
                      <MaterialCommunityIcons
                        name="shield-check-outline"
                        size={18}
                        color={theme.colors.ink}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.activityTitle}>Ready for Duty</Text>
                      <Text style={styles.activitySub}>
                        Swipe below to punch in at your assigned branch
                      </Text>
                    </View>
                    <Text style={styles.activityTime}>
                      {activeShift
                        ? formatWallClockWithZone(activeShift.start_time, activeBranchTz, todayStr)
                        : '--:--'}
                    </Text>
                  </View>
                </Card>
              ) : (
                recentActivityItems.map((act) => (
                  <Card key={act.id} style={styles.activityCard}>
                    <View style={styles.activityRow}>
                      <View style={act.isRed ? styles.activityIconRed : styles.activityIconInk}>
                        <MaterialCommunityIcons
                          name={act.icon}
                          size={18}
                          color={act.isRed ? theme.colors.primary : theme.colors.ink}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.activityTitle}>{act.title}</Text>
                        <Text style={styles.activitySub} numberOfLines={1}>
                          {act.subtitle}
                        </Text>
                        {act.breakDetail ? (
                          <View style={styles.activityBreakRow}>
                            <MaterialCommunityIcons
                              name="silverware-fork-knife"
                              size={12}
                              color={theme.colors.textDim}
                            />
                            <Text style={styles.activityBreakText} numberOfLines={1}>
                              {act.breakDetail}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <View style={styles.activityRight}>
                        <Text style={styles.activityTime}>{act.time}</Text>
                        <Text style={styles.activityStatus}>{act.status}</Text>
                      </View>
                    </View>
                  </Card>
                ))
              )}
            </>
          );

          if (isUnfolded) {
            return (
              <View
                style={[
                  styles.splitContainer,
                  {
                    paddingHorizontal: Math.max(0, horizontalPadding - 4),
                    gap: Math.max(0, paneGap - 8),
                  },
                ]}
              >
                <ScrollView
                  style={styles.splitLeftPane}
                  scrollEnabled={!isSwiping}
                  contentContainerStyle={[
                    styles.splitPaneScrollContent,
                    { paddingBottom: bottomTabClearance },
                  ]}
                  showsVerticalScrollIndicator={false}
                  refreshControl={
                    <RefreshControl
                      refreshing={refreshing}
                      onRefresh={onRefresh}
                      tintColor={theme.colors.primary}
                      colors={[theme.colors.primary]}
                    />
                  }
                >
                  {leftPaneContent}
                </ScrollView>
                <ScrollView
                  style={styles.splitRightPane}
                  contentContainerStyle={[
                    styles.splitPaneScrollContent,
                    { paddingBottom: bottomTabClearance },
                  ]}
                  showsVerticalScrollIndicator={false}
                  refreshControl={
                    <RefreshControl
                      refreshing={refreshing}
                      onRefresh={onRefresh}
                      tintColor={theme.colors.primary}
                      colors={[theme.colors.primary]}
                    />
                  }
                >
                  {rightPaneContent}
                </ScrollView>
              </View>
            );
          }

          return (
            <ScrollView
              scrollEnabled={!isSwiping}
              contentContainerStyle={[
                styles.scrollContent,
                { paddingHorizontal: horizontalPadding, paddingBottom: bottomTabClearance },
              ]}
              showsVerticalScrollIndicator={false}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={onRefresh}
                  tintColor={theme.colors.primary}
                  colors={[theme.colors.primary]}
                />
              }
            >
              {leftPaneContent}
              {rightPaneContent}
            </ScrollView>
          );
        })()}

      {LIVENESS_CHECKIN_PLUGIN.enabled && (
        <LivenessCameraModal
          visible={Boolean(pendingLivenessCheckIn)}
          shiftName={pendingLivenessCheckIn?.targetShift?.name}
          branchName={
            pendingLivenessCheckIn?.targetShift?.branch?.name || branch?.name
          }
          latitude={pendingLivenessCheckIn?.loc?.lat}
          longitude={pendingLivenessCheckIn?.loc?.lng}
          accuracyMeters={pendingLivenessCheckIn?.loc?.accuracy_m}
          isSubmitting={isActionLoading}
          onCancel={handleLivenessCancel}
          onVerified={handleLivenessVerified}
        />
      )}

      {/* Out Reason Prompt Modal: Break vs Check Out */}
      <Modal
        visible={showOutReasonModal}
        transparent
        animationType="fade"
        onRequestClose={handleOutReasonCheckOut}
      >
        <Pressable style={styles.outModalOverlay} onPress={handleOutReasonCheckOut}>
          <Pressable style={styles.outModalCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.outModalIconWrap}>
              <MaterialCommunityIcons
                name="exit-run"
                size={26}
                color={theme.colors.primary}
              />
            </View>
            <Text style={styles.outModalTitle}>Reason for Going Out</Text>
            <Text style={styles.outModalSubtitle}>
              {isOnBreak
                ? 'You are currently on a break. Would you like to resume duty or check out for the day?'
                : 'Are you going out for a break or checking out to end your shift?'}
            </Text>

            <Pressable
              onPress={handleOutReasonBreak}
              style={({ pressed }) => [
                styles.outModalBtn,
                styles.outModalBreakBtn,
                pressed && styles.outModalBtnPressed,
              ]}
            >
              <MaterialCommunityIcons
                name={isOnBreak ? 'play-circle-outline' : 'coffee-outline'}
                size={20}
                color={theme.colors.ink}
              />
              <View style={styles.outModalBtnTextWrap}>
                <Text style={styles.outModalBreakBtnTitle}>
                  {isOnBreak ? 'Resume Duty (End Break)' : 'Out for Break'}
                </Text>
                <Text style={styles.outModalBreakBtnSub}>
                  {isOnBreak
                    ? 'Stop break timer and continue your shift'
                    : 'Starts break timer while keeping shift active'}
                </Text>
              </View>
            </Pressable>

            <Pressable
              onPress={handleOutReasonCheckOut}
              style={({ pressed }) => [
                styles.outModalBtn,
                styles.outModalCheckOutBtn,
                pressed && styles.outModalBtnPressed,
              ]}
            >
              <MaterialCommunityIcons
                name="logout"
                size={20}
                color={theme.colors.textOnPrimary}
              />
              <View style={styles.outModalBtnTextWrap}>
                <Text style={styles.outModalCheckOutBtnTitle}>
                  Check Out (End Shift)
                </Text>
                <Text style={styles.outModalCheckOutBtnSub}>
                  Conclude shift & calculate hours and break time
                </Text>
              </View>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  headerOuter: {
    backgroundColor: theme.colors.homeHeaderBackground,
    overflow: 'hidden',
    position: 'relative',
    borderBottomLeftRadius: 36,
    borderBottomRightRadius: 20,
    paddingBottom: theme.spacing.base + 2,
    marginBottom: theme.spacing.md,
    shadowColor: theme.colors.shadow,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.30,
    shadowRadius: 16,
    elevation: 10,
  },
  rightRedWaveArc: {
    position: 'absolute',
    right: -24,
    bottom: -18,
    width: 145,
    height: 72,
    borderTopLeftRadius: 60,
    borderBottomRightRadius: 36,
    backgroundColor: theme.colors.homeHeaderRedAccent,
    opacity: 0.95,
    transform: [{ rotate: '-8deg' }],
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.base,
    paddingTop: theme.spacing.xs,
    position: 'relative',
    zIndex: 2,
  },
  brandGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginRight: theme.spacing.sm,
  },
  logoFrame: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: theme.colors.homeHeaderLogoBg,
    padding: 3,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: theme.colors.homeHeaderLogoBorder,
    shadowColor: theme.colors.homeHeaderLogoBg,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 5,
  },
  logoAmbientGlow: {
    position: 'absolute',
    top: -4,
    left: -4,
    right: -4,
    bottom: -4,
    borderRadius: 16,
    backgroundColor: theme.colors.homeHeaderLogoGlow,
  },
  logoImage: {
    width: 34,
    height: 34,
  },
  brandTextCol: {
    flex: 1,
  },
  companyName: {
    fontSize: 16.5,
    fontWeight: '800',
    color: theme.colors.homeHeaderTitle,
    letterSpacing: -0.2,
  },
  taglineText: {
    fontSize: 11.5,
    fontWeight: '500',
    color: theme.colors.homeHeaderSubtitle,
    marginTop: 2,
    letterSpacing: 0.1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  syncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    height: 34,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.warningBg,
    borderWidth: 1,
    borderColor: theme.colors.warningBorder,
  },
  syncPillText: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '800',
    color: theme.colors.warning,
  },
  qrIconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: theme.colors.ink,
    borderWidth: 2,
    borderColor: theme.colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  profileIconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: theme.colors.homeHeaderBackground,
    borderWidth: 2,
    borderColor: theme.colors.homeHeaderRedAccent,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: theme.colors.homeHeaderRedAccent,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.85,
    shadowRadius: 10,
    elevation: 8,
  },
  profileIconButtonPressed: {
    transform: [{ scale: 0.94 }],
    opacity: 0.9,
  },
  iconBtnPressed: {
    opacity: 0.8,
  },
  scrollContent: {
    paddingHorizontal: theme.spacing.base,
    paddingBottom: 110,
  },
  splitContainer: {
    flex: 1,
    flexDirection: 'row',
  },
  splitPaneScrollContent: {
    paddingHorizontal: 4,
    paddingTop: 2,
  },
  splitLeftPane: {
    flex: 0.52,
    minWidth: 0,
  },
  splitRightPane: {
    flex: 0.48,
    minWidth: 0,
  },
  dateStripRow: {
    position: 'relative',
    marginTop: -6,
    marginBottom: theme.spacing.lg - 6,
  },
  dateScrollView: {
    zIndex: 1,
    elevation: 1,
  },
  dateScrollContent: {
    paddingHorizontal: 2,
    paddingVertical: 10,
    gap: DATE_CARD_GAP,
    alignItems: 'center',
  },
  dateArrowBtn: {
    position: 'absolute',
    top: 10,
    width: DATE_CARD_WIDTH,
    height: DATE_CARD_HEIGHT,
    borderRadius: theme.borderRadius.lg,
    backgroundColor: theme.colors.dateStripDefaultBg,
    borderWidth: 1,
    borderColor: theme.colors.dateStripDefaultBorder,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
    shadowColor: theme.colors.black,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 12,
    elevation: 16,
  },
  dateArrowLeft: {
    left: 0,
  },
  dateArrowRight: {
    right: 0,
  },
  datePill: {
    width: DATE_CARD_WIDTH,
    height: DATE_CARD_HEIGHT,
    borderRadius: theme.borderRadius.lg,
    backgroundColor: theme.colors.dateStripDefaultBg,
    borderWidth: 1,
    borderColor: theme.colors.dateStripDefaultBorder,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: theme.colors.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.26,
    shadowRadius: 8,
    elevation: 4,
  },
  datePillSelected: {
    backgroundColor: theme.colors.dateStripActiveBg,
    borderColor: theme.colors.dateStripActiveBorder,
    shadowColor: theme.colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.42,
    shadowRadius: 10,
    elevation: 6,
  },
  datePillPressed: {
    backgroundColor: theme.colors.dateStripActiveBg,
    borderColor: theme.colors.dateStripActiveBorder,
    transform: [{ scale: 0.96 }],
  },
  dateNum: {
    fontSize: theme.typography.fontSizes.md,
    fontWeight: '800',
    color: theme.colors.dateStripDefaultText,
  },
  dateNumActive: {
    color: theme.colors.dateStripActiveText,
  },
  dateWeekday: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '600',
    color: theme.colors.dateStripDefaultWeekday,
    marginTop: 2,
  },
  dateWeekdayActive: {
    color: theme.colors.dateStripActiveWeekday,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.warningBg,
    borderColor: theme.colors.warningBorder,
    borderWidth: 1,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.base,
    gap: theme.spacing.sm,
    shadowColor: theme.colors.shadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.10,
    shadowRadius: 8,
    elevation: 3,
  },
  offlineBannerPressed: {
    opacity: 0.8,
  },
  offlineBannerText: {
    flex: 1,
    color: theme.colors.warning,
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '600',
  },
  errorCard: {
    backgroundColor: theme.colors.dangerBg,
    borderColor: theme.colors.dangerBorder,
    borderWidth: 1,
    marginBottom: theme.spacing.base,
  },
  errorHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  errorCardTitle: {
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '700',
    color: theme.colors.danger,
  },
  errorCardText: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.ink,
    lineHeight: 18,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: theme.spacing.sm,
    marginBottom: theme.spacing.md,
  },
  sectionTitle: {
    flex: 1,
    fontSize: theme.typography.fontSizes.md,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  welfareBadgeSlot: {
    flexShrink: 0,
  },
  branchTimeNoteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: -theme.spacing.xs,
    marginBottom: theme.spacing.sm,
  },
  branchTimeNoteText: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: theme.spacing.md,
    marginBottom: theme.spacing.base,
  },
  metricCard: {
    width: '48.2%',
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.md,
    shadowColor: theme.colors.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 5,
  },
  metricCardPressed: {
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.backgroundDarker,
  },
  metricTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    marginBottom: theme.spacing.sm,
  },
  metricIconBox: {
    width: 30,
    height: 30,
    borderRadius: theme.borderRadius.sm,
    justifyContent: 'center',
    alignItems: 'center',
  },
  metricIconRed: {
    backgroundColor: theme.colors.primaryMuted,
  },
  metricIconInk: {
    backgroundColor: theme.colors.inkMuted,
  },
  metricIconBoxPressed: {
    backgroundColor: theme.colors.ink,
  },
  metricLabel: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  metricValue: {
    fontSize: theme.typography.fontSizes.lg,
    fontWeight: '800',
    color: theme.colors.ink,
    fontVariant: ['tabular-nums'],
  },
  metricValueLive: {
    color: theme.colors.primary,
  },
  metricSub: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textDim,
    marginTop: 3,
  },
  breakButtonCard: {
    borderColor: theme.colors.inkBorder,
  },
  breakButtonBlack: {
    backgroundColor: theme.colors.black,
    borderColor: theme.colors.black,
  },
  breakButtonPressedActive: {
    opacity: 0.9,
  },
  breakButtonDisabled: {
    opacity: 0.7,
  },
  breakButtonTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    marginBottom: theme.spacing.sm,
  },
  metricTopRowCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  breakIconBoxBlack: {
    backgroundColor: theme.colors.inkHover,
  },
  breakActionPill: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.inkMuted,
    borderWidth: 1,
    borderColor: theme.colors.inkBorder,
  },
  breakActionPillActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  breakActionPillPressed: {
    backgroundColor: theme.colors.inkHover,
    borderColor: theme.colors.inkHover,
  },
  breakActionPillText: {
    fontSize: 9,
    fontWeight: '800',
    color: theme.colors.ink,
    letterSpacing: 0.4,
  },
  breakActionPillTextActive: {
    color: theme.colors.textOnPrimary,
  },
  breakTextOnBlack: {
    color: theme.colors.textOnInk,
  },
  breakSubOnBlack: {
    color: theme.colors.textOnInk,
    opacity: 0.78,
  },
  shiftCard: {
    marginBottom: theme.spacing.base,
    padding: theme.spacing.md,
  },
  shiftHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  shiftTitle: {
    fontSize: theme.typography.fontSizes.base,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  shiftSub: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  activityHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing.sm,
  },
  viewAllText: {
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  viewAllTextPressed: {
    color: theme.colors.ink,
  },
  activityEmptyCard: {
    padding: theme.spacing.md,
  },
  activityCard: {
    padding: theme.spacing.md,
    marginBottom: theme.spacing.sm,
  },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  activityIconRed: {
    width: 38,
    height: 38,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.primaryMuted,
    justifyContent: 'center',
    alignItems: 'center',
  },
  activityIconInk: {
    width: 38,
    height: 38,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.inkMuted,
    justifyContent: 'center',
    alignItems: 'center',
  },
  activityTitle: {
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  activitySub: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  activityBreakRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 3,
  },
  activityBreakText: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textDim,
    fontWeight: '600',
  },
  activityRight: {
    alignItems: 'flex-end',
  },
  activityTime: {
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  activityStatus: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textDim,
    textTransform: 'capitalize',
    marginTop: 2,
  },
  inlineSwipeSection: {
    marginBottom: theme.spacing.lg,
  },
  swipeHint: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textDim,
    textAlign: 'center',
    marginTop: theme.spacing.sm,
  },
  outModalOverlay: {
    flex: 1,
    backgroundColor: theme.colors.overlayDark,
    justifyContent: 'center',
    alignItems: 'center',
    padding: theme.spacing.lg,
  },
  outModalCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: theme.colors.surface,
    borderRadius: 20,
    padding: theme.spacing.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  outModalIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: theme.colors.primaryMuted,
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'center',
    marginBottom: theme.spacing.sm,
  },
  outModalTitle: {
    fontSize: theme.typography.fontSizes.lg,
    fontWeight: '800',
    color: theme.colors.ink,
    textAlign: 'center',
    marginBottom: theme.spacing.xs,
  },
  outModalSubtitle: {
    fontSize: theme.typography.fontSizes.sm,
    color: theme.colors.textMuted,
    textAlign: 'center',
    marginBottom: theme.spacing.lg,
    lineHeight: 20,
  },
  outModalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: theme.spacing.md,
    borderRadius: 14,
    marginBottom: theme.spacing.sm,
    gap: 12,
  },
  outModalBtnPressed: {
    opacity: 0.85,
  },
  outModalBreakBtn: {
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  outModalCheckOutBtn: {
    backgroundColor: theme.colors.primary,
  },
  outModalBtnTextWrap: {
    flex: 1,
  },
  outModalBreakBtnTitle: {
    fontSize: theme.typography.fontSizes.md,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  outModalBreakBtnSub: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  outModalCheckOutBtnTitle: {
    fontSize: theme.typography.fontSizes.md,
    fontWeight: '700',
    color: theme.colors.textOnPrimary,
  },
  outModalCheckOutBtnSub: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textOnPrimary,
    opacity: 0.85,
    marginTop: 2,
  },
});
