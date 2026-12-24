import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { clientApi } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type {
  ClientApprovedIncidentItem,
  ClientBranchItem,
  ClientOpenExceptionItem,
} from '../types';
import { Modal } from '../components/common/Modal';
import { CLIENT_DASHBOARD_REFRESH_EVENT } from '../features/notifications/NotificationBell';
import { usePageVisible } from './dashboard/clockStore';
import { useInView } from './dashboard/useInView';
import { WidgetErrorBoundary } from './dashboard/WidgetErrorBoundary';
import { DashboardTopBar } from './dashboard/DashboardTopBar';
import { StatsCard } from './dashboard/StatsCard';
import { GlobeStage } from './dashboard/GlobeStage';
import { OpenExceptionsCard } from './dashboard/OpenExceptionsCard';
import { MyRequestsCard } from './dashboard/MyRequestsCard';
import { GuardsOnDutyCard, type LiveOnDutyRow } from './dashboard/GuardsOnDutyCard';
import { HoursDeliveredCard, type HoursBarBucket } from './dashboard/HoursDeliveredCard';
import { NewRequestModal } from './dashboard/NewRequestModal';
import {
  getTimeRangeBounds,
  isApprovedClientIncident,
  isSafeClientException,
  isTimestampWithinMs,
  type DashboardFilters,
  type TimeRangeFilter,
} from './dashboard/dashboardTypes';
import {
  buildBranchTimeZoneMap,
  formatDateTimeInZone,
  formatPlainDate,
  formatTimeInZone,
  formatViewerLocalTooltip,
  getBranchTimeZone,
  getLocalPartsInZone,
  getPlainDayMonthSlash,
  getPlainWeekdayShort,
  getShortZoneLabel,
  getUniqueBranchTimeZones,
  getViewerTimeZone,
  resolveRecordTimeZone,
} from '../utils/timezone';
import type { AttendanceDayBar } from './dashboard/AttendanceCard';
import './dashboard/dashboard.css';

const LazyAttendanceCard = lazy(() => import('./dashboard/AttendanceCard'));
const LazyRecentIncidentsCard = lazy(() => import('./dashboard/RecentIncidentsCard'));

const TIME_RANGE_STORAGE_KEY = 'rsg_client_dashboard_time_range';

function readStoredTimeRange(): TimeRangeFilter {
  try {
    const val = localStorage.getItem(TIME_RANGE_STORAGE_KEY);
    if (val === 'today' || val === '7d' || val === '30d') return val;
  } catch {
    // Ignore storage errors
  }
  return '7d';
}

function writeStoredTimeRange(range: TimeRangeFilter): void {
  try {
    localStorage.setItem(TIME_RANGE_STORAGE_KEY, range);
  } catch {
    // Ignore storage errors
  }
}

function formatHmsTime(ms: number): string {
  return formatTimeInZone(new Date(ms), getViewerTimeZone(), { includeSeconds: true });
}

function getErrMessage(err: unknown): string | null {
  if (!err) return null;
  if (typeof err === 'object' && 'message' in err && typeof (err as any).message === 'string') {
    return (err as any).message;
  }
  return 'Unable to load widget data.';
}

const BottomCardSkeleton: React.FC = () => (
  <section className="cp-card cp-bottom-card" aria-hidden="true">
    <div className="cp-panel-header">
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <div className="cp-skel" style={{ width: '140px', height: '16px' }} />
        <div className="cp-skel" style={{ width: '175px', height: '12px' }} />
      </div>
      <div className="cp-skel" style={{ width: '74px', height: '24px' }} />
    </div>
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
      <div className="cp-skel" style={{ width: '100%', height: '48px' }} />
      <div className="cp-skel" style={{ width: '100%', height: '48px' }} />
      <div className="cp-skel" style={{ width: '82%', height: '48px' }} />
    </div>
  </section>
);

