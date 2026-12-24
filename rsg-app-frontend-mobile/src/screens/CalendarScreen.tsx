import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  Pressable,
  Modal,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { AppAlert } from '../components/common/AppAlertModal';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import { theme } from '../theme';
import { Header } from '../components/common/Header';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { api } from '../services/api';
import { RotaItem } from '../types/shift';
import { AttendanceRecord } from '../types/attendance';
import { leaveApi, LeaveDayEntry } from '../plugins/leave';
import {
  permissionsApi,
  type PermissionRequest,
} from '../plugins/permissions';
import {
  formatPlainDate,
  formatShiftRangeInZone,
  formatTimeInZone,
  getDayOfWeekPlain,
  getDaysInMonthPlain,
  getLocalPartsInZone,
  getTodayInZone,
  parsePlainDate,
  resolveBranchTimeZone,
  toPlainDate,
} from '../utils/timezone';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const formatTimeShort = (iso: string | null | undefined, timeZone: string): string => {
  if (!iso) return '--:--';
  const formatted = formatTimeInZone(iso, timeZone);
  return formatted === '—' ? '--:--' : formatted;
};

const formatBreakDuration = (att: AttendanceRecord): string => {
  let totalSeconds: number | null = null;
  if (typeof att.daily_break_seconds === 'number') {
    totalSeconds = att.daily_break_seconds;
  } else if (typeof att.break_seconds === 'number') {
    totalSeconds = att.break_seconds;
  } else {
    const mins =
      att.daily_break_minutes ??
      att.break_minutes ??
      att.lunch_deducted_minutes ??
      att.lunch_deduction;
    if (typeof mins === 'number') {
      totalSeconds = Math.round(mins * 60);
    }
  }

  if (totalSeconds === null || totalSeconds < 0) return '--';
  if (totalSeconds === 0) return '0m';

  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  if (minutes > 0) {
    return seconds > 0 && minutes < 10 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }
  return `${seconds}s`;
};

const getAttendanceDateKey = (
  rec: AttendanceRecord,
  fallbackBranch: unknown
): string | null => {
  if (rec.date && /^\d{4}-\d{2}-\d{2}$/.test(String(rec.date).slice(0, 10)) && !rec.check_in_at) {
    return String(rec.date).slice(0, 10);
  }
  const raw = rec.check_in_at || rec.device_time || rec.created_at || rec.date;
  if (!raw) return null;
  const str = String(raw);
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const recTz = resolveBranchTimeZone(rec, fallbackBranch);
  return getLocalPartsInZone(str, recTz).date;
};

const isRotaActiveOnDate = (item: RotaItem, dateStr: string, dayOfWeek: number): boolean => {
  const start = String(item.start_date || '').slice(0, 10);
  const end = item.end_date ? String(item.end_date).slice(0, 10) : null;
  if (!start || dateStr < start) return false;
  if (end && dateStr > end) return false;
  if (item.excluded_dates?.includes(dateStr)) return false;
  if (Array.isArray(item.days_of_week) && item.days_of_week.length > 0) {
    return item.days_of_week.includes(dayOfWeek);
  }
  return true;
};

