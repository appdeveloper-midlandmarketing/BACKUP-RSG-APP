import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { isRateLimited } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { theme } from '../../theme';
import { payrollMobileApi, isForbiddenPayrollError, formatPayrollApiError } from './api';
import {
  emitPayrollDataChanged,
  registerPayrollNavigator,
  subscribePayrollDataChanged,
} from './navigationBridge';
import { payrollStorage } from './storage';
import { payrollSyncManager } from './syncManager';
import type {
  GuardDailyPayView,
  GuardLivePayrollResponse,
  PayPeriodChipStatus,
  PendingPayQueryItem,
} from './types';
import {
  addDaysYmd,
  computeLiveShiftMetrics,
  formatDateTimeCompact,
  formatDurationHms,
  formatHoursFromMinutes,
  formatMoneyPence,
  formatTimeOnly,
  formatWeekRange,
  getDayChipMeta,
  getMondayOfWeekYmd,
  getTodayYmd,
} from './utils';
import { resolveBranchTimeZone } from '../../utils/timezone';

interface PayrollHomeCardProps {
  isClockedIn?: boolean;
  activeShift?: any;
  lastClockOutEvent?: { timestamp: number; branchId?: string; shiftId?: string | null } | null;
}

const LIVE_SYNC_FALLBACK_MS = 15_000;

