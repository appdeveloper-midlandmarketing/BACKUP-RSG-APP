import React, { Suspense, lazy, useCallback, useMemo, useRef } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { ErrorBanner } from '../components/common/ErrorBanner';
import { getPluginDashboardWidgets } from '../plugins';
import { usePageVisible } from './dashboard/clockStore';
import { useInView } from './dashboard/useInView';
import { DashboardHero } from './dashboard/DashboardHero';
import { StatCardsRow } from './dashboard/StatCardsRow';
import { RosterCard } from './dashboard/RosterCard';
import { AlertsCard } from './dashboard/AlertsCard';
import { WidgetErrorBoundary } from './dashboard/WidgetErrorBoundary';
import './dashboard/dashboard.css';

const LazyDashboardCharts = lazy(() => import('./dashboard/DashboardCharts'));

const ChartsSectionSkeleton: React.FC = () => (
  <div className="dash-charts-grid" aria-hidden="true">
    <div className="dash-card dash-chart-card">
      <div className="dash-panel-header">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div className="dash-skel" style={{ width: '160px', height: '16px' }} />
          <div className="dash-skel" style={{ width: '210px', height: '12px' }} />
        </div>
        <div className="dash-skel" style={{ width: '74px', height: '24px', borderRadius: '999px' }} />
      </div>
      <div className="dash-bars-stage">
        {[40, 64, 54, 78, 68, 86, 60].map((h, i) => (
          <div key={i} className="dash-bar-col">
            <div className="dash-skel" style={{ width: '28px', height: `${h}px` }} />
            <div className="dash-skel" style={{ width: '26px', height: '12px' }} />
          </div>
        ))}
      </div>
    </div>

    <div className="dash-card dash-chart-card">
      <div className="dash-panel-header">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div className="dash-skel" style={{ width: '150px', height: '16px' }} />
          <div className="dash-skel" style={{ width: '200px', height: '12px' }} />
        </div>
        <div className="dash-skel" style={{ width: '68px', height: '26px' }} />
      </div>
      <div className="dash-donut-wrap">
        <div
          className="dash-skel"
          style={{ width: '124px', height: '124px', borderRadius: '50%' }}
        />
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', width: '160px' }}>
          <div className="dash-skel" style={{ width: '140px', height: '14px' }} />
          <div className="dash-skel" style={{ width: '130px', height: '14px' }} />
          <div className="dash-skel" style={{ width: '110px', height: '12px' }} />
        </div>
      </div>
    </div>
  </div>
);

function formatVsYesterday(today: number, yesterday: number, unit: string): string {
  const diff = today - yesterday;
  if (diff === 0) return `Same as yesterday (${yesterday})`;
  const sign = diff > 0 ? '+' : '';
  return `${sign}${diff} ${unit} vs yesterday`;
}

