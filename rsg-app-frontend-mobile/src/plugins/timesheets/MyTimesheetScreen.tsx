import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { Header } from '../../components/common/Header';
import { Card } from '../../components/common/Card';
import { Badge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import { generateRequestId } from '../../utils/uuid';
import { timesheetsApi } from './api';
import { timesheetsStorage } from './storage';
import { timesheetsSyncManager } from './syncManager';
import { RequestCorrectionModal } from './RequestCorrectionModal';
import type {
  PendingCorrectionUpload,
  Timesheet,
  TimesheetDay,
  TimesheetStatus,
} from './types';

function getMondayOfDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  const diff = dow === 0 ? 6 : dow - 1;
  dt.setUTCDate(dt.getUTCDate() - diff);
  return dt.toISOString().slice(0, 10);
}

function shiftPlainDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function formatWeekday(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getUTCDay()];
}

export const MyTimesheetScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const insets = useSafeAreaInsets();
  const { horizontalPadding } = useResponsiveLayout();

  const currentMonday = useMemo(
    () => getMondayOfDate(new Date().toISOString().slice(0, 10)),
    []
  );

  const [weekStart, setWeekStart] = useState<string>(currentMonday);
  const [timesheet, setTimesheet] = useState<Timesheet | null>(null);
  const [pendingUploads, setPendingUploads] = useState<PendingCorrectionUpload[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [isCachedFallback, setIsCachedFallback] = useState<boolean>(false);

  const [selectedDay, setSelectedDay] = useState<TimesheetDay | null>(null);
  const [correctionModalVisible, setCorrectionModalVisible] = useState<boolean>(false);
  const [isSubmittingWeek, setIsSubmittingWeek] = useState<boolean>(false);

  const loadTimesheet = useCallback(async (targetWeek: string) => {
    setServerError(null);
    setIsCachedFallback(false);
    try {
      const [ts, offlineList] = await Promise.all([
        timesheetsApi.getMyTimesheet(targetWeek),
        timesheetsStorage.getPendingCorrections(),
      ]);
      setTimesheet(ts);
      setPendingUploads(offlineList);
      await timesheetsStorage.cacheWeeklyTimesheet(ts.week_start, ts);
    } catch (err: any) {
      const realMsg = err?.message || 'Unable to load weekly timesheet.';
      setServerError(realMsg);
      const [cached, offlineList] = await Promise.all([
        timesheetsStorage.getCachedWeeklyTimesheet(targetWeek),
        timesheetsStorage.getPendingCorrections(),
      ]);
      setPendingUploads(offlineList);
      if (cached) {
        setTimesheet(cached);
        setIsCachedFallback(true);
      } else {
        setTimesheet(null);
      }
    } finally {
      setIsLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      setIsLoading(true);
      loadTimesheet(weekStart);
    }, [weekStart, loadTimesheet])
  );

  useEffect(() => {
    const unsub = timesheetsSyncManager.subscribe((list) => {
      setPendingUploads(list);
    });
    return unsub;
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    await timesheetsSyncManager.checkAndSync();
    await loadTimesheet(weekStart);
  };

  const handleSelectWeek = (nextMonday: string) => {
    setNoticeMessage(null);
    setIsLoading(true);
    setWeekStart(nextMonday);
  };

  const handleDayPress = (day: TimesheetDay) => {
    if (!timesheet) return;
    if (timesheet.status === 'locked') {
      Alert.alert(
        'Timesheet Locked',
        'This week is locked by management and cannot be corrected. Ask your manager to unlock the timesheet with a reason if a change is needed.'
      );
      return;
    }
    if (timesheet.status === 'approved') {
      Alert.alert(
        'Timesheet Approved',
        'This week is already approved and cannot be edited by a guard.'
      );
      return;
    }
    setSelectedDay(day);
    setCorrectionModalVisible(true);
  };

  const handleSubmitWeek = async () => {
    if (!timesheet || timesheet.status !== 'open' || isSubmittingWeek) return;
    setIsSubmittingWeek(true);
    setServerError(null);
    try {
      const updated = await timesheetsApi.submitMyTimesheet({
        week_start: timesheet.week_start,
        request_id: generateRequestId(),
      });
      setTimesheet(updated);
      setNoticeMessage('Weekly timesheet submitted for manager review.');
      await timesheetsStorage.cacheWeeklyTimesheet(updated.week_start, updated);
    } catch (err: any) {
      setServerError(err?.message || 'Failed to submit weekly timesheet.');
    } finally {
      setIsSubmittingWeek(false);
    }
  };

  const renderStatusBadge = (status: TimesheetStatus) => {
    switch (status) {
      case 'submitted':
        return (
          <Badge
            label="Submitted"
            variant="info"
            icon={
              <MaterialCommunityIcons
                name="send-check-outline"
                size={13}
                color={theme.colors.info}
              />
            }
          />
        );
      case 'approved':
        return (
          <Badge
            label="Approved"
            variant="success"
            icon={
              <MaterialCommunityIcons
                name="check-circle-outline"
                size={13}
                color={theme.colors.success}
              />
            }
          />
        );
      case 'locked':
        return (
          <Badge
            label="Locked"
            variant="warning"
            icon={
              <MaterialCommunityIcons
                name="lock"
                size={13}
                color={theme.colors.warning}
              />
            }
          />
        );
      default:
        return (
          <Badge
            label="Open"
            variant="neutral"
            icon={
              <MaterialCommunityIcons
                name="clock-outline"
                size={13}
                color={theme.colors.textMuted}
              />
            }
          />
        );
    }
  };

  const pendingDatesSet = useMemo(() => {
    return new Set(pendingUploads.map((p) => p.date));
  }, [pendingUploads]);

  const weekEndDisplay = timesheet?.week_end || shiftPlainDate(weekStart, 6);

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom', 'left', 'right']}>
      <Header
        title="My Timesheet"
        subtitle="Weekly Hours & Corrections"
        onPressBack={() => navigation.goBack()}
        onPressProfile={() => navigation.navigate('More')}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingHorizontal: horizontalPadding,
            paddingBottom: Math.max(insets.bottom, 16) + 28,
          },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.colors.primary}
            colors={[theme.colors.primary]}
          />
        }
      >
        {/* Week Selector Bar */}
        <Card style={styles.weekCard}>
          <View style={styles.weekNavRow}>
            <TouchableOpacity
              onPress={() => handleSelectWeek(shiftPlainDate(weekStart, -7))}
              style={styles.weekArrowBtn}
              accessibilityRole="button"
              accessibilityLabel="Previous week"
            >
              <MaterialCommunityIcons name="chevron-left" size={28} color={theme.colors.ink} />
            </TouchableOpacity>

            <View style={styles.weekCenterCol}>
              <Text style={styles.weekRangeText}>
                {timesheet?.week_start || weekStart} – {weekEndDisplay}
              </Text>
              <Text style={styles.weekTzText}>
                {timesheet?.branch_name || 'Branch'} • {timesheet?.branch_timezone || 'Europe/London'}
              </Text>
            </View>

            <TouchableOpacity
              onPress={() => handleSelectWeek(shiftPlainDate(weekStart, 7))}
              style={styles.weekArrowBtn}
              accessibilityRole="button"
              accessibilityLabel="Next week"
            >
              <MaterialCommunityIcons name="chevron-right" size={28} color={theme.colors.ink} />
            </TouchableOpacity>
          </View>

          <View style={styles.weekStatusRow}>
            {timesheet ? renderStatusBadge(timesheet.status) : <Badge label="Loading" variant="neutral" />}
            {weekStart !== currentMonday && (
              <TouchableOpacity
                onPress={() => handleSelectWeek(currentMonday)}
                style={styles.thisWeekPill}
              >
                <Text style={styles.thisWeekText}>This Week</Text>
              </TouchableOpacity>
            )}
          </View>
        </Card>

        {/* Quick Navigation Button to My Corrections */}
        <Button
          title={
            pendingUploads.length > 0
              ? `My Corrections (${pendingUploads.length} Pending Upload)`
              : 'My Corrections & Manager Notes'
          }
          size="lg"
          variant="secondary"
          onPress={() => navigation.navigate('MyCorrections')}
          leftIcon={
            <MaterialCommunityIcons
              name="clipboard-edit-outline"
              size={20}
              color={theme.colors.ink}
            />
          }
          style={styles.correctionsNavBtn}
        />

        {noticeMessage && (
          <Card style={styles.noticeCard}>
            <Text style={styles.noticeText}>{noticeMessage}</Text>
          </Card>
        )}

        {serverError && (
          <Card style={styles.errorCard}>
            <View style={styles.errorRow}>
              <MaterialCommunityIcons
                name="alert-circle-outline"
                size={20}
                color={theme.colors.danger}
              />
              <Text style={styles.errorText}>
                {serverError}
                {isCachedFallback ? ' (Showing cached offline snapshot)' : ''}
              </Text>
            </View>
            <Button
              title="Retry"
              size="sm"
              variant="outline"
              onPress={() => loadTimesheet(weekStart)}
              style={{ marginTop: theme.spacing.sm, alignSelf: 'flex-start' }}
            />
          </Card>
        )}

        {isLoading && !timesheet ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={theme.colors.primary} />
            <Text style={styles.loadingText}>Building weekly timesheet...</Text>
          </View>
        ) : !timesheet ? (
          <Card style={styles.emptyCard}>
            <MaterialCommunityIcons
              name="calendar-blank-outline"
              size={40}
              color={theme.colors.textDim}
            />
            <Text style={styles.emptyTitle}>No timesheet available</Text>
            <Text style={styles.emptySubtitle}>
              Pull down to refresh once connected to the server.
            </Text>
          </Card>
        ) : (
          <>
            {/* Locked / Approved Banner */}
            {timesheet.status === 'locked' && (
              <Card style={styles.lockedBanner}>
                <View style={styles.lockedRow}>
                  <MaterialCommunityIcons name="lock" size={20} color={theme.colors.warning} />
                  <Text style={styles.lockedText}>
                    This timesheet is locked. Corrections are disabled unless a manager unlocks it.
                  </Text>
                </View>
              </Card>
            )}

            {/* Weekly Totals Card */}
            <Card style={styles.totalsCard}>
              <Text style={styles.sectionTitle}>Weekly Total</Text>
              <View style={styles.totalsGrid}>
                <View style={styles.totalCell}>
                  <Text style={styles.totalLabel}>Planned</Text>
                  <Text style={styles.totalValue}>{timesheet.total_planned_hours.toFixed(2)}h</Text>
                </View>
                <View style={styles.totalCell}>
                  <Text style={styles.totalLabel}>Actual</Text>
                  <Text style={styles.totalValuePrimary}>
                    {timesheet.total_actual_hours.toFixed(2)}h
                  </Text>
                </View>
                <View style={styles.totalCell}>
                  <Text style={styles.totalLabel}>Overtime</Text>
                  <Text style={styles.totalValue}>+{timesheet.total_overtime_hours.toFixed(2)}h</Text>
                </View>
                <View style={styles.totalCell}>
                  <Text style={styles.totalLabel}>Break / Lunch</Text>
                  <Text style={styles.totalValue}>
                    {timesheet.total_break_minutes + timesheet.total_lunch_deduction_minutes}m
                  </Text>
                </View>
                <View style={styles.totalCell}>
                  <Text style={styles.totalLabel}>Leave Days</Text>
                  <Text style={styles.totalValue}>{timesheet.total_leave_days.toFixed(1)}d</Text>
                </View>
              </View>

              {(timesheet.missing_checkout_count > 0 || timesheet.system_checkout_count > 0) && (
                <View style={styles.flagsSummaryRow}>
                  {timesheet.missing_checkout_count > 0 && (
                    <Badge
                      label={`${timesheet.missing_checkout_count} Missing Check-out`}
                      variant="danger"
                    />
                  )}
                  {timesheet.system_checkout_count > 0 && (
                    <Badge
                      label={`${timesheet.system_checkout_count} System Auto Out`}
                      variant="warning"
                    />
                  )}
                </View>
              )}

              {timesheet.status === 'open' && (
                <Button
                  title={isSubmittingWeek ? 'Submitting Week...' : 'Submit Week for Approval'}
                  size="lg"
                  variant="primary"
                  isLoading={isSubmittingWeek}
                  disabled={isSubmittingWeek}
                  onPress={handleSubmitWeek}
                  style={styles.submitWeekBtn}
                />
              )}
            </Card>

            {/* Daily Breakdown */}
            <Text style={styles.daysSectionHeader}>
              Daily Breakdown (Tap a day to request a correction)
            </Text>

            {(timesheet.days || []).length === 0 ? (
              <Card style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>No days recorded for this week</Text>
              </Card>
            ) : (
              (timesheet.days || []).map((day) => {
                const effIn = day.is_corrected ? day.corrected_check_in : day.actual_check_in;
                const effOut = day.is_corrected ? day.corrected_check_out : day.actual_check_out;
                const dedMins = day.break_minutes + day.lunch_deduction_minutes;
                const hasPendingUpload = pendingDatesSet.has(day.work_date);

                return (
                  <TouchableOpacity
                    key={day.id}
                    activeOpacity={0.85}
                    onPress={() => handleDayPress(day)}
                    accessibilityRole="button"
                    accessibilityLabel={`Day ${day.work_date}, tap to request correction`}
                  >
                    <Card
                      style={
                        day.is_missing_checkout
                          ? { ...styles.dayCard, ...styles.dayCardMissing }
                          : styles.dayCard
                      }
                      highlightBorder={day.is_missing_checkout}
                    >
                      <View style={styles.dayHeaderRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.dayTitle}>
                            {formatWeekday(day.work_date)} • {day.work_date}
                          </Text>
                          <Text style={styles.dayShiftSub}>
                            {day.shift_name
                              ? `${day.shift_name} (${day.shift_start_time} – ${day.shift_end_time})`
                              : 'No shift scheduled'}
                          </Text>
                        </View>
                        <MaterialCommunityIcons
                          name={timesheet.status === 'locked' ? 'lock-outline' : 'pencil-outline'}
                          size={18}
                          color={theme.colors.textMuted}
                        />
                      </View>

                      <View style={styles.dayClockRow}>
                        <Text style={styles.dayClockText}>
                          Clock:{' '}
                          <Text style={styles.dayClockStrong}>
                            {effIn || '--:--'} –{' '}
                            {day.is_missing_checkout
                              ? 'MISSING'
                              : effOut || '--:--'}
                          </Text>
                        </Text>
                        {day.attendance_status === 'absent' && (
                          <Badge label="Absent" variant="danger" />
                        )}
                      </View>

                      <View style={styles.dayMetricsRow}>
                        <Text style={styles.dayMetric}>
                          Plan: <Text style={styles.dayMetricStrong}>{day.planned_hours.toFixed(2)}h</Text>
                        </Text>
                        <Text style={styles.dayMetric}>
                          Actual: <Text style={styles.dayMetricStrong}>{day.actual_hours.toFixed(2)}h</Text>
                        </Text>
                        <Text style={styles.dayMetric}>
                          Break: <Text style={styles.dayMetricStrong}>{dedMins}m</Text>
                        </Text>
                        <Text style={styles.dayMetric}>
                          OT: <Text style={styles.dayMetricStrong}>{day.overtime_hours.toFixed(2)}h</Text>
                        </Text>
                      </View>

                      {(day.is_missing_checkout ||
                        day.is_system_generated_checkout ||
                        day.is_leave_day ||
                        day.is_corrected ||
                        hasPendingUpload) && (
                        <View style={styles.tagsRow}>
                          {day.is_missing_checkout && (
                            <Badge label="Missing Check-out" variant="danger" />
                          )}
                          {day.is_system_generated_checkout && (
                            <Badge label="System Auto Check-out" variant="warning" />
                          )}
                          {day.is_corrected && (
                            <Badge label="Corrected" variant="info" />
                          )}
                          {hasPendingUpload && (
                            <Badge label="Pending upload" variant="warning" />
                          )}
                          {day.is_leave_day && (
                            <Badge
                              label={`${day.leave_type_name || day.leave_type || 'Leave'}${
                                day.leave_is_half_day ? ' (0.5d)' : ''
                              }`}
                              variant="success"
                            />
                          )}
                        </View>
                      )}
                    </Card>
                  </TouchableOpacity>
                );
              })
            )}
          </>
        )}
      </ScrollView>

      <RequestCorrectionModal
        visible={correctionModalVisible}
        day={selectedDay}
        timesheetId={timesheet?.id || null}
        timesheetStatus={timesheet?.status || 'open'}
        branchTimezone={timesheet?.branch_timezone || 'Europe/London'}
        onClose={() => setCorrectionModalVisible(false)}
        onSubmittedOnline={() => {
          setNoticeMessage('Correction request submitted for manager review.');
          loadTimesheet(weekStart);
        }}
        onQueuedOffline={(msg) => {
          setNoticeMessage(msg);
        }}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.backgroundDarker,
  },
  scrollContent: {
    paddingTop: theme.spacing.base,
  },
  weekCard: {
    marginBottom: theme.spacing.md,
  },
  weekNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  weekArrowBtn: {
    width: 48,
    height: 48,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  weekCenterCol: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: theme.spacing.sm,
  },
  weekRangeText: {
    fontSize: theme.typography.fontSizes.base,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  weekTzText: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  weekStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: theme.spacing.md,
  },
  thisWeekPill: {
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 6,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.primaryMuted,
    borderWidth: 1,
    borderColor: theme.colors.primaryBorder,
  },
  thisWeekText: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  correctionsNavBtn: {
    marginBottom: theme.spacing.md,
  },
  noticeCard: {
    backgroundColor: theme.colors.successBg,
    borderColor: theme.colors.successBorder,
    marginBottom: theme.spacing.md,
  },
  noticeText: {
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '700',
    color: theme.colors.success,
  },
  errorCard: {
    backgroundColor: theme.colors.dangerBg,
    borderColor: theme.colors.dangerBorder,
    marginBottom: theme.spacing.md,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing.sm,
  },
  errorText: {
    flex: 1,
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '600',
    color: theme.colors.danger,
  },
  centerBox: {
    paddingVertical: theme.spacing.giant,
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  loadingText: {
    fontSize: theme.typography.fontSizes.sm,
    color: theme.colors.textMuted,
  },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: theme.spacing.xl,
  },
  emptyTitle: {
    fontSize: theme.typography.fontSizes.md,
    fontWeight: '800',
    color: theme.colors.ink,
    marginTop: theme.spacing.sm,
  },
  emptySubtitle: {
    fontSize: theme.typography.fontSizes.sm,
    color: theme.colors.textMuted,
    textAlign: 'center',
    marginTop: 4,
  },
  lockedBanner: {
    backgroundColor: theme.colors.warningBg,
    borderColor: theme.colors.warningBorder,
    marginBottom: theme.spacing.md,
  },
  lockedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  lockedText: {
    flex: 1,
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '700',
    color: theme.colors.warning,
  },
  totalsCard: {
    marginBottom: theme.spacing.md,
  },
  sectionTitle: {
    fontSize: theme.typography.fontSizes.md,
    fontWeight: '800',
    color: theme.colors.ink,
    marginBottom: theme.spacing.md,
  },
  totalsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  totalCell: {
    minWidth: '30%',
    flexGrow: 1,
    backgroundColor: theme.colors.backgroundDarker,
    borderRadius: theme.borderRadius.sm,
    padding: theme.spacing.sm,
  },
  totalLabel: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textMuted,
    fontWeight: '600',
  },
  totalValue: {
    fontSize: theme.typography.fontSizes.md,
    fontWeight: '800',
    color: theme.colors.ink,
    marginTop: 2,
  },
  totalValuePrimary: {
    fontSize: theme.typography.fontSizes.md,
    fontWeight: '800',
    color: theme.colors.primary,
    marginTop: 2,
  },
  flagsSummaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
    marginTop: theme.spacing.md,
  },
  submitWeekBtn: {
    marginTop: theme.spacing.md,
  },
  daysSectionHeader: {
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '800',
    color: theme.colors.ink,
    marginBottom: theme.spacing.sm,
  },
  dayCard: {
    marginBottom: theme.spacing.sm,
  },
  dayCardMissing: {
    backgroundColor: theme.colors.dangerBg,
  },
  dayHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  dayTitle: {
    fontSize: theme.typography.fontSizes.base,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  dayShiftSub: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  dayClockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: theme.spacing.sm,
  },
  dayClockText: {
    fontSize: theme.typography.fontSizes.sm,
    color: theme.colors.textMuted,
  },
  dayClockStrong: {
    fontWeight: '800',
    color: theme.colors.ink,
  },
  dayMetricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: theme.colors.backgroundDarker,
    borderRadius: theme.borderRadius.sm,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 8,
  },
  dayMetric: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textMuted,
  },
  dayMetricStrong: {
    fontWeight: '800',
    color: theme.colors.ink,
  },
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: theme.spacing.sm,
  },
});
