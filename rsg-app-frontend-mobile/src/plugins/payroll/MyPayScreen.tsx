import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { Header } from '../../components/common/Header';
import { useAuth } from '../../context/AuthContext';
import { theme } from '../../theme';
import { formatPayrollApiError, isForbiddenPayrollError, payrollMobileApi } from './api';
import { emitPayrollDataChanged, subscribePayrollDataChanged } from './navigationBridge';
import { PayrollListSkeleton } from './PayrollSkeleton';
import { payrollStorage } from './storage';
import { payrollSyncManager } from './syncManager';
import type {
  GuardDailyPayView,
  GuardLivePayrollResponse,
  GuardPeriodDetailResponse,
  PayPeriodChipStatus,
  PendingPayQueryItem,
} from './types';
import {
  addDaysYmd,
  computeLiveShiftMetrics,
  deriveDayDisplayStatus,
  enumerateWeekDates,
  formatDateTimeCompact,
  formatDurationHms,
  formatHoursFromMinutes,
  formatMoneyPence,
  formatShortDayDate,
  formatTimeOnly,
  formatWeekRange,
  getDayChipMeta,
  getDayRowTitle,
  getMondayOfWeekYmd,
  getTodayYmd,
} from './utils';
import { resolveBranchTimeZone } from '../../utils/timezone';

