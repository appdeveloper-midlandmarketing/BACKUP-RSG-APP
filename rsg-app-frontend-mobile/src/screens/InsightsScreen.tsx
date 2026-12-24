import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import { theme } from '../theme';
import { Header } from '../components/common/Header';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { api } from '../services/api';
import { AttendanceRecord } from '../types/attendance';
import { formatDateInZone, formatTimeInZone, resolveBranchTimeZone } from '../utils/timezone';

type PeriodFilter = 'week' | 'month' | 'all';

const formatTimeShort = (iso: string | null | undefined, timeZone: string): string => {
  if (!iso) return '--:--';
  const formatted = formatTimeInZone(iso, timeZone);
  return formatted === '—' ? '--:--' : formatted;
};

const formatDateShort = (iso: string | null | undefined, timeZone: string): string => {
  if (!iso) return 'Unknown Date';
  return formatDateInZone(iso, timeZone, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
};

export const InsightsScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const { isUnfolded, horizontalPadding, paneGap, bottomTabClearance } = useResponsiveLayout();
  const [period, setPeriod] = useState<PeriodFilter>('month');
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const loadInsights = useCallback(async () => {
    setServerError(null);
    try {
      const data = await api.getMyAttendance({ userId: user?.id, limit: 100 });
      setRecords(data);
    } catch (err: any) {
      setServerError(err.message || 'Unable to load attendance insights.');
    }
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      loadInsights();
    }, [loadInsights])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadInsights();
    setRefreshing(false);
  };

  const filteredRecords = useMemo(() => {
    if (period === 'all') return records;
    const days = period === 'week' ? 7 : 30;
    const cutoffMs = Date.now() - days * 86_400_000;
    return records.filter((r) => {
      const raw = r.check_in_at || r.device_time || r.created_at;
      if (!raw) return false;
      return new Date(raw).getTime() >= cutoffMs;
    });
  }, [records, period]);

  const metrics = useMemo(() => {
    let presentCount = 0;
    let lateCount = 0;
    let absentCount = 0;
    let totalHours = 0;
    let overtimeHours = 0;

    for (const r of filteredRecords) {
      if (r.status === 'present' || r.status === 'checked_in' || r.status === 'in_progress') {
        presentCount += 1;
      } else if (r.status === 'late' || r.status === 'half_day') {
        lateCount += 1;
      } else if (r.status === 'absent') {
        absentCount += 1;
      }

      if (r.hours_worked !== undefined && r.hours_worked !== null) {
        totalHours += Number(r.hours_worked) || 0;
      }
      if (r.overtime_hours !== undefined && r.overtime_hours !== null) {
        overtimeHours += Number(r.overtime_hours) || 0;
      }
    }

    const totalShifts = filteredRecords.length;
    const attended = presentCount + lateCount;
    const attendanceRate = totalShifts > 0 ? Math.round((attended / totalShifts) * 100) : 100;

    return {
      totalShifts,
      presentCount,
      lateCount,
      absentCount,
      attendanceRate,
      totalHours: totalHours.toFixed(1),
      overtimeHours: overtimeHours.toFixed(1),
    };
  }, [filteredRecords]);

  // Last 7 records for the native hours bar chart
  const chartBars = useMemo(() => {
    const recent = filteredRecords.slice(0, 7).reverse();
    const maxHours = Math.max(
      8,
      ...recent.map((r) => Number(r.hours_worked) || 0)
    );
    return recent.map((r) => {
      const hours = Number(r.hours_worked) || 0;
      const rawDate = r.check_in_at || r.device_time || r.created_at;
      const recTz = resolveBranchTimeZone(r, user?.branch);
      const dayLabel = rawDate
        ? formatDateInZone(rawDate, recTz, { weekday: 'short' }).slice(0, 3)
        : 'Day';
      const heightPct = Math.max(10, Math.round((hours / maxHours) * 100));
      return {
        id: r.id,
        dayLabel,
        hours,
        heightPct,
        isLateOrAbsent: r.status === 'late' || r.status === 'absent',
      };
    });
  }, [filteredRecords, user?.branch]);

  const getBadgeVariant = (status: string) => {
    switch (status) {
      case 'present':
      case 'checked_in':
      case 'in_progress':
        return 'success';
      case 'late':
      case 'half_day':
        return 'warning';
      case 'absent':
        return 'danger';
      default:
        return 'neutral';
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom', 'left', 'right']}>
      <Header
        title="Attendance Insights"
        subtitle="Hours, Punctuality & Shift Logs"
        onPressBack={() => navigation.goBack()}
        onPressQueue={() => navigation.navigate('More')}
        onPressProfile={() => navigation.navigate('More')}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: horizontalPadding, paddingBottom: bottomTabClearance },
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
        {(() => {
          const summaryPane = (
            <>
              {/* Period Filter Pills */}
        <View style={styles.filterRow}>
          {([
            { id: 'week', label: '7 Days' },
            { id: 'month', label: '30 Days' },
            { id: 'all', label: 'All Time' },
          ] as Array<{ id: PeriodFilter; label: string }>).map((tab) => {
            const active = period === tab.id;
            return (
              <Pressable
                key={tab.id}
                onPress={() => setPeriod(tab.id)}
                style={({ pressed }) => [
                  styles.filterPill,
                  active && styles.filterPillActive,
                  pressed && !active && styles.filterPillPressed,
                ]}
              >
                {({ pressed }) => (
                  <Text
                    style={[
                      styles.filterPillText,
                      (active || pressed) && styles.filterPillTextActive,
                    ]}
                  >
                    {tab.label}
                  </Text>
                )}
              </Pressable>
            );
          })}
        </View>

        {serverError && (
          <Card style={styles.errorCard}>
            <Text style={styles.errorText}>{serverError}</Text>
          </Card>
        )}

        {/* 2x2 KPI Grid */}
        <View style={styles.kpiGrid}>
          <Card style={styles.kpiCard}>
            <View style={styles.kpiHeader}>
              <View style={[styles.kpiIconBox, styles.kpiIconRed]}>
                <MaterialCommunityIcons
                  name="check-decagram"
                  size={18}
                  color={theme.colors.primary}
                />
              </View>
              <Text style={styles.kpiLabel}>Attendance</Text>
            </View>
            <Text style={styles.kpiValue}>{metrics.attendanceRate}%</Text>
            <Text style={styles.kpiSub}>{metrics.totalShifts} shifts logged</Text>
          </Card>

          <Card style={styles.kpiCard}>
            <View style={styles.kpiHeader}>
              <View style={[styles.kpiIconBox, styles.kpiIconRed]}>
                <MaterialCommunityIcons
                  name="clock-outline"
                  size={18}
                  color={theme.colors.primary}
                />
              </View>
              <Text style={styles.kpiLabel}>Total Hours</Text>
            </View>
            <Text style={styles.kpiValue}>{metrics.totalHours}h</Text>
            <Text style={styles.kpiSub}>Net worked time</Text>
          </Card>

          <Card style={styles.kpiCard}>
            <View style={styles.kpiHeader}>
              <View style={[styles.kpiIconBox, styles.kpiIconRed]}>
                <MaterialCommunityIcons
                  name="timer-plus-outline"
                  size={18}
                  color={theme.colors.primary}
                />
              </View>
              <Text style={styles.kpiLabel}>Overtime</Text>
            </View>
            <Text style={styles.kpiValue}>{metrics.overtimeHours}h</Text>
            <Text style={styles.kpiSub}>Credited extra</Text>
          </Card>

          <Card style={styles.kpiCard}>
            <View style={styles.kpiHeader}>
              <View style={[styles.kpiIconBox, styles.kpiIconRed]}>
                <MaterialCommunityIcons
                  name="shield-account-outline"
                  size={18}
                  color={theme.colors.primary}
                />
              </View>
              <Text style={styles.kpiLabel}>On Time</Text>
            </View>
            <Text style={styles.kpiValue}>{metrics.presentCount}</Text>
            <Text style={styles.kpiSub}>
              {metrics.lateCount} late • {metrics.absentCount} absent
            </Text>
          </Card>
        </View>

        {/* Native Bar Chart Card */}
        <Card style={styles.chartCard}>
          <View style={styles.chartHeader}>
            <Text style={styles.sectionTitle}>Recent Shift Hours</Text>
            <Badge label="Hours / Shift" variant="info" />
          </View>

          {chartBars.length === 0 ? (
            <View style={styles.chartEmpty}>
              <Text style={styles.chartEmptyText}>
                No completed shifts recorded in this period yet.
              </Text>
            </View>
          ) : (
            <View style={styles.chartArea}>
              {chartBars.map((bar) => (
                <View key={bar.id} style={styles.barColumn}>
                  <Text style={styles.barValue}>{bar.hours.toFixed(1)}</Text>
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.barFill,
                        { height: `${bar.heightPct}%` },
                        bar.isLateOrAbsent ? styles.barFillRed : styles.barFillInk,
                      ]}
                    />
                  </View>
                  <Text style={styles.barLabel}>{bar.dayLabel}</Text>
                </View>
              ))}
            </View>
          )}
        </Card>
            </>
          );

          const logsPane = (
            <>
              {/* Recent Attendance Logs */}
        <View style={styles.logsHeader}>
          <Text style={styles.sectionTitle}>Attendance History</Text>
          <Text style={styles.logsCount}>{filteredRecords.length} entries</Text>
        </View>

        {filteredRecords.length === 0 ? (
          <Card style={styles.emptyCard}>
            <MaterialCommunityIcons
              name="chart-timeline-variant"
              size={34}
              color={theme.colors.textDim}
            />
            <Text style={styles.emptyTitle}>No attendance records</Text>
            <Text style={styles.emptySubtitle}>
              Your check-ins and completed shift hours will appear here.
            </Text>
          </Card>
        ) : (
          filteredRecords.slice(0, 15).map((item) => {
            const itemTz = resolveBranchTimeZone(item, user?.branch);
            return (
            <Card key={item.id} style={styles.logCard}>
              <View style={styles.logTopRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.logShiftName}>
                    {item.shift?.name || 'Security Shift'}
                  </Text>
                  <Text style={styles.logDate}>
                    {formatDateShort(item.check_in_at || item.device_time || item.created_at, itemTz)}
                  </Text>
                </View>
                <Badge
                  label={item.status.replace('_', ' ')}
                  variant={getBadgeVariant(item.status)}
                />
              </View>

              <View style={styles.logMetaRow}>
                <Text style={styles.logMetaText}>
                  In: <Text style={styles.logMetaStrong}>{formatTimeShort(item.check_in_at, itemTz)}</Text>
                </Text>
                <Text style={styles.logMetaText}>
                  Out: <Text style={styles.logMetaStrong}>{formatTimeShort(item.check_out_at, itemTz)}</Text>
                </Text>
                <Text style={styles.logMetaText}>
                  Net:{' '}
                  <Text style={styles.logMetaStrong}>
                    {item.hours_worked !== undefined && item.hours_worked !== null
                      ? `${Number(item.hours_worked).toFixed(1)}h`
                      : '--'}
                  </Text>
                </Text>
              </View>
            </Card>
            );
          })
        )}
            </>
          );

          if (isUnfolded) {
            return (
              <View style={[styles.splitLayoutRow, { gap: paneGap }]}>
                <View style={styles.splitLeftPane}>{summaryPane}</View>
                <View style={styles.splitRightPane}>{logsPane}</View>
              </View>
            );
          }

          return (
            <>
              {summaryPane}
              {logsPane}
            </>
          );
        })()}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  scrollContent: {
    padding: theme.spacing.base,
    paddingBottom: 110,
  },
  splitLayoutRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  splitLeftPane: {
    flex: 0.48,
    minWidth: 0,
  },
  splitRightPane: {
    flex: 0.52,
    minWidth: 0,
  },
  filterRow: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
    marginBottom: theme.spacing.base,
  },
  filterPill: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
  },
  filterPillActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  filterPillPressed: {
    backgroundColor: theme.colors.ink,
    borderColor: theme.colors.ink,
  },
  filterPillText: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  filterPillTextActive: {
    color: theme.colors.textOnPrimary,
  },
  errorCard: {
    backgroundColor: theme.colors.dangerBg,
    borderColor: theme.colors.dangerBorder,
    marginBottom: theme.spacing.md,
  },
  errorText: {
    color: theme.colors.danger,
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '600',
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: theme.spacing.md,
    marginBottom: theme.spacing.base,
  },
  kpiCard: {
    width: '48.2%',
    padding: theme.spacing.md,
  },
  kpiHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    marginBottom: theme.spacing.sm,
  },
  kpiIconBox: {
    width: 30,
    height: 30,
    borderRadius: theme.borderRadius.sm,
    justifyContent: 'center',
    alignItems: 'center',
  },
  kpiIconRed: {
    backgroundColor: theme.colors.primaryMuted,
  },
  kpiLabel: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  kpiValue: {
    fontSize: theme.typography.fontSizes.xl,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  kpiSub: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textDim,
    marginTop: 2,
  },
  chartCard: {
    marginBottom: theme.spacing.lg,
  },
  chartHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing.md,
  },
  sectionTitle: {
    fontSize: theme.typography.fontSizes.md,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  chartArea: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    height: 150,
    paddingTop: theme.spacing.md,
    gap: theme.spacing.sm,
  },
  barColumn: {
    flex: 1,
    alignItems: 'center',
    height: '100%',
    justifyContent: 'flex-end',
  },
  barValue: {
    fontSize: 10,
    fontWeight: '700',
    color: theme.colors.ink,
    marginBottom: 4,
  },
  barTrack: {
    width: 22,
    flex: 1,
    backgroundColor: theme.colors.backgroundDarker,
    borderRadius: theme.borderRadius.sm,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  barFill: {
    width: '100%',
    borderRadius: theme.borderRadius.sm,
  },
  barFillInk: {
    backgroundColor: theme.colors.ink,
  },
  barFillRed: {
    backgroundColor: theme.colors.primary,
  },
  barLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: theme.colors.textMuted,
    marginTop: 6,
  },
  chartEmpty: {
    paddingVertical: theme.spacing.lg,
    alignItems: 'center',
  },
  chartEmptyText: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textDim,
  },
  logsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing.md,
  },
  logsCount: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  logCard: {
    marginBottom: theme.spacing.sm,
    padding: theme.spacing.md,
  },
  logTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: theme.spacing.sm,
  },
  logShiftName: {
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  logDate: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  logMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: theme.colors.backgroundDarker,
    borderRadius: theme.borderRadius.sm,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 6,
  },
  logMetaText: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textMuted,
  },
  logMetaStrong: {
    color: theme.colors.ink,
    fontWeight: '700',
  },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: theme.spacing.xl,
  },
  emptyTitle: {
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '700',
    color: theme.colors.ink,
    marginTop: theme.spacing.sm,
  },
  emptySubtitle: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textMuted,
    textAlign: 'center',
    marginTop: 4,
  },
});