export const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const isTabVisible = usePageVisible();
  const { ref: chartsContainerRef, inView: chartsInView } = useInView('160px');
  const isManualRefreshingRef = useRef(false);

  const adminFirstName = useMemo(
    () => (user?.name ? user.name.trim().split(/\s+/)[0] : 'Manager'),
    [user?.name]
  );

  const handleNavigate = useCallback(
    (path: string) => {
      navigate(path);
    },
    [navigate]
  );

  // ── 1. Separate Stat Cards Query (30s polling only while tab visible) ─────
  const statsQuery = useQuery({
    queryKey: ['dashboardStats'],
    queryFn: () => api.getDashboardStats(),
    refetchInterval: isTabVisible ? 30000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 15000,
  });

  // ── 2. Separate On-Duty Roster Query (30s polling only while tab visible) ─
  const rosterQuery = useQuery({
    queryKey: ['dashboardActiveRoster'],
    queryFn: () => api.getActiveAttendance(),
    refetchInterval: isTabVisible ? 30000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 15000,
  });

  // ── 3. Separate Urgent Alerts Query (30s polling only while tab visible) ──
  const alertsQuery = useQuery({
    queryKey: ['dashboardOpenAlerts'],
    queryFn: () => api.getAlerts({ status: 'open' }),
    refetchInterval: isTabVisible ? 30000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 15000,
  });

  // ── 4. Separate 7-Day Attendance Query (60s polling, powers sparklines & bar chart)
  const { sevenDaysAgo, todayEnd } = useMemo(() => {
    const start = new Date();
    start.setDate(start.getDate() - 6);
    start.setHours(0, 0, 0, 0);
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    return { sevenDaysAgo: start.toISOString(), todayEnd: end.toISOString() };
  }, []);

  const attendanceWeekQuery = useQuery({
    queryKey: ['dashboardAttendanceWeek', sevenDaysAgo, todayEnd],
    queryFn: () =>
      api.getAttendance({
        start_date: sevenDaysAgo,
        end_date: todayEnd,
        limit: 100,
      }),
    refetchInterval: isTabVisible ? 60000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 30000,
  });

  // ── 5. Separate Patrol Logs Query (60s polling, loaded when charts enter view)
  const patrolQuery = useQuery({
    queryKey: ['dashboardPatrolLogs'],
    queryFn: () => api.getPatrolLogs({ limit: 100 }),
    enabled: chartsInView,
    refetchInterval: isTabVisible && chartsInView ? 60000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 30000,
  });

  // Derive 7-day attendance series, sparklines, and "vs yesterday" deltas
  const weekMetrics = useMemo(() => {
    const records = attendanceWeekQuery.data?.items ?? [];
    const days: Array<{
      label: string;
      dateStr: string;
      count: number;
      lateCount: number;
      absentCount: number;
    }> = [];
    const now = new Date();

    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      days.push({
        label: d.toLocaleDateString('en-GB', { weekday: 'short' }),
        dateStr: d.toISOString().slice(0, 10),
        count: 0,
        lateCount: 0,
        absentCount: 0,
      });
    }

    const byDate = new Map(days.map((d) => [d.dateStr, d]));
    for (const rec of records) {
      const ts = rec.check_in_at || rec.created_at;
      if (!ts) continue;
      const bucket = byDate.get(String(ts).slice(0, 10));
      if (!bucket) continue;
      bucket.count += 1;
      if (rec.status === 'late') bucket.lateCount += 1;
      if (rec.status === 'absent') bucket.absentCount += 1;
    }

    const maxCount = Math.max(...days.map((d) => d.count), 1);
    const totalCount = days.reduce((sum, d) => sum + d.count, 0);
    const today = days[days.length - 1];
    const yesterday = days[days.length - 2];

    return {
      chartDays: days.map(({ label, dateStr, count }) => ({ label, dateStr, count })),
      maxCount,
      totalCount,
      attendanceSeries: days.map((d) => d.count),
      lateSeries: days.map((d) => d.lateCount),
      absentSeries: days.map((d) => d.absentCount),
      onDutyDeltaText:
        totalCount > 0 ? formatVsYesterday(today.count, yesterday.count, 'shifts') : undefined,
      lateDeltaText:
        totalCount > 0 ? formatVsYesterday(today.lateCount, yesterday.lateCount, 'late') : undefined,
      absentDeltaText:
        totalCount > 0
          ? formatVsYesterday(today.absentCount, yesterday.absentCount, 'absent')
          : undefined,
    };
  }, [attendanceWeekQuery.data]);

  const patrolStats = useMemo(() => {
    const logs = patrolQuery.data?.items ?? [];
    const completed = logs.filter((l: any) => !l.is_anomaly).length;
    const missed =
      statsQuery.data?.missedPatrolsCount || logs.filter((l: any) => l.is_anomaly).length || 0;
    const total = completed + missed;
    const rate = total > 0 ? Math.round((completed / total) * 100) : 0;
    return {
      completed,
      missed,
      total,
      rate,
      hasData: logs.length > 0 || (statsQuery.data?.missedPatrolsCount ?? 0) > 0,
    };
  }, [patrolQuery.data, statsQuery.data?.missedPatrolsCount]);

  // Fallback gracefully to dashboardStats arrays if the dedicated endpoints are still settling
  const activeEmployees = useMemo(() => {
    if (Array.isArray(rosterQuery.data)) return rosterQuery.data;
    return statsQuery.data?.activeEmployees ?? [];
  }, [rosterQuery.data, statsQuery.data?.activeEmployees]);

  const openAlerts = useMemo(() => {
    if (Array.isArray(alertsQuery.data)) return alertsQuery.data;
    return statsQuery.data?.recentAlerts ?? [];
  }, [alertsQuery.data, statsQuery.data?.recentAlerts]);

  const isAnyFetching =
    statsQuery.isFetching ||
    rosterQuery.isFetching ||
    alertsQuery.isFetching ||
    attendanceWeekQuery.isFetching ||
    patrolQuery.isFetching;

  const handleManualRefresh = useCallback(async () => {
    if (isManualRefreshingRef.current) return;
    isManualRefreshingRef.current = true;
    try {
      await Promise.all([
        statsQuery.refetch(),
        rosterQuery.refetch(),
        alertsQuery.refetch(),
        attendanceWeekQuery.refetch(),
        chartsInView ? patrolQuery.refetch() : Promise.resolve(),
      ]);
    } finally {
      isManualRefreshingRef.current = false;
    }
  }, [statsQuery, rosterQuery, alertsQuery, attendanceWeekQuery, patrolQuery, chartsInView]);

  const handleAcknowledgeAlert = useCallback(
    async (alertId: string) => {
      await api.updateAlertStatus(alertId, 'acknowledged');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['dashboardOpenAlerts'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboardStats'] }),
      ]);
    },
    [queryClient]
  );

  const pluginWidgets = useMemo(() => getPluginDashboardWidgets(), []);

  return (
    <div className="dash-root">
      <ErrorBanner
        message={statsQuery.error ? (statsQuery.error as any).message : null}
      />

      {/* 1. Bento Welcome Hero (Greeting, Live Clock, Lazy Weather, Quick Actions) */}
      <DashboardHero
        adminFirstName={adminFirstName}
        isRefreshing={isAnyFetching}
        onRefresh={handleManualRefresh}
        onNavigate={handleNavigate}
      />

      {/* 2. The 5 Stat Cards Row (Tabular Count-Up, Sparklines, vs Yesterday) */}
      <StatCardsRow
        isLoading={statsQuery.isLoading && !statsQuery.data}
        onDutyCount={statsQuery.data?.onDutyCount ?? 0}
        lateCount={statsQuery.data?.lateCount ?? 0}
        absentCount={statsQuery.data?.absentCount ?? 0}
        missedPatrolsCount={statsQuery.data?.missedPatrolsCount ?? 0}
        openAlertsCount={statsQuery.data?.openAlertsCount ?? 0}
        attendanceDailySeries={weekMetrics.attendanceSeries}
        lateDailySeries={weekMetrics.lateSeries}
        absentDailySeries={weekMetrics.absentSeries}
        onDutyDeltaText={weekMetrics.onDutyDeltaText}
        lateDeltaText={weekMetrics.lateDeltaText}
        absentDeltaText={weekMetrics.absentDeltaText}
        onNavigate={handleNavigate}
      />

      {/* 3. Plugin Dashboard Badge Slot (Hidden automatically when plugins are off or no permission) */}
      {pluginWidgets.length > 0 && (
        <div className="dash-plugin-slot">
          {pluginWidgets.map((w) => (
            <WidgetErrorBoundary key={w.name}>{w.element}</WidgetErrorBoundary>
          ))}
        </div>
      )}

      {/* 4. Operations Bento Row: On-Duty Roster & Urgent Alerts */}
      <div className="dash-ops-grid">
        <RosterCard
          isLoading={rosterQuery.isLoading && !rosterQuery.data && !statsQuery.data}
          employees={activeEmployees}
          onNavigate={handleNavigate}
        />
        <AlertsCard
          isLoading={alertsQuery.isLoading && !alertsQuery.data && !statsQuery.data}
          alerts={openAlerts}
          onAcknowledge={handleAcknowledgeAlert}
          onNavigate={handleNavigate}
        />
      </div>

      {/* 5. Lazy-Loaded Charts Row (Mounted when scrolled into view, reserved height for zero CLS) */}
      <div ref={chartsContainerRef} style={{ minHeight: '274px' }}>
        {chartsInView ? (
          <WidgetErrorBoundary fallback={<ChartsSectionSkeleton />}>
            <Suspense fallback={<ChartsSectionSkeleton />}>
              <LazyDashboardCharts
                attendanceLoading={
                  attendanceWeekQuery.isLoading && !attendanceWeekQuery.data
                }
                attendanceDays={weekMetrics.chartDays}
                attendanceMax={weekMetrics.maxCount}
                attendanceTotal={weekMetrics.totalCount}
                patrolLoading={patrolQuery.isLoading && !patrolQuery.data}
                patrolStats={patrolStats}
                onNavigate={handleNavigate}
              />
            </Suspense>
          </WidgetErrorBoundary>
        ) : (
          <ChartsSectionSkeleton />
        )}
      </div>
    </div>
  );
};