export const MyPayScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const userId = user?.id || '';
  const insets = useSafeAreaInsets();

  const [liveData, setLiveData] = useState<GuardLivePayrollResponse | null>(null);
  const branchTz = useMemo(
    () => resolveBranchTimeZone(liveData?.active_shift, liveData?.timezone, user?.branch),
    [liveData?.active_shift, liveData?.timezone, user?.branch]
  );
  const currentMondayYmd = useMemo(
    () => getMondayOfWeekYmd(liveData?.today || getTodayYmd(branchTz)),
    [liveData?.today, branchTz]
  );
  const [selectedMonday, setSelectedMonday] = useState(currentMondayYmd);
  const selectedSunday = useMemo(() => addDaysYmd(selectedMonday, 6), [selectedMonday]);

  const [hideAmounts, setHideAmounts] = useState(false);
  const [currency, setCurrency] = useState('GBP');
  const [detail, setDetail] = useState<GuardPeriodDetailResponse | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [usingCache, setUsingCache] = useState(false);
  const [unseenReplies, setUnseenReplies] = useState(0);
  const [pendingQueue, setPendingQueue] = useState<PendingPayQueryItem[]>([]);

  const buildEmptyOrDaysWeek = useCallback(
    (daysList: GuardDailyPayView[]): GuardPeriodDetailResponse => {
      const dayMap = new Map<string, GuardDailyPayView>();
      for (const d of daysList) dayMap.set(d.work_date, d);

      const weekDates = enumerateWeekDates(selectedMonday);
      let hasPending = false;
      let totalPaidMinutes = 0;
      let weeklyTotal = 0;
      let matchedPeriodId: string | null = null;
      let allApproved = daysList.length > 0;
      let hasLocked = false;

      const builtDays: GuardDailyPayView[] = weekDates.map((d) => {
        const found = dayMap.get(d);
        if (found) {
          if (found.period_id) matchedPeriodId = found.period_id;
          if (found.is_pending_review || found.status_chip === 'PENDING_REVIEW') hasPending = true;
          totalPaidMinutes += found.total_paid_minutes;
          if (found.amount_pence !== null) weeklyTotal += found.amount_pence;
          if (found.status === 'LOCKED') hasLocked = true;
          if (found.status !== 'APPROVED' && found.status !== 'LOCKED') allApproved = false;
          return found;
        }
        return {
          work_date: d,
          period_id: null,
          status: 'PROVISIONAL',
          status_chip: 'PROVISIONAL',
          is_final: false,
          is_pending_review: false,
          regular_minutes: 0,
          overtime_minutes: 0,
          premium_minutes: 0,
          paid_leave_minutes: 0,
          unpaid_leave_minutes: 0,
          absent_minutes: 0,
          adjustment_minutes: 0,
          total_paid_minutes: 0,
          amount_pence: 0,
          lines: [],
          explanation: [],
          notes: [],
        };
      });

      const statusChip: PayPeriodChipStatus = hasPending
        ? 'PENDING_REVIEW'
        : allApproved
        ? hasLocked
          ? 'LOCKED'
          : 'APPROVED'
        : 'PROVISIONAL';

      return {
        period: {
          id: matchedPeriodId || `week_${selectedMonday}`,
          start_date: selectedMonday,
          end_date: selectedSunday,
          status: hasLocked ? 'LOCKED' : allApproved ? 'APPROVED' : 'IN_REVIEW',
          status_chip: statusChip,
        },
        days: builtDays,
        weekly_total_pence: hasPending ? null : weeklyTotal,
        total_paid_minutes: totalPaidMinutes,
        has_pending_review: hasPending,
        tickets: [],
      };
    },
    [selectedMonday, selectedSunday]
  );

  const loadWeek = useCallback(
    async (isPullRefresh = false) => {
      if (!userId) return;
      if (!isPullRefresh) setLoading(true);
      setErrorMsg(null);
      setIsForbidden(false);

      const [hiddenPref, cachedWeek, seenMap] = await Promise.all([
        payrollStorage.getHideAmounts(userId),
        payrollStorage.getCachedWeek(userId, selectedMonday),
        payrollStorage.getSeenReplyMap(userId),
      ]);
      setHideAmounts(hiddenPref);

      if (cachedWeek) {
        setDetail(cachedWeek.detail);
        setCurrency(cachedWeek.currency || 'GBP');
        setLastUpdated(cachedWeek.cached_at);
        setLoading(false);
      }

      try {
        const [periodsRes, daysRes, ticketsRes, liveRes] = await Promise.all([
          payrollMobileApi.getMyPeriods(30, 0),
          payrollMobileApi.getMyDays(selectedMonday, selectedSunday),
          payrollMobileApi.listMyTickets(),
          payrollMobileApi.getMyLivePayroll().catch(() => null),
        ]);

        if (liveRes) {
          const serverMs = new Date(liveRes.server_time).getTime();
          if (!Number.isNaN(serverMs)) {
            setClockOffsetMs(serverMs - Date.now());
          }
          setLiveData(liveRes);
          setNowMs(Date.now());
        }

        await Promise.all([
          payrollStorage.cachePeriods(userId, periodsRes.periods),
          payrollStorage.cacheDaysRange(userId, selectedMonday, selectedSunday, daysRes),
          payrollStorage.cacheTickets(userId, ticketsRes),
        ]);

        const matchingPeriod = periodsRes.periods.find((p) => p.start_date === selectedMonday);
        const weekDetail = matchingPeriod
          ? await payrollMobileApi.getMyPeriodDetail(matchingPeriod.period_id)
          : buildEmptyOrDaysWeek(daysRes.days);

        const nowIso = new Date().toISOString();
        setDetail(weekDetail);
        setCurrency(daysRes.currency || 'GBP');
        setLastUpdated(nowIso);
        setUsingCache(false);

        await payrollStorage.cacheWeek(userId, {
          start_date: selectedMonday,
          end_date: selectedSunday,
          currency: daysRes.currency || 'GBP',
          cached_at: nowIso,
          detail: weekDetail,
        });

        const unseenCount = ticketsRes.filter(
          (t) =>
            (t.last_reply_role === 'admin' ||
              t.status === 'ANSWERED' ||
              t.status === 'RESOLVED') &&
            (!seenMap[t.id] ||
              new Date(t.last_reply_at || t.updated_at).getTime() >
                new Date(seenMap[t.id]).getTime())
        ).length;
        setUnseenReplies(unseenCount);
      } catch (err) {
        const forbidden = isForbiddenPayrollError(err);
        setIsForbidden(forbidden);
        if (forbidden || !cachedWeek) {
          setErrorMsg(formatPayrollApiError(err, 'Unable to load your pay for this week.'));
        } else {
          setUsingCache(true);
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [userId, selectedMonday, selectedSunday, buildEmptyOrDaysWeek]
  );

  useEffect(() => {
    loadWeek(false);
  }, [loadWeek]);

  useEffect(() => {
    if (!userId) return;
    payrollSyncManager.start(userId);
    const unsubQueue = payrollSyncManager.subscribe((items) => setPendingQueue(items));
    const unsubData = subscribePayrollDataChanged(() => {
      payrollStorage.getHideAmounts(userId).then(setHideAmounts).catch(() => {});
      loadWeek(true).catch(() => {});
    });
    return () => {
      unsubQueue();
      unsubData();
    };
  }, [userId, loadWeek]);

  // 1-second live salary tick while a shift is active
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

  const handleTogglePrivacy = async () => {
    if (!userId) return;
    const next = !hideAmounts;
    setHideAmounts(next);
    await payrollStorage.setHideAmounts(userId, next);
    emitPayrollDataChanged();
  };

  const hasAnyPayData = useMemo(() => {
    if (!detail) return false;
    return detail.days.some(
      (d) =>
        d.total_paid_minutes > 0 ||
        d.unpaid_leave_minutes > 0 ||
        d.absent_minutes > 0 ||
        d.is_pending_review ||
        d.lines.length > 0 ||
        (d.amount_pence !== null && d.amount_pence !== 0)
    );
  }, [detail]);

  const weekChipMeta = getDayChipMeta(detail?.period.status_chip || 'PROVISIONAL');
  const isCurrentWeek = selectedMonday === currentMondayYmd;

  return (
    <View style={styles.screen}>
      <Header
        title="My Pay"
        subtitle={formatWeekRange(selectedMonday, selectedSunday)}
        onPressBack={() => navigation.goBack()}
        showProfileButton={false}
        rightAction={
          <TouchableOpacity
            onPress={handleTogglePrivacy}
            style={styles.eyeButton}
            accessibilityRole="button"
            accessibilityLabel={hideAmounts ? 'Show amounts' : 'Hide amounts'}
          >
            <MaterialCommunityIcons
              name={hideAmounts ? 'eye-off-outline' : 'eye-outline'}
              size={22}
              color={theme.colors.ink}
            />
          </TouchableOpacity>
        }
      />

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 28 }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadWeek(true);
            }}
            tintColor={theme.colors.primary}
          />
        }
      >
        {/* Week Navigation */}
        <Card style={styles.weekNavCard}>
          <View style={styles.weekNavRow}>
            <TouchableOpacity
              onPress={() => setSelectedMonday((m) => addDaysYmd(m, -7))}
              style={styles.arrowBtn}
              accessibilityRole="button"
              accessibilityLabel="Previous week"
            >
              <MaterialCommunityIcons name="chevron-left" size={24} color={theme.colors.text} />
            </TouchableOpacity>

            <View style={styles.weekNavCenter}>
              <Text style={styles.weekNavTitle}>
                {formatWeekRange(selectedMonday, selectedSunday)}
              </Text>
              {!isCurrentWeek && (
                <Pressable
                  onPress={() => setSelectedMonday(currentMondayYmd)}
                  style={styles.thisWeekPill}
                >
                  <Text style={styles.thisWeekText}>This week</Text>
                </Pressable>
              )}
            </View>

            <TouchableOpacity
              onPress={() => setSelectedMonday((m) => addDaysYmd(m, 7))}
              style={styles.arrowBtn}
              accessibilityRole="button"
              accessibilityLabel="Next week"
            >
              <MaterialCommunityIcons name="chevron-right" size={24} color={theme.colors.text} />
            </TouchableOpacity>
          </View>
        </Card>

        {usingCache && lastUpdated && (
          <View style={styles.offlineBanner}>
            <MaterialCommunityIcons
              name="cloud-off-outline"
              size={16}
              color={theme.colors.warning}
            />
            <Text style={styles.offlineBannerText}>
              Offline view · Last updated {formatDateTimeCompact(lastUpdated, branchTz)}
            </Text>
          </View>
        )}

        {errorMsg && (
          <Card style={styles.errorCard}>
            <View style={styles.errorRow}>
              <MaterialCommunityIcons name="alert-circle" size={20} color={theme.colors.danger} />
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
            {!isForbidden && (
              <Button
                title="Try Again"
                variant="secondary"
                size="sm"
                onPress={() => loadWeek(false)}
                style={{ marginTop: 10 }}
              />
            )}
          </Card>
        )}

        {loading && !detail ? (
          <PayrollListSkeleton rows={7} />
        ) : !isForbidden && detail ? (
          <>
            {/* Current Rate & Live Shift / Today Completed Card */}
            {liveData && (
              <Card style={styles.liveOverviewCard}>
                <View style={styles.liveRateHeader}>
                  <View style={styles.liveRateLabelRow}>
                    <MaterialCommunityIcons
                      name="cash-clock"
                      size={18}
                      color={
                        liveData.current_rate.has_rate
                          ? theme.colors.success
                          : theme.colors.warning
                      }
                    />
                    <Text style={styles.liveRateLabel}>Assigned Hourly Rate</Text>
                  </View>
                  <Text style={styles.liveRateValue}>
                    {liveData.current_rate.has_rate &&
                    liveData.current_rate.hourly_rate_pence !== null
                      ? `${formatMoneyPence(
                          liveData.current_rate.hourly_rate_pence,
                          hideAmounts,
                          currency
                        )}/hr`
                      : 'Not assigned yet'}
                  </Text>
                </View>

                {liveData.active_shift && liveMetrics && (
                  <View style={styles.liveShiftBanner}>
                    <View style={styles.liveShiftTop}>
                      <Text style={styles.liveShiftTag}>
                        {liveData.active_shift.is_on_break
                          ? 'ON BREAK · PAUSED'
                          : 'LIVE SHIFT EARNINGS'}
                      </Text>
                      <Text style={styles.liveShiftDuration}>
                        {formatDurationHms(liveMetrics.netWorkedSeconds)}
                      </Text>
                    </View>
                    <View style={styles.liveShiftBottom}>
                      <Text style={styles.liveShiftMeta} numberOfLines={1}>
                        {liveData.active_shift.shift_name || 'Active shift'}
                        {liveData.active_shift.branch_name
                          ? ` · ${liveData.active_shift.branch_name}`
                          : ''}
                        {liveData.active_shift.check_in_at
                          ? ` · In ${formatTimeOnly(
                              liveData.active_shift.check_in_at,
                              resolveBranchTimeZone(liveData.active_shift, branchTz)
                            )}`
                          : ''}
                      </Text>
                      <Text style={styles.liveShiftAmount}>
                        {liveData.active_shift.has_rate
                          ? formatMoneyPence(
                              liveMetrics.liveGrossPence ?? 0,
                              hideAmounts,
                              currency
                            )
                          : '—'}
                      </Text>
                    </View>
                  </View>
                )}

                {liveData.today_completed && (
                  <View style={styles.todayDoneBanner}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.todayDoneLabel}>Today&apos;s Completed Daily Payroll</Text>
                      <Text style={styles.todayDoneMeta}>
                        {formatHoursFromMinutes(liveData.today_completed.total_paid_minutes)} paid
                        {liveData.today_completed.overtime_minutes > 0
                          ? ` · ${formatHoursFromMinutes(
                              liveData.today_completed.overtime_minutes
                            )} OT`
                          : ''}
                      </Text>
                    </View>
                    <Text style={styles.todayDoneAmount}>
                      {liveData.today_completed.is_pending_review
                        ? hideAmounts
                          ? '£••••'
                          : 'Pending'
                        : formatMoneyPence(
                            liveData.today_completed.total_gross_pence ?? 0,
                            hideAmounts,
                            currency
                          )}
                    </Text>
                  </View>
                )}
              </Card>
            )}

            {/* Weekly Total Hero Card */}
            <Card style={styles.summaryCard}>
              <View style={styles.summaryTopRow}>
                <View>
                  <Text style={styles.summaryLabel}>Weekly Total</Text>
                  <Text style={styles.summaryAmount}>
                    {detail.has_pending_review
                      ? hideAmounts
                        ? '£••••'
                        : 'Pending review'
                      : formatMoneyPence(detail.weekly_total_pence ?? 0, hideAmounts, currency)}
                  </Text>
                  <Text style={styles.summaryHours}>
                    Paid time: {formatHoursFromMinutes(detail.total_paid_minutes)}
                  </Text>
                </View>

                <View
                  style={[
                    styles.statusChip,
                    {
                      backgroundColor: weekChipMeta.bgColor,
                      borderColor: weekChipMeta.borderColor,
                    },
                  ]}
                >
                  <Text style={[styles.statusChipText, { color: weekChipMeta.textColor }]}>
                    {weekChipMeta.label}
                  </Text>
                </View>
              </View>

              {detail.has_pending_review && (
                <Text style={styles.pendingHint}>
                  Some days are under review. Weekly total is hidden until checks finish.
                </Text>
              )}

              <View style={styles.summaryActions}>
                <View style={{ flex: 1 }}>
                  <Button
                    title="Ask about this week"
                    variant="secondary"
                    size="md"
                    onPress={() =>
                      navigation.navigate('RaisePayQuery', {
                        periodId: detail.period.id.startsWith('week_')
                          ? undefined
                          : detail.period.id,
                        workDate: detail.period.start_date,
                        contextLabel: formatWeekRange(
                          detail.period.start_date,
                          detail.period.end_date
                        ),
                      })
                    }
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    title={
                      unseenReplies > 0
                        ? `My Queries (${unseenReplies})`
                        : pendingQueue.length > 0
                        ? `Queries (${pendingQueue.length} queued)`
                        : 'My Queries'
                    }
                    variant="primary"
                    size="md"
                    onPress={() => navigation.navigate('MyPayQueries')}
                  />
                </View>
              </View>
            </Card>

            {/* Daily Rows */}
            {!hasAnyPayData ? (
              <Card style={styles.emptyCard}>
                <MaterialCommunityIcons
                  name="calendar-blank-outline"
                  size={34}
                  color={theme.colors.textDim}
                />
                <Text style={styles.emptyTitle}>No pay yet for this week</Text>
                <Text style={styles.emptyText}>
                  Daily pay is generated automatically as soon as your shift ends. Pull down to
                  refresh.
                </Text>
              </Card>
            ) : (
              <View style={styles.daysList}>
                {detail.days.map((day) => {
                  const displayStatus = deriveDayDisplayStatus(day);
                  const chip = getDayChipMeta(displayStatus);
                  const shiftLabel = getDayRowTitle(day);
                  const amountDisplay = day.is_pending_review
                    ? hideAmounts
                      ? '£••••'
                      : day.status_chip === 'IN_PROGRESS'
                      ? 'In progress'
                      : 'Pending review'
                    : formatMoneyPence(day.amount_pence ?? 0, hideAmounts, currency);

                  return (
                    <Pressable
                      key={day.work_date}
                      style={({ pressed }) => [styles.dayCard, pressed && styles.dayCardPressed]}
                      onPress={() =>
                        navigation.navigate('PayDayDetail', {
                          day,
                          currency,
                          branchTimeZone: resolveBranchTimeZone(day, day.attendance, branchTz),
                          weekRange: formatWeekRange(
                            detail.period.start_date,
                            detail.period.end_date
                          ),
                        })
                      }
                      accessibilityRole="button"
                      accessibilityLabel={`View pay details for ${formatShortDayDate(day.work_date)}`}
                    >
                      <View style={styles.dayLeft}>
                        <Text style={styles.dayDate}>{formatShortDayDate(day.work_date)}</Text>
                        <Text style={styles.dayShift} numberOfLines={1}>
                          {shiftLabel}
                          {day.branch_name ? ` · ${day.branch_name}` : ''}
                        </Text>
                        {day.total_paid_minutes > 0 && (
                          <Text style={styles.dayHours}>
                            {formatHoursFromMinutes(day.total_paid_minutes)}
                          </Text>
                        )}
                      </View>

                      <View style={styles.dayRight}>
                        <Text style={styles.dayAmount}>{amountDisplay}</Text>
                        <View
                          style={[
                            styles.statusChip,
                            { backgroundColor: chip.bgColor, borderColor: chip.borderColor },
                          ]}
                        >
                          <Text style={[styles.statusChipText, { color: chip.textColor }]}>
                            {chip.label}
                          </Text>
                        </View>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  eyeButton: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: 16,
    gap: 14,
  },
  weekNavCard: {
    paddingVertical: 10,
    paddingHorizontal: 10,
  },
  weekNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  arrowBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekNavCenter: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  weekNavTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.text,
    textAlign: 'center',
  },
  thisWeekPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: theme.colors.primaryMuted,
    borderWidth: 1,
    borderColor: theme.colors.primaryBorder,
  },
  thisWeekText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: theme.colors.warningBg,
    borderWidth: 1,
    borderColor: theme.colors.warningBorder,
  },
  offlineBannerText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: theme.colors.warning,
    flex: 1,
  },
  errorCard: {
    backgroundColor: theme.colors.dangerBg,
    borderColor: theme.colors.dangerBorder,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '600',
    color: theme.colors.danger,
  },
  summaryCard: {
    gap: 12,
  },
  summaryTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  summaryLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  summaryAmount: {
    fontSize: 28,
    fontWeight: '900',
    color: theme.colors.text,
    marginTop: 2,
  },
  summaryHours: {
    fontSize: 13,
    color: theme.colors.textMuted,
    marginTop: 4,
  },
  pendingHint: {
    fontSize: 12.5,
    lineHeight: 18,
    color: theme.colors.warning,
    backgroundColor: theme.colors.warningBg,
    padding: 10,
    borderRadius: 10,
  },
  summaryActions: {
    flexDirection: 'row',
    gap: 10,
  },
  statusChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  statusChipText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: 28,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.colors.text,
  },
  emptyText: {
    fontSize: 13,
    color: theme.colors.textMuted,
    textAlign: 'center',
    lineHeight: 19,
  },
  daysList: {
    gap: 10,
  },
  dayCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 14,
    padding: 14,
    minHeight: 72,
  },
  dayCardPressed: {
    backgroundColor: theme.colors.surfaceHover,
  },
  dayLeft: {
    flex: 1,
    gap: 3,
  },
  dayDate: {
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.text,
  },
  dayShift: {
    fontSize: 13,
    color: theme.colors.textMuted,
    fontWeight: '500',
  },
  dayHours: {
    fontSize: 12,
    color: theme.colors.textDim,
  },
  dayRight: {
    alignItems: 'flex-end',
    gap: 6,
  },
  dayAmount: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.colors.text,
  },
  liveOverviewCard: {
    gap: 10,
  },
  liveRateHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  liveRateLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  liveRateLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.textMuted,
  },
  liveRateValue: {
    fontSize: 15,
    fontWeight: '900',
    color: theme.colors.text,
    fontVariant: ['tabular-nums'],
  },
  liveShiftBanner: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: theme.colors.primaryMuted,
    borderWidth: 1,
    borderColor: theme.colors.primaryBorder,
    gap: 6,
  },
  liveShiftTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  liveShiftTag: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.4,
    color: theme.colors.text,
  },
  liveShiftDuration: {
    fontSize: 12.5,
    fontWeight: '800',
    color: theme.colors.text,
    fontVariant: ['tabular-nums'],
  },
  liveShiftBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  liveShiftMeta: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  liveShiftAmount: {
    fontSize: 22,
    fontWeight: '900',
    color: theme.colors.text,
    fontVariant: ['tabular-nums'],
  },
  todayDoneBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: theme.colors.successBg,
    borderWidth: 1,
    borderColor: theme.colors.successBorder,
  },
  todayDoneLabel: {
    fontSize: 12.5,
    fontWeight: '800',
    color: theme.colors.text,
  },
  todayDoneMeta: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  todayDoneAmount: {
    fontSize: 20,
    fontWeight: '900',
    color: theme.colors.success,
    fontVariant: ['tabular-nums'],
  },
});