export const PayrollHomeCard: React.FC<PayrollHomeCardProps> = ({
  isClockedIn,
  activeShift: parentActiveShift,
  lastClockOutEvent,
}) => {
  const navigation = useNavigation<any>();
  const { user, isAuthenticated } = useAuth();
  const userId = user?.id || '';

  const [hideAmounts, setHideAmounts] = useState(false);
  const [liveData, setLiveData] = useState<GuardLivePayrollResponse | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [weekTotalPence, setWeekTotalPence] = useState<number | null>(null);
  const [hasPendingReview, setHasPendingReview] = useState(false);
  const [weekChip, setWeekChip] = useState<PayPeriodChipStatus>('PROVISIONAL');
  const [currency, setCurrency] = useState('GBP');
  const [newRepliesCount, setNewRepliesCount] = useState(0);
  const [pendingQueue, setPendingQueue] = useState<PendingPayQueryItem[]>([]);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [forbiddenMsg, setForbiddenMsg] = useState<string | null>(null);
  const [isOfflineCache, setIsOfflineCache] = useState(false);
  const inFlightRef = useRef(false);

  const branchTz = useMemo(
    () =>
      resolveBranchTimeZone(
        liveData?.active_shift,
        liveData?.timezone,
        parentActiveShift,
        user?.branch
      ),
    [liveData?.active_shift, liveData?.timezone, parentActiveShift, user?.branch]
  );
  const todayYmd = liveData?.today || getTodayYmd(branchTz);
  const mondayYmd = getMondayOfWeekYmd(todayYmd);
  const sundayYmd = addDaysYmd(mondayYmd, 6);

  useEffect(() => {
    registerPayrollNavigator((screenName, params) => {
      navigation.navigate(screenName, params);
    });
  }, [navigation]);

  const computeWeekFromDays = (days: GuardDailyPayView[]) => {
    let total = 0;
    let pendingRev = false;
    let allApprovedOrLocked = days.length > 0;
    let hasLocked = false;
    for (const d of days) {
      if (d.is_pending_review || d.status_chip === 'PENDING_REVIEW') {
        pendingRev = true;
      }
      if (d.amount_pence !== null) total += d.amount_pence;
      if (d.status === 'LOCKED') hasLocked = true;
      if (d.status !== 'APPROVED' && d.status !== 'LOCKED') {
        allApprovedOrLocked = false;
      }
    }
    const chip: PayPeriodChipStatus = pendingRev
      ? 'PENDING_REVIEW'
      : allApprovedOrLocked
      ? hasLocked
        ? 'LOCKED'
        : 'APPROVED'
      : 'PROVISIONAL';
    return { total: pendingRev ? null : total, pendingRev, chip };
  };

  const refreshCard = useCallback(async () => {
    if (!isAuthenticated || !userId || inFlightRef.current || isRateLimited()) return;
    inFlightRef.current = true;

    try {
      const [hiddenPref, cachedDays, cachedPeriods, cachedTickets, seenMap] = await Promise.all([
        payrollStorage.getHideAmounts(userId),
        payrollStorage.getCachedDaysRange(userId, mondayYmd, sundayYmd),
        payrollStorage.getCachedPeriods(userId),
        payrollStorage.getCachedTickets(userId),
        payrollStorage.getSeenReplyMap(userId),
      ]);
      setHideAmounts(hiddenPref);

      if (cachedDays) {
        const calc = computeWeekFromDays(cachedDays.days);
        setWeekTotalPence(calc.total);
        setHasPendingReview(calc.pendingRev);
        setWeekChip(calc.chip);
        setCurrency(cachedDays.currency || 'GBP');
        setLastUpdated(cachedDays.cached_at);
      } else if (cachedPeriods) {
        const match = cachedPeriods.periods.find((p) => p.start_date === mondayYmd);
        if (match) {
          setWeekTotalPence(match.weekly_total_pence);
          setHasPendingReview(match.has_pending_review);
          setWeekChip(match.status_chip);
        }
        setLastUpdated(cachedPeriods.cached_at);
      }

      if (cachedTickets) {
        const unseen = cachedTickets.tickets.filter(
          (t) =>
            (t.last_reply_role === 'admin' || t.status === 'ANSWERED' || t.status === 'RESOLVED') &&
            (!seenMap[t.id] ||
              new Date(t.last_reply_at || t.updated_at).getTime() > new Date(seenMap[t.id]).getTime())
        ).length;
        setNewRepliesCount(unseen);
      }

      const [liveRes, daysRes, ticketsRes] = await Promise.all([
        payrollMobileApi.getMyLivePayroll(),
        payrollMobileApi.getMyDays(mondayYmd, sundayYmd),
        payrollMobileApi.listMyTickets(),
      ]);

      await Promise.all([
        payrollStorage.cacheDaysRange(userId, mondayYmd, sundayYmd, daysRes),
        payrollStorage.cacheTickets(userId, ticketsRes),
      ]);

      const serverMs = new Date(liveRes.server_time).getTime();
      if (!Number.isNaN(serverMs)) {
        setClockOffsetMs(serverMs - Date.now());
      }
      setLiveData(liveRes);
      setNowMs(Date.now());

      const calc = computeWeekFromDays(daysRes.days);
      setWeekTotalPence(calc.total);
      setHasPendingReview(calc.pendingRev);
      setWeekChip(calc.chip);
      setCurrency(liveRes.currency || daysRes.currency || 'GBP');
      setLastUpdated(new Date().toISOString());
      setIsOfflineCache(false);
      setForbiddenMsg(null);

      const latestSeen = await payrollStorage.getSeenReplyMap(userId);
      const unseen = ticketsRes.filter(
        (t) =>
          (t.last_reply_role === 'admin' || t.status === 'ANSWERED' || t.status === 'RESOLVED') &&
          (!latestSeen[t.id] ||
            new Date(t.last_reply_at || t.updated_at).getTime() >
              new Date(latestSeen[t.id]).getTime())
      ).length;
      setNewRepliesCount(unseen);
    } catch (err) {
      if (isForbiddenPayrollError(err)) {
        setForbiddenMsg(formatPayrollApiError(err, 'Access restricted.'));
      } else {
        setIsOfflineCache(true);
      }
    } finally {
      inFlightRef.current = false;
    }
  }, [isAuthenticated, userId, mondayYmd, sundayYmd]);

  useEffect(() => {
    if (!userId || !isAuthenticated) return;
    payrollSyncManager.start(userId);
    const unsubQueue = payrollSyncManager.subscribe((items) => setPendingQueue(items));
    const unsubData = subscribePayrollDataChanged(() => {
      refreshCard().catch(() => {});
    });
    refreshCard().catch(() => {});

    const syncTimer = setInterval(() => {
      if (!AppState.currentState || AppState.currentState === 'active') {
        refreshCard().catch(() => {});
      }
    }, LIVE_SYNC_FALLBACK_MS);

    return () => {
      clearInterval(syncTimer);
      unsubQueue();
      unsubData();
    };
  }, [userId, isAuthenticated, refreshCard]);

  // Immediately re-sync when parent HomeScreen attendance state flips
  useEffect(() => {
    if (!userId || !isAuthenticated) return;
    refreshCard().catch(() => {});
  }, [isClockedIn, lastClockOutEvent?.timestamp, userId, isAuthenticated, refreshCard]);

  // 1-second local live salary tick only while shift is active
  const hasActiveShift = Boolean(liveData?.active_shift);
  useEffect(() => {
    if (!hasActiveShift) return;
    setNowMs(Date.now());
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [hasActiveShift]);

  const liveMetrics = useMemo(() => {
    if (!liveData?.active_shift) return null;
    return computeLiveShiftMetrics(liveData.active_shift, nowMs, clockOffsetMs);
  }, [liveData?.active_shift, nowMs, clockOffsetMs]);

  const togglePrivacy = async () => {
    if (!userId) return;
    const next = !hideAmounts;
    setHideAmounts(next);
    await payrollStorage.setHideAmounts(userId, next);
    emitPayrollDataChanged();
  };

  const chipMeta = getDayChipMeta(weekChip);
  const currentRate = liveData?.current_rate;
  const activeShift = liveData?.active_shift ?? null;
  const todayCompleted = liveData?.today_completed ?? null;
  const todayCompletedChip = todayCompleted
    ? getDayChipMeta(todayCompleted.status_chip)
    : null;

  return (
    <Card style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.iconCircle}>
          <MaterialCommunityIcons name="cash-multiple" size={24} color={theme.colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <View style={styles.titleRow}>
            <Text style={styles.title}>Live Pay & Earnings</Text>
            <View
              style={[
                styles.chip,
                { backgroundColor: chipMeta.bgColor, borderColor: chipMeta.borderColor },
              ]}
            >
              <Text style={[styles.chipText, { color: chipMeta.textColor }]}>
                {chipMeta.label}
              </Text>
            </View>
          </View>
          <Text style={styles.subtitle}>{formatWeekRange(mondayYmd, sundayYmd)}</Text>
        </View>
        <Pressable
          onPress={togglePrivacy}
          hitSlop={10}
          style={styles.eyeBtn}
          accessibilityRole="button"
          accessibilityLabel={hideAmounts ? 'Show pay amounts' : 'Hide pay amounts'}
        >
          <MaterialCommunityIcons
            name={hideAmounts ? 'eye-off-outline' : 'eye-outline'}
            size={20}
            color={theme.colors.textMuted}
          />
        </Pressable>
      </View>

      {forbiddenMsg ? (
        <View style={styles.noticeBox}>
          <Text style={styles.noticeText}>{forbiddenMsg}</Text>
        </View>
      ) : (
        <>
          {/* Assigned Hourly Rate Row */}
          {currentRate && (
            <View style={styles.rateStrip}>
              <View style={styles.rateLeft}>
                <MaterialCommunityIcons
                  name="cash-clock"
                  size={16}
                  color={currentRate.has_rate ? theme.colors.success : theme.colors.warning}
                />
                <Text style={styles.rateLabel}>Hourly Pay Rate</Text>
              </View>
              {currentRate.has_rate && currentRate.hourly_rate_pence !== null ? (
                <Text style={styles.rateValue}>
                  {formatMoneyPence(currentRate.hourly_rate_pence, hideAmounts, currency)}/hr
                </Text>
              ) : (
                <Text style={styles.ratePending}>Pending admin rate</Text>
              )}
            </View>
          )}

          {/* Live Active Shift Salary Counter */}
          {activeShift && liveMetrics && (
            <View style={styles.liveBox}>
              <View style={styles.liveHeaderRow}>
                <View style={styles.liveBadge}>
                  <View
                    style={[
                      styles.liveDot,
                      {
                        backgroundColor: activeShift.is_on_break
                          ? theme.colors.warning
                          : theme.colors.success,
                      },
                    ]}
                  />
                  <Text style={styles.liveBadgeText}>
                    {activeShift.is_on_break ? 'ON BREAK · PAUSED' : 'LIVE SHIFT SALARY'}
                  </Text>
                </View>
                <Text style={styles.liveTimer}>
                  {formatDurationHms(liveMetrics.netWorkedSeconds)}
                </Text>
              </View>

              <View style={styles.liveMainRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.liveShiftName} numberOfLines={1}>
                    {activeShift.shift_name || 'Active Shift'}
                    {activeShift.branch_name ? ` · ${activeShift.branch_name}` : ''}
                  </Text>
                  <Text style={styles.liveSubtext}>
                    {activeShift.check_in_at
                      ? `In ${formatTimeOnly(
                          activeShift.check_in_at,
                          resolveBranchTimeZone(activeShift, branchTz)
                        )} · `
                      : ''}
                    {activeShift.has_rate && activeShift.hourly_rate_pence !== null
                      ? `Tracking live at ${formatMoneyPence(
                          activeShift.hourly_rate_pence,
                          hideAmounts,
                          currency
                        )}/hr`
                      : 'Hourly rate not assigned yet'}
                  </Text>
                </View>
                <Text style={styles.liveAmount}>
                  {activeShift.has_rate
                    ? formatMoneyPence(liveMetrics.liveGrossPence ?? 0, hideAmounts, currency)
                    : '—'}
                </Text>
              </View>
            </View>
          )}

          {/* Today's Completed Daily Payroll (auto-generated on shift check-out) */}
          {todayCompleted && todayCompletedChip && (
            <Pressable
              style={styles.completedBox}
              onPress={() => navigation.navigate('MyPay')}
              accessibilityRole="button"
              accessibilityLabel="View today's completed daily payroll"
            >
              <View style={styles.completedHeader}>
                <View style={styles.completedTitleRow}>
                  <MaterialCommunityIcons
                    name="check-decagram"
                    size={16}
                    color={theme.colors.success}
                  />
                  <Text style={styles.completedTitle}>Today&apos;s Completed Payroll</Text>
                </View>
                <View
                  style={[
                    styles.chip,
                    {
                      backgroundColor: todayCompletedChip.bgColor,
                      borderColor: todayCompletedChip.borderColor,
                    },
                  ]}
                >
                  <Text style={[styles.chipText, { color: todayCompletedChip.textColor }]}>
                    {todayCompletedChip.label}
                  </Text>
                </View>
              </View>

              <View style={styles.completedBody}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.completedMeta}>
                    Paid time: {formatHoursFromMinutes(todayCompleted.total_paid_minutes)}
                    {todayCompleted.overtime_minutes > 0
                      ? ` (incl. ${formatHoursFromMinutes(todayCompleted.overtime_minutes)} OT)`
                      : ''}
                  </Text>
                  {todayCompleted.hourly_rate_pence !== null && (
                    <Text style={styles.completedSub}>
                      Rate: {formatMoneyPence(todayCompleted.hourly_rate_pence, hideAmounts, currency)}/hr
                    </Text>
                  )}
                </View>
                <Text style={styles.completedAmount}>
                  {todayCompleted.is_pending_review
                    ? hideAmounts
                      ? '£••••'
                      : 'Pending'
                    : formatMoneyPence(todayCompleted.total_gross_pence ?? 0, hideAmounts, currency)}
                </Text>
              </View>
            </Pressable>
          )}

          {/* Weekly Total Summary */}
          <View style={styles.amountRow}>
            <View>
              <Text style={styles.amountLabel}>This week so far</Text>
              <Text style={styles.amountValue}>
                {hasPendingReview
                  ? hideAmounts
                    ? '£••••'
                    : 'Pending review'
                  : formatMoneyPence(weekTotalPence ?? 0, hideAmounts, currency)}
              </Text>
            </View>
            {isOfflineCache && lastUpdated && (
              <Text style={styles.cacheText}>
                Last updated {formatDateTimeCompact(lastUpdated, branchTz)}
              </Text>
            )}
          </View>
        </>
      )}

      {newRepliesCount > 0 && (
        <Pressable
          style={styles.badgeBanner}
          onPress={() => navigation.navigate('MyPayQueries')}
          accessibilityRole="button"
          accessibilityLabel="View pay queries with new replies"
        >
          <MaterialCommunityIcons name="message-badge" size={16} color={theme.colors.primary} />
          <Text style={styles.badgeBannerText}>
            {newRepliesCount} pay quer{newRepliesCount === 1 ? 'y has' : 'ies have'} a new reply
          </Text>
          <MaterialCommunityIcons name="chevron-right" size={16} color={theme.colors.primary} />
        </Pressable>
      )}

      {pendingQueue.length > 0 && (
        <Pressable
          style={styles.pendingBanner}
          onPress={() => navigation.navigate('MyPayQueries')}
          accessibilityRole="button"
        >
          <MaterialCommunityIcons
            name="cloud-upload-outline"
            size={16}
            color={theme.colors.warning}
          />
          <Text style={styles.pendingText}>
            {pendingQueue.length} pay quer{pendingQueue.length === 1 ? 'y' : 'ies'} pending upload
          </Text>
          <MaterialCommunityIcons name="chevron-right" size={16} color={theme.colors.warning} />
        </Pressable>
      )}

      <View style={styles.actionRow}>
        <View style={{ flex: 1 }}>
          <Button
            title="Open My Pay"
            variant="primary"
            size="md"
            onPress={() => navigation.navigate('MyPay')}
            leftIcon={
              <MaterialCommunityIcons
                name="wallet-outline"
                size={18}
                color={theme.colors.textOnPrimary}
                style={{ marginRight: 6 }}
              />
            }
          />
        </View>
        <View style={{ flex: 0.9 }}>
          <Button
            title={newRepliesCount > 0 ? `Queries (${newRepliesCount})` : 'My Queries'}
            variant="secondary"
            size="md"
            onPress={() => navigation.navigate('MyPayQueries')}
          />
        </View>
      </View>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: {
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: theme.colors.primaryMuted,
    borderWidth: 1,
    borderColor: theme.colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.colors.text,
  },
  subtitle: {
    fontSize: 12.5,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  eyeBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  rateStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  rateLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rateLabel: {
    fontSize: 12.5,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  rateValue: {
    fontSize: 14,
    fontWeight: '800',
    color: theme.colors.text,
    fontVariant: ['tabular-nums'],
  },
  ratePending: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.warning,
  },
  liveBox: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: theme.colors.primaryMuted,
    borderWidth: 1,
    borderColor: theme.colors.primaryBorder,
    gap: 8,
  },
  liveHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  liveBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.4,
    color: theme.colors.text,
  },
  liveTimer: {
    fontSize: 12.5,
    fontWeight: '800',
    color: theme.colors.text,
    fontVariant: ['tabular-nums'],
  },
  liveMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  liveShiftName: {
    fontSize: 13.5,
    fontWeight: '700',
    color: theme.colors.text,
  },
  liveSubtext: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  liveAmount: {
    fontSize: 22,
    fontWeight: '900',
    color: theme.colors.text,
    fontVariant: ['tabular-nums'],
  },
  completedBox: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: theme.colors.successBg,
    borderWidth: 1,
    borderColor: theme.colors.successBorder,
    gap: 6,
  },
  completedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  completedTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  completedTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: theme.colors.text,
  },
  completedBody: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  completedMeta: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.text,
  },
  completedSub: {
    fontSize: 11.5,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  completedAmount: {
    fontSize: 20,
    fontWeight: '900',
    color: theme.colors.success,
    fontVariant: ['tabular-nums'],
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  amountLabel: {
    fontSize: 12,
    color: theme.colors.textMuted,
    fontWeight: '600',
  },
  amountValue: {
    fontSize: 22,
    fontWeight: '900',
    color: theme.colors.text,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  cacheText: {
    fontSize: 11,
    color: theme.colors.textDim,
  },
  noticeBox: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: theme.colors.dangerBg,
    borderWidth: 1,
    borderColor: theme.colors.dangerBorder,
  },
  noticeText: {
    fontSize: 12.5,
    color: theme.colors.danger,
    fontWeight: '600',
  },
  badgeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: theme.colors.primaryMuted,
    borderWidth: 1,
    borderColor: theme.colors.primaryBorder,
  },
  badgeBannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  pendingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: theme.colors.warningBg,
    borderWidth: 1,
    borderColor: theme.colors.warningBorder,
  },
  pendingText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.warning,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