export const CalendarScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const { isUnfolded, horizontalPadding, paneGap } = useResponsiveLayout();
  const [rotaItems, setRotaItems] = useState<RotaItem[]>([]);
  const [leaveDays, setLeaveDays] = useState<LeaveDayEntry[]>([]);
  const [attendanceList, setAttendanceList] = useState<AttendanceRecord[]>([]);
  const [incomingPermissions, setIncomingPermissions] = useState<PermissionRequest[]>([]);
  const [myPermissions, setMyPermissions] = useState<PermissionRequest[]>([]);
  const [actingPermId, setActingPermId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const primaryBranchTz = useMemo(
    () => resolveBranchTimeZone(rotaItems[0], user?.branch),
    [rotaItems, user?.branch]
  );
  const todayStr = useMemo(() => getTodayInZone(primaryBranchTz), [primaryBranchTz]);
  const todayParts = useMemo(
    () => parsePlainDate(todayStr) || { year: 2026, month: 1, day: 1 },
    [todayStr]
  );

  const [viewMonth, setViewMonth] = useState<{ year: number; month: number }>(() => ({
    year: todayParts.year,
    month: todayParts.month,
  }));
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);

  const loadCalendarData = useCallback(async () => {
    setServerError(null);
    try {
      const [rotaRes, attendance, incPerms, ownPerms] = await Promise.all([
        leaveApi.getMyRotaWithLeave().catch(async () => {
          const rota = await api.getMyRota().catch(() => []);
          return { rota, leave_days: [] };
        }),
        api
          .getMyAttendance({ userId: user?.id, limit: 100 })
          .catch(() => [] as AttendanceRecord[]),
        permissionsApi.getIncomingRequests().catch(() => [] as PermissionRequest[]),
        permissionsApi.getMyRequests().catch(() => [] as PermissionRequest[]),
      ]);
      setRotaItems(rotaRes.rota || []);
      setLeaveDays(rotaRes.leave_days || []);
      setAttendanceList(attendance);
      setIncomingPermissions(incPerms);
      setMyPermissions(ownPerms);
    } catch (err: any) {
      setServerError(err.message || 'Unable to refresh calendar data.');
    }
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      loadCalendarData();
    }, [loadCalendarData])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadCalendarData();
    setRefreshing(false);
  };

  const changeMonth = (delta: number) => {
    setViewMonth((prev) => {
      const totalMonths = prev.year * 12 + (prev.month - 1) + delta;
      const nextYear = Math.floor(totalMonths / 12);
      const nextMonth = ((totalMonths % 12) + 12) % 12 + 1;
      return { year: nextYear, month: nextMonth };
    });
  };

  const jumpToToday = () => {
    setViewMonth({ year: todayParts.year, month: todayParts.month });
    setSelectedDate(todayStr);
  };

  const attendanceByDate = useMemo(() => {
    const map: Record<string, AttendanceRecord[]> = {};
    for (const rec of attendanceList) {
      const dateKey = getAttendanceDateKey(rec, user?.branch);
      if (!dateKey) continue;
      if (!map[dateKey]) map[dateKey] = [];
      map[dateKey].push(rec);
    }
    return map;
  }, [attendanceList, user?.branch]);

  const calendarCells = useMemo(() => {
    const { year, month } = viewMonth;
    const firstWeekday = getDayOfWeekPlain(toPlainDate(year, month, 1));
    const daysInMonth = getDaysInMonthPlain(year, month);

    const cells: Array<{
      key: string;
      dayNumber: number | null;
      dateStr: string | null;
      dayOfWeek: number;
    }> = [];

    for (let i = 0; i < firstWeekday; i += 1) {
      cells.push({ key: `pad-start-${i}`, dayNumber: null, dateStr: null, dayOfWeek: i });
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const dateStr = toPlainDate(year, month, day);
      cells.push({
        key: dateStr,
        dayNumber: day,
        dateStr,
        dayOfWeek: getDayOfWeekPlain(dateStr),
      });
    }

    while (cells.length % 7 !== 0) {
      cells.push({
        key: `pad-end-${cells.length}`,
        dayNumber: null,
        dateStr: null,
        dayOfWeek: cells.length % 7,
      });
    }

    return cells;
  }, [viewMonth]);

  const selectedDayOfWeek = useMemo(() => getDayOfWeekPlain(selectedDate), [selectedDate]);
  const isPastDay = selectedDate < todayStr;
  const isFutureDay = selectedDate > todayStr;
  const isTodaySelected = selectedDate === todayStr;

  const selectedShifts = useMemo(
    () => rotaItems.filter((item) => isRotaActiveOnDate(item, selectedDate, selectedDayOfWeek)),
    [rotaItems, selectedDate, selectedDayOfWeek]
  );

  const selectedAttendance = useMemo(
    () => attendanceByDate[selectedDate] || [],
    [attendanceByDate, selectedDate]
  );

  const selectedLeaves = useMemo(
    () => leaveDays.filter((item) => item.dates?.includes(selectedDate)),
    [leaveDays, selectedDate]
  );

  const selectedIncomingPerms = useMemo(
    () =>
      incomingPermissions.filter(
        (p) =>
          p.permission_date === selectedDate ||
          (p.status === 'pending_guard' && p.my_response_status === 'pending')
      ),
    [incomingPermissions, selectedDate]
  );

  const selectedMyPerms = useMemo(
    () => myPermissions.filter((p) => p.permission_date === selectedDate),
    [myPermissions, selectedDate]
  );

  const selectedOvertimeShifts = useMemo(
    () =>
      incomingPermissions.filter(
        (p) =>
          p.permission_date === selectedDate &&
          p.status === 'assigned' &&
          (!user?.id || p.assigned_guard_id === user.id)
      ),
    [incomingPermissions, selectedDate, user?.id]
  );

  const assignedOvertime = useMemo(
    () =>
      incomingPermissions.filter(
        (p) => p.status === 'assigned' && (!user?.id || p.assigned_guard_id === user.id)
      ),
    [incomingPermissions, user?.id]
  );

  const pendingIncomingCount = useMemo(
    () =>
      incomingPermissions.filter(
        (p) => p.status === 'pending_guard' && p.my_response_status === 'pending'
      ).length,
    [incomingPermissions]
  );

  const handlePermissionRespond = async (
    item: PermissionRequest,
    action: 'accept' | 'decline'
  ) => {
    setActingPermId(item.id);
    try {
      await permissionsApi.respondToRequest(item.id, action);
      await loadCalendarData();
      const itemTz = resolveBranchTimeZone(item, user?.branch);
      const rangeStr = formatShiftRangeInZone(item.start_time, item.end_time, itemTz, item.permission_date);
      AppAlert.alert(
        action === 'accept' ? 'Overtime Assigned' : 'Declined',
        action === 'accept'
          ? `You are assigned to cover ${item.guard_name} (${rangeStr}) as overtime.`
          : 'Your response was recorded. If all guards decline, Admin will resolve it.'
      );
    } catch (err: any) {
      AppAlert.alert('Error', err?.message || 'Action failed');
    } finally {
      setActingPermId(null);
    }
  };

  const getStatusBadgeVariant = (status?: string) => {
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
        title="Attendance Calendar"
        variant="profile"
        onPressBack={() => navigation.navigate('Home')}
        onPressQueue={() => navigation.navigate('More')}
        onPressProfile={() => navigation.navigate('More')}
      />

      {/* Schedule Header & My Leaves */}
      <View style={[styles.sectionHeader, styles.topScheduleBar, { paddingHorizontal: horizontalPadding }]}>
        <View style={{ flex: 1, marginRight: 8 }}>
          <Text style={styles.sectionTitle} numberOfLines={1}>
            {selectedDate === todayStr
              ? 'Calender'
              : formatPlainDate(selectedDate, {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                })}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <TouchableOpacity
            onPress={() => navigation.navigate('OvertimeDetails')}
            style={styles.overtimeHeaderBtn}
            accessibilityRole="button"
            accessibilityLabel="Overtime and Permissions"
            activeOpacity={0.85}
          >
            <MaterialCommunityIcons name="clock-plus-outline" size={17} color={theme.colors.textOnPrimary} style={{ marginRight: 5 }} />
            <Text style={styles.myLeavesHeaderBtnText}>
              Overtime{pendingIncomingCount > 0 ? ` (${pendingIncomingCount})` : ''}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => navigation.navigate('MyLeaves')}
            style={styles.myLeavesHeaderBtn}
            accessibilityRole="button"
            accessibilityLabel="View My Leaves"
            activeOpacity={0.85}
          >
            <MaterialCommunityIcons name="calendar-clock" size={18} color="#ffffff" style={{ marginRight: 6 }} />
            <Text style={styles.myLeavesHeaderBtnText}>My Leaves</Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: horizontalPadding, paddingBottom: Math.max(insets.bottom, 12) + 84 },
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
        {serverError && (
          <Card style={styles.errorCard}>
            <Text style={styles.errorText}>{serverError}</Text>
          </Card>
        )}

        {(() => {
          const calendarPane = (
            <Card style={styles.calendarCard}>
          <View style={styles.monthHeader}>
            <View style={styles.monthControls}>
              <Pressable
                onPress={() => changeMonth(-1)}
                accessibilityLabel="Previous month"
                style={({ pressed }) => [styles.navArrowBtn, pressed && styles.navArrowBtnPressed]}
              >
                {({ pressed }) => (
                  <MaterialCommunityIcons
                    name="chevron-left"
                    size={22}
                    color={pressed ? theme.colors.textOnInk : theme.colors.ink}
                  />
                )}
              </Pressable>

              <Text style={styles.monthTitle}>
                {MONTHS[viewMonth.month - 1]} {viewMonth.year}
              </Text>

              <Pressable
                onPress={() => changeMonth(1)}
                accessibilityLabel="Next month"
                style={({ pressed }) => [styles.navArrowBtn, pressed && styles.navArrowBtnPressed]}
              >
                {({ pressed }) => (
                  <MaterialCommunityIcons
                    name="chevron-right"
                    size={22}
                    color={pressed ? theme.colors.textOnInk : theme.colors.ink}
                  />
                )}
              </Pressable>
            </View>

            <Pressable
              onPress={jumpToToday}
              style={({ pressed }) => [styles.todayPill, pressed && styles.todayPillPressed]}
            >
              <Text style={styles.todayPillText}>Today</Text>
            </Pressable>
          </View>

          {/* Weekday Row */}
          <View style={styles.weekdaysRow}>
            {WEEKDAYS.map((day) => (
              <Text key={day} style={styles.weekdayLabel}>
                {day}
              </Text>
            ))}
          </View>

          {/* Days Grid */}
          <View style={styles.daysGrid}>
            {calendarCells.map((cell) => {
              if (!cell.dateStr || cell.dayNumber === null) {
                return <View key={cell.key} style={styles.dayCellEmpty} />;
              }

              const isSelected = cell.dateStr === selectedDate;
              const isToday = cell.dateStr === todayStr;
              const dayAtt = attendanceByDate[cell.dateStr] || [];
              const hasShift = rotaItems.some((item) =>
                isRotaActiveOnDate(item, cell.dateStr!, cell.dayOfWeek)
              );
              const dayLeaves = leaveDays.filter((l) => l.dates?.includes(cell.dateStr!));
              const hasApprovedLeave = dayLeaves.some((l) => l.status === 'approved');
              const hasPendingLeave = dayLeaves.some((l) => l.status === 'pending');

              const hasAbsent = dayAtt.some((a) => a.status === 'absent');
              const hasPresent = dayAtt.some(
                (a) => a.status === 'present' || a.status === 'checked_in' || a.status === 'in_progress'
              );
              const hasLate = dayAtt.some((a) => a.status === 'late' || a.status === 'half_day');

              return (
                <Pressable
                  key={cell.key}
                  onPress={() => setSelectedDate(cell.dateStr!)}
                  style={({ pressed }) => [
                    styles.dayCell,
                    isToday && !isSelected && styles.dayCellToday,
                    isSelected && styles.dayCellSelected,
                    pressed && !isSelected && styles.dayCellPressed,
                  ]}
                >
                  {({ pressed }) => (
                    <>
                      <Text
                        style={[
                          styles.dayText,
                          isToday && !isSelected && styles.dayTextToday,
                          (isSelected || pressed) && styles.dayTextSelected,
                        ]}
                      >
                        {cell.dayNumber}
                      </Text>

                      <View style={styles.dotsRow}>
                        {(hasPresent || hasLate || hasAbsent) ? (
                          <View
                            style={[
                              styles.statusDot,
                              hasAbsent
                                ? styles.dotDanger
                                : hasLate
                                  ? styles.dotWarning
                                  : styles.dotSuccess,
                              isSelected && styles.dotOnSelected,
                            ]}
                          />
                        ) : hasApprovedLeave ? (
                          <View
                            style={[
                              styles.statusDot,
                              styles.dotApprovedLeave,
                              isSelected && styles.dotOnSelected,
                            ]}
                          />
                        ) : hasPendingLeave ? (
                          <View
                            style={[
                              styles.statusDot,
                              styles.dotPendingLeave,
                              isSelected && styles.dotOnSelected,
                            ]}
                          />
                        ) : hasShift ? (
                          <View
                            style={[
                              styles.statusDot,
                              styles.dotScheduled,
                              isSelected && styles.dotOnSelected,
                            ]}
                          />
                        ) : null}
                      </View>
                    </>
                  )}
                </Pressable>
              );
            })}
          </View>

          {/* Legend */}
          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, styles.dotSuccess]} />
              <Text style={styles.legendText}>Present</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, styles.dotApprovedLeave]} />
              <Text style={styles.legendText}>Approved Leave</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, styles.dotPendingLeave]} />
              <Text style={styles.legendText}>Pending Leave</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, styles.dotScheduled]} />
              <Text style={styles.legendText}>Shift</Text>
            </View>
          </View>
        </Card>
          );
          const selectedDayContextLabel = isTodaySelected
            ? 'Today'
            : isPastDay
              ? 'Past Attendance'
              : 'Assigned Shift';

          const selectedDayFormatted = formatPlainDate(selectedDate, {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          });

          const showAttendanceCards = !isFutureDay && selectedAttendance.length > 0;
          const showPastScheduledFallback =
            isPastDay && selectedAttendance.length === 0 && selectedShifts.length > 0;
          const showShiftCards = (isFutureDay || isTodaySelected) && selectedShifts.length > 0;

          const hasAnyDayDetails =
            selectedLeaves.length > 0 ||
            showAttendanceCards ||
            showPastScheduledFallback ||
            showShiftCards ||
            selectedOvertimeShifts.length > 0 ||
            selectedIncomingPerms.length > 0 ||
            selectedMyPerms.length > 0;

          const detailsPane = (
            <>
        <View style={styles.selectedDayHeader}>
          <Text style={styles.selectedDayDateText}>{selectedDayFormatted}</Text>
          <View style={styles.selectedDayContextPill}>
            <Text style={styles.selectedDayContextText}>{selectedDayContextLabel}</Text>
          </View>
        </View>

        {/* Leave Detail Cards for Selected Date */}
        {selectedLeaves.length > 0 &&
          selectedLeaves.map((lv) => (
            <Card key={lv.id} style={styles.detailCard} highlightBorder>
              <View style={styles.detailTopRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.detailTitle}>{lv.leave_type_name}</Text>
                  <Text style={styles.detailSub}>
                    {lv.is_half_day
                      ? 'Half Day Leave'
                      : `${lv.dates.length} ${lv.dates.length === 1 ? 'Day' : 'Days'} (${lv.start_date} to ${lv.end_date})`}
                  </Text>
                </View>
                <Badge
                  label={lv.status === 'approved' ? 'Approved Leave' : 'Pending Leave'}
                  variant={lv.status === 'approved' ? 'success' : 'warning'}
                />
              </View>
            </Card>
          ))}

        {/* Attendance Details (Past Days & Today): Check In, Check Out, Break Time, Hours */}
        {showAttendanceCards &&
          selectedAttendance.map((att) => {
            const attTz = resolveBranchTimeZone(att, user?.branch);
            return (
            <Card key={att.id} style={styles.detailCard} highlightBorder>
              <View style={styles.detailTopRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.detailTitle}>
                    {att.shift?.name || 'Recorded Attendance'}
                  </Text>
                  <Text style={styles.detailSub}>
                    {att.shift?.branch?.name || att.branch?.name || user?.branch?.name || 'Assigned Site'}
                  </Text>
                </View>
                <Badge
                  label={att.status.replace('_', ' ')}
                  variant={getStatusBadgeVariant(att.status)}
                />
              </View>

              <View style={styles.attGrid}>
                <View style={styles.attMetric}>
                  <Text style={styles.attMetricLabel}>Check In</Text>
                  <Text style={styles.attMetricValue}>
                    {formatTimeShort(att.check_in_at || att.check_in_time, attTz)}
                  </Text>
                </View>
                <View style={styles.attMetric}>
                  <Text style={styles.attMetricLabel}>Check Out</Text>
                  <Text style={styles.attMetricValue}>
                    {formatTimeShort(att.check_out_at || att.check_out_time, attTz)}
                  </Text>
                </View>
                <View style={styles.attMetric}>
                  <Text style={styles.attMetricLabel}>Break Time</Text>
                  <Text style={styles.attMetricValue}>{formatBreakDuration(att)}</Text>
                </View>
                <View style={styles.attMetric}>
                  <Text style={styles.attMetricLabel}>Hours</Text>
                  <Text style={styles.attMetricValue}>
                    {att.hours_worked !== undefined && att.hours_worked !== null
                      ? `${Number(att.hours_worked).toFixed(1)}h`
                      : '--'}
                  </Text>
                </View>
              </View>
            </Card>
            );
          })}

        {/* Past Day with Scheduled Shift but no Recorded Attendance */}
        {showPastScheduledFallback &&
          selectedShifts.map((item) => {
            const itemTz = resolveBranchTimeZone(item, item.shift, user?.branch);
            return (
            <Card key={`past-shift-${item.id}`} style={styles.detailCard}>
              <View style={styles.detailTopRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.detailTitle}>{item.shift.name}</Text>
                  <Text style={styles.detailSub}>
                    {item.shift.branch?.name || 'Site Assignment'} • {formatShiftRangeInZone(item.shift.start_time, item.shift.end_time, itemTz, selectedDate)}
                  </Text>
                </View>
                <Badge label="No Log" variant="neutral" />
              </View>

              <View style={styles.attGrid}>
                <View style={styles.attMetric}>
                  <Text style={styles.attMetricLabel}>Check In</Text>
                  <Text style={styles.attMetricValue}>--:--</Text>
                </View>
                <View style={styles.attMetric}>
                  <Text style={styles.attMetricLabel}>Check Out</Text>
                  <Text style={styles.attMetricValue}>--:--</Text>
                </View>
                <View style={styles.attMetric}>
                  <Text style={styles.attMetricLabel}>Break Time</Text>
                  <Text style={styles.attMetricValue}>
                    {item.shift.lunch_deduction_minutes
                      ? `${item.shift.lunch_deduction_minutes}m`
                      : '0m'}
                  </Text>
                </View>
                <View style={styles.attMetric}>
                  <Text style={styles.attMetricLabel}>Hours</Text>
                  <Text style={styles.attMetricValue}>--</Text>
                </View>
              </View>
            </Card>
            );
          })}

        {/* Empty State */}
        {!hasAnyDayDetails ? (
          <Card style={styles.emptyCard}>
            <MaterialCommunityIcons
              name="calendar-blank-outline"
              size={34}
              color={theme.colors.textDim}
            />
            <Text style={styles.emptyTitle}>
              {isFutureDay
                ? 'No shifts assigned on this day'
                : isPastDay
                  ? 'No attendance recorded on this day'
                  : 'No shifts or logs on this day'}
            </Text>
            <Text style={styles.emptySubtitle}>
              Select another highlighted date or pull down to sync your latest rota.
            </Text>
          </Card>
        ) : (
          showShiftCards &&
          selectedShifts.map((item) => {
            const itemTz = resolveBranchTimeZone(item, item.shift, user?.branch);
            return (
            <Card key={item.id} style={styles.detailCard}>
              <View style={styles.detailTopRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.detailTitle}>{item.shift.name}</Text>
                  <Text style={styles.detailSub}>
                    {item.shift.branch?.name || 'Site Assignment'}
                  </Text>
                </View>
                <Badge
                  label={item.shift.check_type === 'qr' ? 'QR Check' : 'GPS Check'}
                  variant="neutral"
                />
              </View>

              <View style={styles.shiftMetaRow}>
                <View style={styles.metaChip}>
                  <MaterialCommunityIcons
                    name="clock-outline"
                    size={15}
                    color={theme.colors.primary}
                  />
                  <Text style={styles.metaChipText}>
                    {formatShiftRangeInZone(item.shift.start_time, item.shift.end_time, itemTz, selectedDate)}
                  </Text>
                </View>

                <View style={styles.metaChip}>
                  <MaterialCommunityIcons
                    name="silverware-fork-knife"
                    size={15}
                    color={theme.colors.ink}
                  />
                  <Text style={styles.metaChipText}>
                    {item.shift.lunch_deduction_minutes}m break
                  </Text>
                </View>
              </View>
            </Card>
            );
          })
        )}

        {/* Overtime Shifts (styled like regular shifts, directly below regular shifts) */}
        {selectedOvertimeShifts.map((ot) => {
          const otTz = resolveBranchTimeZone(ot, user?.branch);
          return (
          <Card key={`ot-shift-${ot.id}`} style={styles.detailCard}>
            <View style={styles.detailTopRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.detailTitle}>
                  Overtime Shift{ot.shift_name ? ` (${ot.shift_name})` : ''}
                </Text>
                <Text style={styles.detailSub}>
                  {ot.branch_name || 'Site Assignment'} • Covering {ot.guard_name}
                </Text>
              </View>
              <Badge label="Overtime Shift" variant="success" />
            </View>

            <View style={styles.shiftMetaRow}>
              <View style={styles.metaChip}>
                <MaterialCommunityIcons
                  name="clock-outline"
                  size={15}
                  color={theme.colors.primary}
                />
                <Text style={styles.metaChipText}>
                  {formatShiftRangeInZone(ot.start_time, ot.end_time, otTz, ot.permission_date)}
                </Text>
              </View>

              <View style={styles.metaChip}>
                <MaterialCommunityIcons
                  name="timer-outline"
                  size={15}
                  color={theme.colors.ink}
                />
                <Text style={styles.metaChipText}>{ot.hours}h overtime</Text>
              </View>
            </View>
          </Card>
          );
        })}

        {/* Incoming Cover / Overtime Requests (styled like shift info cards) */}
        {selectedIncomingPerms.map((p) => {
          const canAct = p.status === 'pending_guard' && p.my_response_status === 'pending';
          const permTz = resolveBranchTimeZone(p, user?.branch);
          return (
            <Card key={`inc-${p.id}`} style={styles.detailCard}>
              <View style={styles.detailTopRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.detailTitle}>
                    Cover Request: {p.guard_name}
                  </Text>
                  <Text style={styles.detailSub}>
                    {p.shift_name || 'Branch Shift'} • {p.permission_date}
                  </Text>
                </View>
                <Badge
                  label={canAct ? 'Overtime Offer' : p.status.replace('_', ' ')}
                  variant={canAct ? 'warning' : 'neutral'}
                />
              </View>

              <View style={styles.shiftMetaRow}>
                <View style={styles.metaChip}>
                  <MaterialCommunityIcons
                    name="clock-outline"
                    size={15}
                    color={theme.colors.primary}
                  />
                  <Text style={styles.metaChipText}>
                    {formatShiftRangeInZone(p.start_time, p.end_time, permTz, p.permission_date)}
                  </Text>
                </View>

                <View style={styles.metaChip}>
                  <MaterialCommunityIcons
                    name="timer-outline"
                    size={15}
                    color={theme.colors.ink}
                  />
                  <Text style={styles.metaChipText}>{p.hours}h</Text>
                </View>
              </View>

              {!!p.reason && (
                <Text style={styles.otReasonText}>Reason: {p.reason}</Text>
              )}

              {canAct && (
                <View style={styles.otActionsRow}>
                  <TouchableOpacity
                    style={styles.otDeclineBtn}
                    disabled={actingPermId === p.id}
                    onPress={() => handlePermissionRespond(p, 'decline')}
                  >
                    <Text style={styles.otDeclineText}>Reject</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.otAcceptBtn}
                    disabled={actingPermId === p.id}
                    onPress={() => handlePermissionRespond(p, 'accept')}
                  >
                    {actingPermId === p.id ? (
                      <ActivityIndicator size="small" color={theme.colors.textOnPrimary} />
                    ) : (
                      <Text style={styles.otAcceptText}>Accept (Overtime)</Text>
                    )}
                  </TouchableOpacity>
                </View>
              )}
            </Card>
          );
        })}

        {/* My Permission / Overtime Requests (styled like shift info cards) */}
        {selectedMyPerms.map((p) => (
          <Card key={`my-${p.id}`} style={styles.detailCard}>
            <View style={styles.detailTopRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.detailTitle}>
                  My {p.duration_type === 'half_day' ? 'Half Day' : `${p.hours}h`} Request
                </Text>
                <Text style={styles.detailSub}>
                  {p.request_number}
                  {p.assigned_guard_name ? ` • Covered by ${p.assigned_guard_name}` : ''}
                </Text>
              </View>
              <Badge
                label={
                  p.status === 'assigned'
                    ? 'Covered'
                    : p.status === 'needs_admin'
                    ? 'Sent to Admin'
                    : p.status === 'resolved'
                    ? 'Resolved'
                    : p.status.replace('_', ' ')
                }
                variant={
                  p.status === 'assigned' || p.status === 'resolved'
                    ? 'success'
                    : p.status === 'needs_admin'
                    ? 'danger'
                    : 'warning'
                }
              />
            </View>

            <View style={styles.shiftMetaRow}>
              <View style={styles.metaChip}>
                <MaterialCommunityIcons
                  name="clock-outline"
                  size={15}
                  color={theme.colors.primary}
                />
                <Text style={styles.metaChipText}>
                  {formatShiftRangeInZone(p.start_time, p.end_time, resolveBranchTimeZone(p, user?.branch), p.permission_date)}
                </Text>
              </View>

              <View style={styles.metaChip}>
                <MaterialCommunityIcons
                  name="timer-outline"
                  size={15}
                  color={theme.colors.ink}
                />
                <Text style={styles.metaChipText}>{p.hours}h</Text>
              </View>
            </View>
          </Card>
        ))}

        {/* Assigned Overtime Shifts (copy from OvertimeDetailsScreen) */}
        <View style={styles.assignedOtSection}>
          <Text style={styles.assignedOtTitle}>Assigned Overtime Shifts</Text>
          {assignedOvertime.length === 0 ? (
            <Card style={styles.emptyCard}>
              <MaterialCommunityIcons
                name="clock-check-outline"
                size={38}
                color={theme.colors.textDim}
              />
              <Text style={styles.emptyTitle}>No overtime shifts assigned yet</Text>
              <Text style={styles.emptySubtitle}>
                Accepted overtime cover requests will appear here.
              </Text>
            </Card>
          ) : (
            assignedOvertime.map((item) => (
              <Card key={`ot-assigned-${item.id}`} style={styles.detailCard}>
                <View style={styles.detailTopRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.detailTitle}>
                      Overtime Shift{item.shift_name ? ` (${item.shift_name})` : ''}
                    </Text>
                    <Text style={styles.detailSub}>
                      {item.branch_name || 'Site Assignment'} • Covering {item.guard_name}
                    </Text>
                  </View>
                  <Badge label="Overtime" variant="success" />
                </View>

                <View style={styles.shiftMetaRow}>
                  <View style={styles.metaChip}>
                    <MaterialCommunityIcons
                      name="calendar-outline"
                      size={15}
                      color={theme.colors.primary}
                    />
                    <Text style={styles.metaChipText}>{item.permission_date}</Text>
                  </View>
                  <View style={styles.metaChip}>
                    <MaterialCommunityIcons
                      name="clock-outline"
                      size={15}
                      color={theme.colors.primary}
                    />
                    <Text style={styles.metaChipText}>
                      {formatShiftRangeInZone(item.start_time, item.end_time, resolveBranchTimeZone(item, user?.branch), item.permission_date)}
                    </Text>
                  </View>
                  <View style={styles.metaChip}>
                    <MaterialCommunityIcons
                      name="timer-outline"
                      size={15}
                      color={theme.colors.ink}
                    />
                    <Text style={styles.metaChipText}>{item.hours}h OT</Text>
                  </View>
                </View>
              </Card>
            ))
          )}
        </View>
            </>
          );

          if (isUnfolded) {
            return (
              <View style={[styles.splitLayoutRow, { gap: paneGap }]}>
                <View style={styles.splitLeftPane}>{calendarPane}</View>
                <View style={styles.splitRightPane}>{detailsPane}</View>
              </View>
            );
          }

          return (
            <>
              {calendarPane}
              {detailsPane}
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
  calendarCard: {
    marginBottom: theme.spacing.lg,
  },
  monthHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing.md,
  },
  monthControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  navArrowBtn: {
    width: 34,
    height: 34,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  navArrowBtnPressed: {
    backgroundColor: theme.colors.ink,
    borderColor: theme.colors.ink,
  },
  monthTitle: {
    fontSize: theme.typography.fontSizes.md,
    fontWeight: '800',
    color: theme.colors.ink,
    minWidth: 136,
    textAlign: 'center',
  },
  todayPill: {
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 6,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.ink,
  },
  todayPillPressed: {
    backgroundColor: theme.colors.primary,
  },
  todayPillText: {
    color: theme.colors.textOnInk,
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '700',
  },
  weekdaysRow: {
    flexDirection: 'row',
    marginBottom: theme.spacing.sm,
  },
  weekdayLabel: {
    flex: 1,
    textAlign: 'center',
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '700',
    color: theme.colors.textDim,
    textTransform: 'uppercase',
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCellEmpty: {
    width: '14.2857%',
    height: 46,
  },
  dayCell: {
    width: '14.2857%',
    height: 46,
    borderRadius: theme.borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 2,
  },
  dayCellToday: {
    borderWidth: 1.5,
    borderColor: theme.colors.ink,
  },
  dayCellSelected: {
    backgroundColor: theme.colors.primary,
  },
  dayCellPressed: {
    backgroundColor: theme.colors.ink,
  },
  dayText: {
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '600',
    color: theme.colors.ink,
  },
  dayTextToday: {
    fontWeight: '800',
  },
  dayTextSelected: {
    color: theme.colors.textOnPrimary,
    fontWeight: '800',
  },
  dotsRow: {
    height: 6,
    marginTop: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  statusDot: {
    width: 5,
    height: 5,
    borderRadius: theme.borderRadius.full,
  },
  dotSuccess: {
    backgroundColor: theme.colors.success,
  },
  dotWarning: {
    backgroundColor: theme.colors.warning,
  },
  dotDanger: {
    backgroundColor: theme.colors.primary,
  },
  dotApprovedLeave: {
    backgroundColor: '#00b4d8',
  },
  dotPendingLeave: {
    backgroundColor: '#f59e0b',
  },
  dotScheduled: {
    backgroundColor: theme.colors.ink,
  },
  dotOnSelected: {
    backgroundColor: theme.colors.textOnPrimary,
  },
  legendRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: theme.spacing.md,
    paddingTop: theme.spacing.md,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: theme.borderRadius.full,
  },
  selectedDayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: theme.spacing.sm,
  },
  selectedDayDateText: {
    fontSize: theme.typography.fontSizes.base,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  selectedDayContextPill: {
    backgroundColor: theme.colors.inkMuted,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: theme.borderRadius.full,
  },
  selectedDayContextText: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  legendText: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textMuted,
    fontWeight: '600',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing.md,
  },
  topScheduleBar: {
    marginTop: theme.spacing.md,
    marginBottom: theme.spacing.xs,
  },
  sectionTitle: {
    fontSize: theme.typography.fontSizes.md,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  myLeavesHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  myLeavesHeaderBtnText: {
    fontSize: 14,
    color: theme.colors.textOnPrimary,
    fontWeight: '700',
  },
  detailCard: {
    marginBottom: theme.spacing.md,
  },
  detailTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: theme.spacing.sm,
  },
  detailTitle: {
    fontSize: theme.typography.fontSizes.base,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  detailSub: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  attGrid: {
    flexDirection: 'row',
    backgroundColor: theme.colors.backgroundDarker,
    borderRadius: theme.borderRadius.sm,
    padding: theme.spacing.sm,
    marginTop: theme.spacing.xs,
  },
  attMetric: {
    flex: 1,
    alignItems: 'center',
  },
  attMetricLabel: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textDim,
  },
  attMetricValue: {
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '800',
    color: theme.colors.ink,
    marginTop: 2,
  },
  shiftMetaRow: {
    flexDirection: 'row',
    gap: theme.spacing.base,
    marginTop: theme.spacing.xs,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.colors.backgroundDarker,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 5,
    borderRadius: theme.borderRadius.sm,
  },
  metaChipText: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '700',
    color: theme.colors.ink,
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
  // Floating Apply Leave Button Styles
  floatingButtonContainer: {
    position: 'absolute',
    right: 18,
    zIndex: 50,
    elevation: 10,
  },
  floatingLeaveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.leaveAction,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 28,
    shadowColor: theme.colors.leaveAction,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.38,
    shadowRadius: 8,
    elevation: 8,
  },
  floatingLeaveBtnPressed: {
    backgroundColor: theme.colors.leaveActionHover,
    transform: [{ scale: 0.96 }],
  },
  floatingLeaveIcon: {
    marginRight: 6,
  },
  floatingLeaveText: {
    color: theme.colors.textOnPrimary,
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  // Apply Leave Modal Styles
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'flex-end',
  },
  modalDismissArea: {
    flex: 1,
  },
  modalSheet: {
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
    maxHeight: '88%',
  },
  modalTopHandle: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: theme.colors.border,
    alignSelf: 'center',
    marginBottom: 16,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  modalTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  modalIconBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: theme.colors.leaveAction,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: theme.colors.text,
  },
  modalSubtitle: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: 1,
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: theme.colors.backgroundDarker,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalErrorBox: {
    backgroundColor: theme.colors.dangerBg,
    borderWidth: 1,
    borderColor: theme.colors.dangerBorder,
    borderRadius: 8,
    padding: 8,
    marginBottom: 12,
  },
  modalErrorText: {
    color: theme.colors.danger,
    fontSize: 12,
    fontWeight: '600',
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.text,
    marginBottom: 6,
    marginTop: 10,
  },
  leaveTypeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 4,
  },
  leaveTypeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.backgroundDarker,
    gap: 6,
  },
  leaveTypeChipSelected: {
    backgroundColor: theme.colors.leaveAction,
    borderColor: theme.colors.leaveAction,
  },
  leaveTypeChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  leaveTypeChipTextSelected: {
    color: '#ffffff',
    fontWeight: '700',
  },
  dateInputsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  dateInputCol: {
    flex: 1,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 44,
  },
  textInput: {
    flex: 1,
    color: theme.colors.text,
    fontSize: 13,
    fontWeight: '600',
    padding: 0,
  },
  textAreaInput: {
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 10,
    padding: 10,
    minHeight: 70,
    color: theme.colors.text,
    fontSize: 13,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 20,
    marginBottom: 8,
  },
  cancelBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.backgroundDarker,
  },
  cancelBtnText: {
    color: theme.colors.textMuted,
    fontSize: 14,
    fontWeight: '600',
  },
  submitBtn: {
    flex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 46,
    borderRadius: 12,
    backgroundColor: theme.colors.leaveAction,
  },
  submitBtnDisabled: {
    opacity: 0.6,
  },
  submitBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  overtimeHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.ink,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  otReasonText: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: 8,
  },
  otActionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  otDeclineBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    backgroundColor: theme.colors.backgroundDarker,
  },
  otDeclineText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.text,
  },
  otAcceptBtn: {
    flex: 1.4,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
  },
  otAcceptText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.textOnPrimary,
  },
  assignedOtSection: {
    marginTop: 6,
    gap: 10,
  },
  assignedOtTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
  },
});