const DashboardInner: React.FC = () => {
  const { client, user } = useAuth();
  const currentUser = user || client;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isTabVisible = usePageVisible();

  const [filters, setFilters] = useState<DashboardFilters>(() => ({
    branchId: '',
    timeRange: readStoredTimeRange(),
  }));
  const [rangeRefreshTick, setRangeRefreshTick] = useState(0);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number>(0);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const [refreshToast, setRefreshToast] = useState<string | null>(null);
  const [isRangeTransitioning, setIsRangeTransitioning] = useState(false);

  const [newRequestModalOpen, setNewRequestModalOpen] = useState(false);
  const [newRequestDefaultBranch, setNewRequestDefaultBranch] = useState<string>('');
  const [exceptionsModalOpen, setExceptionsModalOpen] = useState(false);

  const toastTimerRef = useRef<number | null>(null);
  const { ref: bottomRowRef, inView: bottomRowInView } = useInView('140px');

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const handleChangeFilters = useCallback((next: Partial<DashboardFilters>) => {
    setFilters((prev) => {
      if (next.timeRange && next.timeRange !== prev.timeRange) {
        writeStoredTimeRange(next.timeRange);
        setIsRangeTransitioning(true);
      }
      return { ...prev, ...next };
    });
  }, []);

  // ── 1. Core Dashboard & Branches (Live, 12s exceptions polling / 30s branches while visible) ─
  const dashboardQuery = useQuery({
    queryKey: ['clientDashboardSummary'],
    queryFn: () => clientApi.getDashboard(),
    refetchInterval: isTabVisible ? 12_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });

  const branchesQuery = useQuery({
    queryKey: ['clientDashboardBranches'],
    queryFn: () => clientApi.getBranches(),
    refetchInterval: isTabVisible ? 30_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 20_000,
  });

  const allBranches = useMemo(
    () => (Array.isArray(branchesQuery.data) ? branchesQuery.data : []),
    [branchesQuery.data]
  );

  const branchTzMap = useMemo(() => buildBranchTimeZoneMap(allBranches), [allBranches]);

  const selectedBranchObj = useMemo(
    () => allBranches.find((b) => b.id === filters.branchId) ?? null,
    [allBranches, filters.branchId]
  );

  const activeDashboardTz = useMemo(() => {
    if (selectedBranchObj) return getBranchTimeZone(selectedBranchObj);
    const unique = getUniqueBranchTimeZones(allBranches);
    if (unique.length === 1) return unique[0];
    return undefined;
  }, [selectedBranchObj, allBranches]);

  const rangeBounds = useMemo(
    () => getTimeRangeBounds(filters.timeRange, new Date(), activeDashboardTz),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filters.timeRange, rangeRefreshTick, activeDashboardTz]
  );

  // ── 2. Attendance & Hours Range Query (Current + Previous period, 60s) ────
  const attendanceRangeQuery = useQuery({
    queryKey: [
      'clientDashboardAttendanceRange',
      filters.timeRange,
      rangeBounds.prevApiStartYmd,
      rangeBounds.apiEndYmd,
      filters.branchId || 'all',
    ],
    queryFn: async () => {
      const [currentRes, prevRes] = await Promise.all([
        clientApi.getAttendance({
          start_date: rangeBounds.apiStartYmd,
          end_date: rangeBounds.apiEndYmd,
          branch_id: filters.branchId || undefined,
        }),
        clientApi.getAttendance({
          start_date: rangeBounds.prevApiStartYmd,
          end_date: rangeBounds.prevApiEndYmd,
          branch_id: filters.branchId || undefined,
        }),
      ]);
      return { currentRes, prevRes };
    },
    refetchInterval: isTabVisible ? 60_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  // ── 3. Client Requests (45s polling, shared key with NotificationBell) ────
  const requestsQuery = useQuery({
    queryKey: ['clientDashboardRequests'],
    queryFn: () => clientApi.getRequests(),
    refetchInterval: isTabVisible ? 45_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });

  // ── 4. Approved Incidents (60s polling, lazy when bottom row enters view) ─
  const incidentsQuery = useQuery({
    queryKey: [
      'clientDashboardIncidents',
      filters.timeRange,
      rangeBounds.apiStartYmd,
      rangeBounds.apiEndYmd,
      filters.branchId || 'all',
    ],
    queryFn: () =>
      clientApi.getIncidents({
        start_date: rangeBounds.apiStartYmd,
        end_date: rangeBounds.apiEndYmd,
        branch_id: filters.branchId || undefined,
      }),
    enabled: bottomRowInView,
    refetchInterval: isTabVisible && bottomRowInView ? 60_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  useEffect(() => {
    if (!attendanceRangeQuery.isFetching) {
      setIsRangeTransitioning(false);
    }
  }, [attendanceRangeQuery.isFetching]);

  // Track lastUpdatedAt ONLY when real data arrives
  const latestDataUpdatedAt = Math.max(
    dashboardQuery.dataUpdatedAt,
    branchesQuery.dataUpdatedAt,
    attendanceRangeQuery.dataUpdatedAt,
    requestsQuery.dataUpdatedAt,
    incidentsQuery.dataUpdatedAt
  );

  useEffect(() => {
    if (latestDataUpdatedAt > 0) {
      setLastUpdatedAt((prev) => (latestDataUpdatedAt > prev ? latestDataUpdatedAt : prev));
    }
  }, [latestDataUpdatedAt]);

  const isAnyFetching =
    dashboardQuery.isFetching ||
    branchesQuery.isFetching ||
    attendanceRangeQuery.isFetching ||
    requestsQuery.isFetching ||
    incidentsQuery.isFetching;

  // Manual Refresh: refetches every widget, globe, weather & notifications
  const handleManualRefresh = useCallback(async () => {
    if (isManualRefreshing) return;
    setIsManualRefreshing(true);
    setRangeRefreshTick((t) => t + 1);
    window.dispatchEvent(new Event(CLIENT_DASHBOARD_REFRESH_EVENT));

    try {
      const results = await Promise.allSettled([
        dashboardQuery.refetch(),
        branchesQuery.refetch(),
        attendanceRangeQuery.refetch(),
        requestsQuery.refetch(),
        incidentsQuery.refetch(),
        queryClient.invalidateQueries({ queryKey: ['clientWeather'] }),
        queryClient.invalidateQueries({ queryKey: ['clientWeatherApprox'] }),
        queryClient.invalidateQueries({ queryKey: ['clientWeatherPlace'] }),
        queryClient.invalidateQueries({ queryKey: ['clientNotificationsIncidents'] }),
      ]);

      const anySuccess = results.some(
        (r) =>
          r.status === 'fulfilled' &&
          (!r.value || typeof r.value !== 'object' || !('isError' in r.value) || !(r.value as any).isError)
      );

      if (anySuccess) {
        const now = Date.now();
        setLastUpdatedAt(now);
        setRefreshToast(`Updated ${formatHmsTime(now)}`);
        if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = window.setTimeout(() => {
          setRefreshToast(null);
          toastTimerRef.current = null;
        }, 3500);
      }
    } finally {
      setIsManualRefreshing(false);
    }
  }, [
    isManualRefreshing,
    dashboardQuery,
    branchesQuery,
    attendanceRangeQuery,
    requestsQuery,
    incidentsQuery,
    queryClient,
  ]);

  // ── Derived Live Data (Branches, Guards on Duty, Safe Open Exceptions) ────
  const handleSelectBranchFromGlobe = useCallback(
    (branch: ClientBranchItem | null) => {
      handleChangeFilters({ branchId: branch ? branch.id : '' });
    },
    [handleChangeFilters]
  );

  // Strictly filter out SOS, welfare, and patrol alerts from open exceptions
  const allSafeExceptions = useMemo<ClientOpenExceptionItem[]>(() => {
    const raw = dashboardQuery.data?.open_exceptions || [];
    return raw.filter(isSafeClientException);
  }, [dashboardQuery.data?.open_exceptions]);

  const filteredExceptions = useMemo(() => {
    if (!filters.branchId) return allSafeExceptions;
    return allSafeExceptions.filter((ex) => ex.branch_id === filters.branchId);
  }, [allSafeExceptions, filters.branchId]);

  const hasCriticalException = useMemo(
    () =>
      filteredExceptions.some(
        (e) => e.severity === 'critical' || e.severity === 'high'
      ),
    [filteredExceptions]
  );

  const liveGuards = useMemo<LiveOnDutyRow[]>(() => {
    const rows: LiveOnDutyRow[] = [];
    const targetBranches = filters.branchId
      ? allBranches.filter((b) => b.id === filters.branchId)
      : allBranches;
    targetBranches.forEach((b) => {
      const bTz = getBranchTimeZone(b);
      (b.on_duty_guards || []).forEach((g, idx) => {
        rows.push({
          id: `${b.id}-${g.name}-${g.clock_in_time}-${idx}`,
          name: g.name,
          branchId: b.id,
          branchName: b.name,
          branchTimeZone: g.branchTimeZone || bTz,
          branchTimeZoneLabel: b.timeZoneLabel || null,
          shift: g.shift || 'Assigned Shift',
          clockInTime: g.clock_in_time,
        });
      });
    });
    return rows;
  }, [allBranches, filters.branchId]);

  const liveGuardsCount = filters.branchId
    ? liveGuards.length
    : allBranches.length > 0
    ? liveGuards.length
    : dashboardQuery.data?.guards_on_duty_count ?? 0;

  const activeBranchCount = filters.branchId
    ? selectedBranchObj
      ? 1
      : 0
    : allBranches.filter((b) => b.is_active).length || dashboardQuery.data?.branches_count || 0;

  // ── Derived Hours & Attendance Metrics (Range + Branch Filtered) ──────────
  const hoursAndAttendance = useMemo(() => {
    const cur = attendanceRangeQuery.data?.currentRes;
    const prev = attendanceRangeQuery.data?.prevRes;

    const currentDaily = cur?.branch_daily_summary || [];
    const prevDaily = prev?.branch_daily_summary || [];
    const currentItems = cur?.items || [];

    const dateSet = new Set(rangeBounds.localDates);
    const prevDateSet = new Set(rangeBounds.prevLocalDates);

    // Aggregate current period hours by local date
    const approvedByDate = new Map<string, number>();
    const pendingByDate = new Map<string, number>();
    let approvedTotal = 0;
    let pendingTotal = 0;

    for (const row of currentDaily) {
      if (filters.branchId && row.branch_id !== filters.branchId) continue;
      if (!dateSet.has(row.date)) continue;
      const app = Number(row.approved_hours || 0);
      const pend = Number(row.pending_approval_hours || 0);
      approvedByDate.set(row.date, (approvedByDate.get(row.date) || 0) + app);
      pendingByDate.set(row.date, (pendingByDate.get(row.date) || 0) + pend);
      approvedTotal += app;
      pendingTotal += pend;
    }

    // Previous period approved hours for "vs previous period" chip
    let prevApprovedTotal = 0;
    for (const row of prevDaily) {
      if (filters.branchId && row.branch_id !== filters.branchId) continue;
      if (!prevDateSet.has(row.date)) continue;
      prevApprovedTotal += Number(row.approved_hours || 0);
    }

    const hoursDiff = Number((approvedTotal - prevApprovedTotal).toFixed(1));
    const hoursDeltaText =
      attendanceRangeQuery.data
        ? hoursDiff === 0
          ? `No change (${prevApprovedTotal.toFixed(1)}h) vs previous period`
          : `${hoursDiff > 0 ? '+' : ''}${hoursDiff.toFixed(1)}h vs previous period`
        : 'vs previous period: —';

    const hoursSparkline = rangeBounds.localDates.map((d) =>
      Number((approvedByDate.get(d) || 0).toFixed(1))
    );

    // Filter attendance items strictly within local range bounds
    const filteredCurItems = currentItems.filter((item) => {
      if (filters.branchId && item.branch_id !== filters.branchId) return false;
      if (item.work_date && dateSet.has(item.work_date)) return true;
      return isTimestampWithinMs(item.clock_in_time, rangeBounds.startMs, rangeBounds.endMs);
    });

    // Build Hours bar buckets (24 hourly buckets for Today, daily buckets for 7d/30d)
    const effectiveClockTz = activeDashboardTz || getViewerTimeZone();
    const todayZoneSuffix = activeDashboardTz
      ? getShortZoneLabel(activeDashboardTz)
      : 'branch time';
    const nowHourInZone = getLocalPartsInZone(new Date(), effectiveClockTz).hour;

    let hoursBuckets: HoursBarBucket[] = [];
    if (filters.timeRange === 'today') {
      const appByHour = Array(24).fill(0);
      const pendByHour = Array(24).fill(0);

      for (const item of filteredCurItems) {
        const hrs = Number(item.total_hours || 0);
        if (hrs <= 0) continue;
        const itemTz = resolveRecordTimeZone(item, branchTzMap, effectiveClockTz);
        const dt = new Date(item.clock_in_time);
        const h = Number.isNaN(dt.getTime())
          ? nowHourInZone
          : getLocalPartsInZone(dt, itemTz).hour;
        appByHour[h] += hrs;
      }

      // If daily summary reports pending hours without item-level timestamps, place in current hour
      if (pendingTotal > 0) {
        pendByHour[nowHourInZone] += pendingTotal;
      }

      // If approved hours exist in summary without clock_in_time items, place in current hour
      const itemSum = appByHour.reduce((s, v) => s + v, 0);
      if (approvedTotal > itemSum + 0.05) {
        appByHour[nowHourInZone] += approvedTotal - itemSum;
      }

      hoursBuckets = Array.from({ length: 24 }, (_, h) => {
        const hh = String(h).padStart(2, '0');
        const app = Number(appByHour[h].toFixed(2));
        const pend = Number(pendByHour[h].toFixed(2));
        return {
          key: `hr-${h}`,
          label: `${hh}:00`,
          axisLabel: h % 6 === 0 || h === 23 ? `${hh}h` : '',
          tooltipTitle: `${hh}:00–${hh}:59 ${todayZoneSuffix}`,
          approvedHours: app,
          pendingHours: pend,
          totalHours: Number((app + pend).toFixed(2)),
          isToday: h === nowHourInZone,
        };
      });
    } else {
      hoursBuckets = rangeBounds.localDates.map((dateStr, idx) => {
        const shortLabel =
          rangeBounds.days <= 7
            ? getPlainWeekdayShort(dateStr)
            : getPlainDayMonthSlash(dateStr);
        const axisLabel =
          rangeBounds.days > 10
            ? idx === 0 || idx === 7 || idx === 14 || idx === 21 || idx === rangeBounds.days - 1
              ? getPlainDayMonthSlash(dateStr)
              : ''
            : shortLabel;
        const app = Number((approvedByDate.get(dateStr) || 0).toFixed(2));
        const pend = Number((pendingByDate.get(dateStr) || 0).toFixed(2));
        return {
          key: dateStr,
          label: shortLabel,
          axisLabel,
          tooltipTitle: formatPlainDate(dateStr, { includeWeekday: true }),
          approvedHours: app,
          pendingHours: pend,
          totalHours: Number((app + pend).toFixed(2)),
          isToday: dateStr === rangeBounds.endYmd,
        };
      });
    }

    const maxHours = Math.max(1, ...hoursBuckets.map((b) => b.totalHours));

    // Build Attendance status bars (On time, Late, Absent)
    let attendanceDays: AttendanceDayBar[] = [];
    const classify = (status: string): 'onTime' | 'late' | 'absent' => {
      const s = (status || '').toLowerCase();
      if (s === 'absent' || s === 'no_show') return 'absent';
      if (s === 'late') return 'late';
      return 'onTime';
    };

    if (filters.timeRange === 'today') {
      const buckets = Array.from({ length: 24 }, (_, h) => ({
        onTime: 0,
        late: 0,
        absent: 0,
      }));
      for (const item of filteredCurItems) {
        const itemTz = resolveRecordTimeZone(item, branchTzMap, effectiveClockTz);
        const dt = new Date(item.clock_in_time);
        const h = Number.isNaN(dt.getTime())
          ? nowHourInZone
          : getLocalPartsInZone(dt, itemTz).hour;
        const kind = classify(item.status);
        buckets[h][kind] += 1;
      }
      attendanceDays = buckets.map((b, h) => {
        const hh = String(h).padStart(2, '0');
        return {
          key: `att-hr-${h}`,
          label: `${hh}:00`,
          axisLabel: h % 6 === 0 || h === 23 ? `${hh}h` : '',
          dateStr: rangeBounds.endYmd,
          tooltipTitle: `${hh}:00–${hh}:59 ${todayZoneSuffix}`,
          onTimeCount: b.onTime,
          lateCount: b.late,
          absentCount: b.absent,
          total: b.onTime + b.late + b.absent,
          isToday: h === nowHourInZone,
        };
      });
    } else {
      const mapByDate = new Map<string, { onTime: number; late: number; absent: number }>();
      for (const d of rangeBounds.localDates) {
        mapByDate.set(d, { onTime: 0, late: 0, absent: 0 });
      }
      for (const item of filteredCurItems) {
        const itemTz = resolveRecordTimeZone(item, branchTzMap, effectiveClockTz);
        const dKey =
          item.work_date ||
          (!Number.isNaN(new Date(item.clock_in_time).getTime())
            ? getLocalPartsInZone(new Date(item.clock_in_time), itemTz).date
            : '');
        const entry = mapByDate.get(dKey);
        if (!entry) continue;
        entry[classify(item.status)] += 1;
      }
      attendanceDays = rangeBounds.localDates.map((dateStr, idx) => {
        const shortLabel =
          rangeBounds.days <= 7
            ? getPlainWeekdayShort(dateStr)
            : getPlainDayMonthSlash(dateStr);
        const axisLabel =
          rangeBounds.days > 10
            ? idx === 0 || idx === 7 || idx === 14 || idx === 21 || idx === rangeBounds.days - 1
              ? getPlainDayMonthSlash(dateStr)
              : ''
            : shortLabel;
        const c = mapByDate.get(dateStr) || { onTime: 0, late: 0, absent: 0 };
        return {
          key: dateStr,
          label: shortLabel,
          axisLabel,
          dateStr,
          onTimeCount: c.onTime,
          lateCount: c.late,
          absentCount: c.absent,
          total: c.onTime + c.late + c.absent,
          isToday: dateStr === rangeBounds.endYmd,
        };
      });
    }

    const totalAttCount = attendanceDays.reduce((s, d) => s + d.total, 0);
    const maxAttCount = Math.max(1, ...attendanceDays.map((d) => d.total));

    // Month total from /client/dashboard (filtered by branch_totals if branch selected)
    let monthTotalApproved = Number(dashboardQuery.data?.hours_delivered_this_month || 0);
    let monthTotalPending = Number(dashboardQuery.data?.pending_approval_hours_this_month || 0);
    if (filters.branchId && dashboardQuery.data?.branch_totals) {
      const bt = dashboardQuery.data.branch_totals.find((b) => b.branch_id === filters.branchId);
      monthTotalApproved = Number(bt?.approved_hours || 0);
      monthTotalPending = Number(bt?.pending_approval_hours || 0);
    }

    return {
      approvedTotal: Number(approvedTotal.toFixed(1)),
      pendingTotal: Number(pendingTotal.toFixed(1)),
      hoursDeltaText,
      hoursSparkline,
      hoursBuckets,
      maxHours,
      monthTotalApproved,
      monthTotalPending,
      attendanceDays,
      totalAttCount,
      maxAttCount,
    };
  }, [
    attendanceRangeQuery.data,
    dashboardQuery.data,
    filters.branchId,
    filters.timeRange,
    rangeBounds,
    activeDashboardTz,
    branchTzMap,
  ]);

  // ── Derived Client Requests & Approved Incidents (Range + Branch Filtered) ─
  const filteredRequests = useMemo(() => {
    const raw = Array.isArray(requestsQuery.data) ? requestsQuery.data : [];
    return raw
      .filter((r) => {
        if (filters.branchId && r.branch_id !== filters.branchId) return false;
        return isTimestampWithinMs(
          r.replied_at || r.updated_at || r.created_at,
          rangeBounds.startMs,
          rangeBounds.endMs
        );
      })
      .sort(
        (a, b) =>
          new Date(b.replied_at || b.updated_at || b.created_at).getTime() -
          new Date(a.replied_at || a.updated_at || a.created_at).getTime()
      );
  }, [requestsQuery.data, filters.branchId, rangeBounds.startMs, rangeBounds.endMs]);

  const approvedIncidents = useMemo<ClientApprovedIncidentItem[]>(() => {
    const raw = Array.isArray(incidentsQuery.data) ? incidentsQuery.data : [];
    return raw
      .filter(isApprovedClientIncident)
      .filter((inc) => {
        if (filters.branchId && inc.branch_id !== filters.branchId) return false;
        return isTimestampWithinMs(inc.time_of_event, rangeBounds.startMs, rangeBounds.endMs);
      })
      .sort(
        (a, b) =>
          new Date(b.time_of_event).getTime() - new Date(a.time_of_event).getTime()
      );
  }, [incidentsQuery.data, filters.branchId, rangeBounds.startMs, rangeBounds.endMs]);

  const handleOpenNewRequest = useCallback(
    (branchOverride?: string) => {
      setNewRequestDefaultBranch(branchOverride ?? filters.branchId);
      setNewRequestModalOpen(true);
    },
    [filters.branchId]
  );

  return (
    <div className="cp-dash-root">
      <div className="cp-dash-grid">
        {/* Row 1: Glass Command Top Bar */}
        <DashboardTopBar
          client={currentUser}
          branches={allBranches}
          filters={filters}
          onChangeFilters={handleChangeFilters}
          lastUpdatedAt={lastUpdatedAt}
          isRefreshing={isAnyFetching}
          isManualRefreshing={isManualRefreshing}
          refreshToast={refreshToast}
          onRefresh={handleManualRefresh}
          onNavigate={navigate}
          onOpenNewRequest={() => handleOpenNewRequest()}
        />

        {/* Row 2 Left: Stats Card */}
        <WidgetErrorBoundary>
          <StatsCard
            isLoading={
              (dashboardQuery.isLoading && !dashboardQuery.data) ||
              (attendanceRangeQuery.isLoading && !attendanceRangeQuery.data) ||
              isRangeTransitioning
            }
            error={
              dashboardQuery.isError && !dashboardQuery.data
                ? getErrMessage(dashboardQuery.error)
                : null
            }
            onRetry={() => {
              dashboardQuery.refetch();
              attendanceRangeQuery.refetch();
            }}
            rangeLabel={rangeBounds.label}
            branchId={filters.branchId}
            guardsOnDutyCount={liveGuardsCount}
            activeBranchCount={activeBranchCount}
            hoursDelivered={hoursAndAttendance.approvedTotal}
            hoursDeltaText={hoursAndAttendance.hoursDeltaText}
            hoursSparkline={hoursAndAttendance.hoursSparkline}
            openExceptionsCount={filteredExceptions.length}
            hasCriticalException={hasCriticalException}
            onNavigate={navigate}
          />
        </WidgetErrorBoundary>

        {/* Row 2 Center: Live Sites GlobeStage */}
        <WidgetErrorBoundary>
          <GlobeStage
            branches={allBranches}
            exceptions={allSafeExceptions}
            selectedBranch={selectedBranchObj}
            onSelectBranch={handleSelectBranchFromGlobe}
            onDutyTotalCount={liveGuardsCount}
            isLoading={branchesQuery.isLoading && allBranches.length === 0}
            error={branchesQuery.isError ? getErrMessage(branchesQuery.error) : null}
            onRetry={() => branchesQuery.refetch()}
            onNavigate={navigate}
            onOpenNewRequest={(bId) => handleOpenNewRequest(bId)}
          />
        </WidgetErrorBoundary>

        {/* Row 2 Right: Open Exceptions + My Requests */}
        <div className="cp-right-col">
          <WidgetErrorBoundary>
            <OpenExceptionsCard
              isLoading={dashboardQuery.isLoading && !dashboardQuery.data}
              error={dashboardQuery.isError ? getErrMessage(dashboardQuery.error) : null}
              onRetry={() => dashboardQuery.refetch()}
              exceptions={filteredExceptions}
              branchTzMap={branchTzMap}
              onViewAll={() => setExceptionsModalOpen(true)}
              onNavigate={navigate}
            />
          </WidgetErrorBoundary>

          <WidgetErrorBoundary>
            <MyRequestsCard
              isLoading={requestsQuery.isLoading && !requestsQuery.data}
              error={requestsQuery.isError ? getErrMessage(requestsQuery.error) : null}
              onRetry={() => requestsQuery.refetch()}
              requests={filteredRequests}
              branchTzMap={branchTzMap}
              rangeLabel={rangeBounds.label}
              onNavigate={navigate}
              onOpenNewRequest={() => handleOpenNewRequest()}
            />
          </WidgetErrorBoundary>
        </div>

        {/* Row 3 Cols 1-2: Guards on Duty (Live) */}
        <WidgetErrorBoundary>
          <GuardsOnDutyCard
            isLoading={branchesQuery.isLoading && allBranches.length === 0}
            error={branchesQuery.isError ? getErrMessage(branchesQuery.error) : null}
            onRetry={() => branchesQuery.refetch()}
            guards={liveGuards}
            onNavigate={navigate}
          />
        </WidgetErrorBoundary>

        {/* Row 3 Col 3: Hours Delivered */}
        <div className="cp-hours-wrap">
          <WidgetErrorBoundary>
            <HoursDeliveredCard
              isLoading={
                isRangeTransitioning ||
                (attendanceRangeQuery.isLoading && !attendanceRangeQuery.data)
              }
              error={
                attendanceRangeQuery.isError
                  ? getErrMessage(attendanceRangeQuery.error)
                  : null
              }
              onRetry={() => attendanceRangeQuery.refetch()}
              buckets={hoursAndAttendance.hoursBuckets}
              maxHours={hoursAndAttendance.maxHours}
              approvedTotal={hoursAndAttendance.approvedTotal}
              pendingTotal={hoursAndAttendance.pendingTotal}
              monthTotalApproved={hoursAndAttendance.monthTotalApproved}
              monthTotalPending={hoursAndAttendance.monthTotalPending}
              contractedHours={null}
              timeRange={filters.timeRange}
              rangeLabel={rangeBounds.label}
              branchId={filters.branchId || undefined}
              onNavigate={navigate}
            />
          </WidgetErrorBoundary>
        </div>

        {/* Row 4: Attendance | Recent Incidents (Lazy Loaded) */}
        <div ref={bottomRowRef} className="cp-bottom-row">
          {bottomRowInView ? (
            <>
              <WidgetErrorBoundary fallback={<BottomCardSkeleton />}>
                <Suspense fallback={<BottomCardSkeleton />}>
                  <LazyAttendanceCard
                    isLoading={
                      isRangeTransitioning ||
                      (attendanceRangeQuery.isLoading && !attendanceRangeQuery.data)
                    }
                    error={
                      attendanceRangeQuery.isError
                        ? getErrMessage(attendanceRangeQuery.error)
                        : null
                    }
                    onRetry={() => attendanceRangeQuery.refetch()}
                    days={hoursAndAttendance.attendanceDays}
                    maxCount={hoursAndAttendance.maxAttCount}
                    totalCount={hoursAndAttendance.totalAttCount}
                    timeRange={filters.timeRange}
                    rangeLabel={rangeBounds.label}
                    branchId={filters.branchId || undefined}
                    onNavigate={navigate}
                  />
                </Suspense>
              </WidgetErrorBoundary>

              <WidgetErrorBoundary fallback={<BottomCardSkeleton />}>
                <Suspense fallback={<BottomCardSkeleton />}>
                  <LazyRecentIncidentsCard
                    isLoading={
                      isRangeTransitioning ||
                      (incidentsQuery.isLoading && !incidentsQuery.data)
                    }
                    error={
                      incidentsQuery.isError ? getErrMessage(incidentsQuery.error) : null
                    }
                    onRetry={() => incidentsQuery.refetch()}
                    incidents={approvedIncidents}
                    branchTzMap={branchTzMap}
                    rangeLabel={rangeBounds.label}
                    branchId={filters.branchId || undefined}
                    onNavigate={navigate}
                  />
                </Suspense>
              </WidgetErrorBoundary>
            </>
          ) : (
            <>
              <BottomCardSkeleton />
              <BottomCardSkeleton />
            </>
          )}
        </div>
      </div>

      {/* New Request Modal */}
      <NewRequestModal
        isOpen={newRequestModalOpen}
        onClose={() => setNewRequestModalOpen(false)}
        branches={allBranches}
        incidents={approvedIncidents}
        defaultBranchId={newRequestDefaultBranch}
        onSubmitted={() => {
          queryClient.invalidateQueries({ queryKey: ['clientDashboardRequests'] });
          window.dispatchEvent(new Event(CLIENT_DASHBOARD_REFRESH_EVENT));
        }}
      />

      {/* Read-Only All Open Exceptions Modal */}
      <Modal
        isOpen={exceptionsModalOpen}
        onClose={() => setExceptionsModalOpen(false)}
        title={`Open Operational Exceptions (${filteredExceptions.length})`}
        maxWidth="620px"
      >
        {filteredExceptions.length === 0 ? (
          <p style={{ color: 'var(--color-text-muted)', margin: 0 }}>
            No open exceptions for the selected site filter.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.625rem' }}>
            {filteredExceptions.map((ex) => {
              const isSerious = ex.severity === 'critical' || ex.severity === 'high';
              const exTz = resolveRecordTimeZone(ex, branchTzMap);
              return (
                <div
                  key={ex.id}
                  style={{
                    padding: '0.75rem 1rem',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-bg-darker)',
                    border: '1px solid var(--color-border)',
                    borderLeft: `3px solid ${isSerious ? 'var(--color-primary)' : 'var(--color-warning)'}`,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.5rem',
                      marginBottom: '0.25rem',
                    }}
                  >
                    <strong style={{ fontSize: '0.875rem', textTransform: 'capitalize' }}>
                      {(ex.type || 'exception').replace(/_/g, ' ')}
                    </strong>
                    <span
                      className="cp-num"
                      style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}
                      title={formatViewerLocalTooltip(ex.created_at)}
                    >
                      {ex.branch_name || 'Assigned Site'} &bull;{' '}
                      {formatDateTimeInZone(ex.created_at, exTz)}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
                    {ex.message}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Modal>
    </div>
  );
};

export const Dashboard: React.FC = () => <DashboardInner />;
