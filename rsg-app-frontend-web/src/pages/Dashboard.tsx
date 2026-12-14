import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, apiFetch, getAccessToken } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { getEnabledPlugins, getPluginDashboardWidgets } from '../plugins';
import { usePageVisible } from './dashboard/clockStore';
import { useInView } from './dashboard/useInView';
import { DashboardTopBar } from './dashboard/DashboardTopBar';
import { TodayStatsCard } from './dashboard/TodayStatsCard';
import { GlobeStage, type GlobeLocateRequest } from './dashboard/GlobeStage';
import { UrgentAlertsCard } from './dashboard/UrgentAlertsCard';
import { LivePayCard, type LivePaySummaryData } from './dashboard/LivePayCard';
import { RosterCard, type WelfareDotStatus } from './dashboard/RosterCard';
import {
  ClientRequestsCard,
  type DashboardClientRequestItem,
} from './dashboard/ClientRequestsCard';
import { WidgetErrorBoundary } from './dashboard/WidgetErrorBoundary';
import {
  isWithinTimeRange,
  type DashboardAlertItem,
  type DashboardBranchOption,
  type DashboardClientOption,
  type DashboardFilters,
} from './dashboard/dashboardTypes';
import type { AttendanceWeekDay } from './dashboard/AttendanceWeekCard';
import type {
  MissedCheckpointItem,
  PatrolBranchBreakdown,
  PatrolCompletionStats,
} from './dashboard/PatrolCompletionCard';
import type {
  PayQueriesStatusCounts,
  PayQuerySummaryItem,
} from './dashboard/PayQueriesCard';
import './dashboard/dashboard.css';

const LazyAttendanceWeekCard = lazy(() => import('./dashboard/AttendanceWeekCard'));
const LazyPatrolCompletionCard = lazy(() => import('./dashboard/PatrolCompletionCard'));
const LazyPayQueriesCard = lazy(() => import('./dashboard/PayQueriesCard'));

const AttendanceWeekSkeleton: React.FC = () => (
  <section className="dash-card dash-week-card" aria-hidden="true">
    <div className="dash-panel-header">
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <div className="dash-skel" style={{ width: '150px', height: '16px' }} />
        <div className="dash-skel" style={{ width: '170px', height: '12px' }} />
      </div>
      <div className="dash-skel" style={{ width: '74px', height: '24px' }} />
    </div>
    <div className="dash-bars-stage">
      {[42, 68, 56, 82, 70, 50, 38].map((h, i) => (
        <div key={i} className="dash-bar-col">
          <div className="dash-skel" style={{ width: '24px', height: `${h}px` }} />
          <div className="dash-skel" style={{ width: '22px', height: '10px' }} />
        </div>
      ))}
    </div>
  </section>
);

const BottomRingSkeleton: React.FC = () => (
  <section className="dash-card dash-bottom-card" aria-hidden="true">
    <div className="dash-panel-header">
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <div className="dash-skel" style={{ width: '140px', height: '16px' }} />
        <div className="dash-skel" style={{ width: '180px', height: '12px' }} />
      </div>
      <div className="dash-skel" style={{ width: '74px', height: '24px' }} />
    </div>
    <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginTop: '8px' }}>
      <div className="dash-skel" style={{ width: '100px', height: '100px', borderRadius: '50%' }} />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div className="dash-skel" style={{ width: '100%', height: '14px' }} />
        <div className="dash-skel" style={{ width: '84%', height: '14px' }} />
        <div className="dash-skel" style={{ width: '70%', height: '14px' }} />
      </div>
    </div>
  </section>
);

function formatDateYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatVsYesterday(today: number, yesterday: number, _unit: string): string {
  const diff = today - yesterday;
  if (diff === 0) return `No change (${yesterday})`;
  const sign = diff > 0 ? '+' : '';
  return `${sign}${diff} vs yesterday`;
}

function getErrMessage(err: unknown): string | null {
  if (!err) return null;
  if (typeof err === 'object' && 'message' in err && typeof (err as any).message === 'string') {
    return (err as any).message;
  }
  return 'Unable to load widget data';
}

export const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const isTabVisible = usePageVisible();
  const isAdmin = user?.role === 'admin';
  const isManualRefreshingRef = useRef(false);

  const [filters, setFilters] = useState<DashboardFilters>({
    clientId: '',
    branchId: '',
    timeRange: '7d',
  });
  const [highlightedBranchId, setHighlightedBranchId] = useState<string | null>(null);
  const [locateRequest, setLocateRequest] = useState<GlobeLocateRequest | null>(null);

  const { ref: weekChartRef, inView: weekChartInView } = useInView('180px');
  const { ref: bottomRowRef, inView: bottomRowInView } = useInView('200px');

  // Check enabled plugins through shared plugin registry (zero hard dependencies on plugin folders)
  const enabledPluginNames = useMemo(
    () => new Set(getEnabledPlugins().map((p) => p.name)),
    []
  );
  const isPayrollPluginOn = enabledPluginNames.has('payroll');
  const isWelfarePluginOn = enabledPluginNames.has('welfare-check');
  const isSosPluginOn = enabledPluginNames.has('sos');
  const extraPluginWidgets = useMemo(
    () => getPluginDashboardWidgets().filter((w) => w.name !== 'payroll'),
    []
  );

  const showPayrollAdminSlots = isPayrollPluginOn && isAdmin;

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

  const handleChangeFilters = useCallback((patch: Partial<DashboardFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  // ── 1. Clients & Branches (60s polling) ──────────────────────────────────
  const clientsQuery = useQuery({
    queryKey: ['dashboardClients'],
    queryFn: () => api.getClients({ limit: 100 }),
    refetchInterval: isTabVisible ? 60_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  const branchesQuery = useQuery({
    queryKey: ['dashboardBranchesAll'],
    queryFn: () => api.getBranches({ limit: 100, is_active: true }),
    refetchInterval: isTabVisible ? 60_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  const allClients: DashboardClientOption[] = useMemo(
    () => clientsQuery.data?.items ?? [],
    [clientsQuery.data]
  );

  const allBranches: DashboardBranchOption[] = useMemo(
    () => branchesQuery.data?.items ?? [],
    [branchesQuery.data]
  );

  const branchById = useMemo(() => {
    const map = new Map<string, DashboardBranchOption>();
    for (const b of allBranches) {
      map.set(b.id, b);
    }
    return map;
  }, [allBranches]);

  const branchClientMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of allBranches) {
      if (b.client?.name) map.set(b.id, b.client.name);
    }
    return map;
  }, [allBranches]);

  const matchesSiteFilter = useCallback(
    (branchId?: string | null, clientId?: string | null): boolean => {
      if (filters.branchId) {
        return branchId === filters.branchId;
      }
      if (filters.clientId) {
        if (clientId) return clientId === filters.clientId;
        if (branchId) {
          const b = branchById.get(branchId);
          return (b?.client_id ?? b?.client?.id) === filters.clientId;
        }
        return false;
      }
      return true;
    },
    [filters.branchId, filters.clientId, branchById]
  );

  const activeClientBranches = useMemo(() => {
    const activeClientIds =
      allClients.length > 0
        ? new Set(allClients.filter((c) => !c.status || c.status === 'active').map((c) => c.id))
        : null;

    return allBranches.filter((b) => {
      const cId = b.client_id ?? b.client?.id ?? null;
      if (activeClientIds && cId && allClients.length < 100 && !activeClientIds.has(cId)) {
        return false;
      }
      return true;
    });
  }, [allBranches, allClients]);

  // ── 2. Today Stats Query (30s polling) ───────────────────────────────────
  const statsQuery = useQuery({
    queryKey: ['dashboardStats'],
    queryFn: () => api.getDashboardStats(),
    refetchInterval: isTabVisible ? 30_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });

  // ── 3. On-Duty Roster Query (30s polling) ────────────────────────────────
  const rosterQuery = useQuery({
    queryKey: ['dashboardActiveRoster'],
    queryFn: () => api.getActiveAttendance(),
    refetchInterval: isTabVisible ? 30_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });

  // ── 4. Urgent Alerts Query (10s polling as required) ─────────────────────
  const alertsQuery = useQuery({
    queryKey: ['dashboardOpenAlerts'],
    queryFn: () => api.getAlerts({ status: 'open' }),
    refetchInterval: isTabVisible ? 10_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 5_000,
  });

  const ackAlertsQuery = useQuery({
    queryKey: ['dashboardAcknowledgedAlerts'],
    queryFn: () => api.getAlerts({ status: 'acknowledged' }),
    refetchInterval: isTabVisible ? 10_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 5_000,
  });

  // Optional SOS enrichment when SOS plugin is enabled (10s polling)
  const sosActiveQuery = useQuery({
    queryKey: ['dashboardSosActive'],
    queryFn: () => apiFetch<{ activeAlerts?: any[] }>('/sos/active'),
    enabled: isSosPluginOn,
    refetchInterval: isTabVisible && isSosPluginOn ? 10_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 5_000,
    retry: false,
  });

  // ── 5. Attendance Week Query (60s polling, Mon–Sun + 7d sparklines) ──────
  const { attStartStr, attEndStr, weekDates, sparkDates, todayStr } = useMemo(() => {
    const now = new Date();
    const today = formatDateYmd(now);

    // Current week Monday -> Sunday
    const dayOfWeek = now.getDay(); // 0=Sun..6=Sat
    const diffToMon = (dayOfWeek + 6) % 7;
    const monday = new Date(now);
    monday.setDate(now.getDate() - diffToMon);
    monday.setHours(0, 0, 0, 0);

    const weekArr: Array<{ label: string; dateStr: string; isToday: boolean }> = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const ds = formatDateYmd(d);
      weekArr.push({
        label: d.toLocaleDateString('en-GB', { weekday: 'short' }),
        dateStr: ds,
        isToday: ds === today,
      });
    }

    // Rolling 7 days ending today for sparklines & vs yesterday
    const sevenStart = new Date(now);
    sevenStart.setDate(now.getDate() - 6);
    sevenStart.setHours(0, 0, 0, 0);

    const sparkArr: string[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      sparkArr.push(formatDateYmd(d));
    }

    const startDate = monday < sevenStart ? monday : sevenStart;
    const endDate = weekArr[6].dateStr > today ? weekArr[6].dateStr : today;

    return {
      attStartStr: formatDateYmd(startDate),
      attEndStr: endDate,
      weekDates: weekArr,
      sparkDates: sparkArr,
      todayStr: today,
    };
  }, []);

  const attendanceWeekQuery = useQuery({
    queryKey: ['dashboardAttendanceWeek', attStartStr, attEndStr],
    queryFn: () =>
      api.getAttendance({
        start_date: attStartStr,
        end_date: attEndStr,
        limit: 100,
      }),
    refetchInterval: isTabVisible ? 60_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  // ── 6. Patrol Logs Query (60s polling, lazy when bottom row enters view) ─
  const patrolStartDateStr = useMemo(() => {
    const d = new Date();
    if (filters.timeRange === '30d') d.setDate(d.getDate() - 29);
    else if (filters.timeRange === '7d') d.setDate(d.getDate() - 6);
    return formatDateYmd(d);
  }, [filters.timeRange]);

  const patrolQuery = useQuery({
    queryKey: ['dashboardPatrolLogs', patrolStartDateStr],
    queryFn: () =>
      api.getPatrolLogs({
        start_date: patrolStartDateStr,
        limit: 100,
      }),
    enabled: bottomRowInView,
    refetchInterval: isTabVisible && bottomRowInView ? 60_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  // ── 7. Welfare Checks Query (45s polling, only when welfare-check plugin on)
  const welfareQuery = useQuery({
    queryKey: ['dashboardWelfareToday', todayStr],
    queryFn: () =>
      apiFetch<{ items?: any[] }>(
        `/welfare-check/records?start_date=${todayStr}&limit=100`
      ),
    enabled: isWelfarePluginOn,
    refetchInterval: isTabVisible && isWelfarePluginOn ? 45_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 25_000,
    retry: false,
  });

  // ── 8. Client Requests Query (60s polling, lazy when bottom row enters view)
  const targetClientsForRequests = useMemo(() => {
    if (filters.clientId) {
      return allClients.filter((c) => c.id === filters.clientId);
    }
    return allClients.slice(0, 10);
  }, [allClients, filters.clientId]);

  const clientRequestsQuery = useQuery({
    queryKey: [
      'dashboardClientRequests',
      filters.clientId || 'all',
      targetClientsForRequests.map((c) => c.id).join(','),
    ],
    queryFn: async () => {
      if (targetClientsForRequests.length === 0) return [];
      const settled = await Promise.allSettled(
        targetClientsForRequests.map(async (client) => {
          const items = await apiFetch<any[]>(`/client/management/${client.id}/requests`);
          return (Array.isArray(items) ? items : []).map(
            (r): DashboardClientRequestItem => ({
              id: r.id,
              client_id: client.id,
              client_name: client.name,
              client_photo: client.contact_photo || null,
              branch_id: r.branch_id ?? null,
              branch_name: r.branch_name ?? null,
              title: r.title || '',
              message: r.message || '',
              status: r.status || 'open',
              created_at: r.created_at,
              updated_at: r.updated_at,
            })
          );
        })
      );
      const merged: DashboardClientRequestItem[] = [];
      for (const res of settled) {
        if (res.status === 'fulfilled') merged.push(...res.value);
      }
      return merged.sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    },
    enabled: bottomRowInView && targetClientsForRequests.length > 0,
    refetchInterval: isTabVisible && bottomRowInView ? 60_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  // ── 9. Payroll Plugin Queries (Live Pay, Pay Queries, Pay Periods + SSE) ──
  const livePayrollQuery = useQuery({
    queryKey: ['dashboardPayrollLive', filters.clientId, filters.branchId],
    queryFn: () => {
      const q = new URLSearchParams();
      if (filters.clientId) q.set('client_id', filters.clientId);
      if (filters.branchId) q.set('branch_id', filters.branchId);
      const qs = q.toString();
      return apiFetch<any>(`/payroll/live${qs ? `?${qs}` : ''}`);
    },
    enabled: showPayrollAdminSlots,
    refetchInterval: isTabVisible && showPayrollAdminSlots ? 30_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });

  const payTicketsSummaryQuery = useQuery({
    queryKey: ['dashboardPayrollTicketsSummary'],
    queryFn: () => apiFetch<any>('/payroll/tickets/summary'),
    enabled: showPayrollAdminSlots && bottomRowInView,
    refetchInterval: isTabVisible && showPayrollAdminSlots && bottomRowInView ? 45_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 25_000,
  });

  const payTicketsListQuery = useQuery({
    queryKey: ['dashboardPayrollTicketsList'],
    queryFn: () => apiFetch<any[]>('/payroll/tickets'),
    enabled: showPayrollAdminSlots && bottomRowInView,
    refetchInterval: isTabVisible && showPayrollAdminSlots && bottomRowInView ? 45_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 25_000,
  });

  const payPeriodsQuery = useQuery({
    queryKey: ['dashboardPayrollPeriods'],
    queryFn: () => apiFetch<any>('/payroll/periods?limit=20&offset=0'),
    enabled: showPayrollAdminSlots && bottomRowInView,
    refetchInterval: isTabVisible && showPayrollAdminSlots && bottomRowInView ? 60_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  // Realtime Payroll SSE subscription (only when payroll plugin is ON and user is admin)
  useEffect(() => {
    if (!showPayrollAdminSlots) return;
    let closed = false;
    let controller: AbortController | null = null;
    let retryTimer: number | null = null;

    const connect = async () => {
      if (closed) return;
      const token = getAccessToken();
      if (!token) return;

      controller = new AbortController();
      try {
        const res = await fetch('/api/payroll/events/stream', {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'text/event-stream',
          },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) throw new Error(`SSE ${res.status}`);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!closed) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            const dataLine = frame.split('\n').find((l) => l.startsWith('data:'));
            if (!dataLine) continue;
            try {
              const parsed = JSON.parse(dataLine.slice(5).trim());
              if (parsed?.type) {
                queryClient.invalidateQueries({ queryKey: ['dashboardPayrollLive'] });
                queryClient.invalidateQueries({ queryKey: ['dashboardPayrollTicketsSummary'] });
                queryClient.invalidateQueries({ queryKey: ['dashboardPayrollTicketsList'] });
                queryClient.invalidateQueries({ queryKey: ['dashboardPayrollPeriods'] });
              }
            } catch {
              // Ignore heartbeat frames
            }
          }
        }
      } catch {
        // Reconnect gently unless unmounted
      }

      if (!closed) {
        retryTimer = window.setTimeout(connect, 5000);
      }
    };

    connect();

    return () => {
      closed = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      controller?.abort();
    };
  }, [showPayrollAdminSlots, queryClient]);

  // ── Derived Filtered & Globe Data ────────────────────────────────────────
  const allActiveEmployeesRaw = useMemo(
    () =>
      Array.isArray(rosterQuery.data)
        ? rosterQuery.data
        : statsQuery.data?.activeEmployees ?? [],
    [rosterQuery.data, statsQuery.data?.activeEmployees]
  );

  const activeEmployees = useMemo(
    () =>
      allActiveEmployeesRaw.filter((row: any) =>
        matchesSiteFilter(row.shift?.branch?.id ?? row.shift?.branch_id ?? null)
      ),
    [allActiveEmployeesRaw, matchesSiteFilter]
  );

  const allOpenAlertsUnfiltered: DashboardAlertItem[] = useMemo(() => {
    const rawAlerts = Array.isArray(alertsQuery.data)
      ? alertsQuery.data
      : statsQuery.data?.recentAlerts ?? [];

    const sosMapByAlertId = new Map<string, any>();
    const sosList = sosActiveQuery.data?.activeAlerts ?? [];
    for (const s of sosList) {
      if (s.alert_id) sosMapByAlertId.set(s.alert_id, s);
    }

    return rawAlerts.map((a: any): DashboardAlertItem => {
      const bId = a.branch_id ?? a.branch?.id ?? null;
      const matchedSos = sosMapByAlertId.get(a.id);
      return {
        id: a.id,
        type: a.type || 'alert',
        severity: a.severity || 'medium',
        status: a.status || 'open',
        message: a.message || '',
        branch_id: bId,
        created_at: a.created_at,
        branch:
          a.branch ??
          (bId && branchById.get(bId) ? { id: bId, name: branchById.get(bId)!.name } : null),
        sosId: matchedSos?.id,
        guardName: matchedSos?.user_name ?? null,
        clientName: bId ? branchClientMap.get(bId) ?? null : null,
      };
    });
  }, [
    alertsQuery.data,
    statsQuery.data?.recentAlerts,
    sosActiveQuery.data?.activeAlerts,
    branchById,
    branchClientMap,
  ]);

  const openAlerts: DashboardAlertItem[] = useMemo(
    () =>
      allOpenAlertsUnfiltered.filter((a) =>
        matchesSiteFilter(a.branch_id ?? a.branch?.id ?? null)
      ),
    [allOpenAlertsUnfiltered, matchesSiteFilter]
  );

  const allAckAlertsUnfiltered: DashboardAlertItem[] = useMemo(() => {
    const rawAck = Array.isArray(ackAlertsQuery.data) ? ackAlertsQuery.data : [];
    return rawAck.map((a: any): DashboardAlertItem => {
      const bId = a.branch_id ?? a.branch?.id ?? null;
      return {
        id: a.id,
        type: a.type || 'alert',
        severity: a.severity || 'medium',
        status: a.status || 'acknowledged',
        message: a.message || '',
        branch_id: bId,
        created_at: a.created_at,
        branch:
          a.branch ??
          (bId && branchById.get(bId) ? { id: bId, name: branchById.get(bId)!.name } : null),
        clientName: bId ? branchClientMap.get(bId) ?? null : null,
      };
    });
  }, [ackAlertsQuery.data, branchById, branchClientMap]);

  const hasCriticalAlert = useMemo(
    () =>
      openAlerts.some(
        (a) =>
          a.severity.toLowerCase() === 'critical' || a.type.toLowerCase() === 'sos'
      ),
    [openAlerts]
  );

  // Weekly Attendance Chart + Today Sparklines
  const attendanceMetrics = useMemo(() => {
    const records: any[] = attendanceWeekQuery.data?.items ?? [];
    const filteredRecords = records.filter((rec) =>
      matchesSiteFilter(rec.shift?.branch?.id ?? rec.shift?.branch_id ?? null)
    );

    // 1. Monday–Sunday stacked buckets
    const weekBuckets = new Map<string, AttendanceWeekDay>(
      weekDates.map((wd) => [
        wd.dateStr,
        {
          label: wd.label,
          dateStr: wd.dateStr,
          onTimeCount: 0,
          lateCount: 0,
          absentCount: 0,
          total: 0,
          isToday: wd.isToday,
        },
      ])
    );

    // 2. Rolling 7-day sparkline buckets
    const sparkBuckets = new Map<
      string,
      { total: number; late: number; absent: number }
    >(sparkDates.map((ds) => [ds, { total: 0, late: 0, absent: 0 }]));

    for (const rec of filteredRecords) {
      const ts = rec.check_in_at || rec.created_at;
      if (!ts) continue;
      const ds = String(ts).slice(0, 10);
      const st = String(rec.status || '').toLowerCase();

      const wb = weekBuckets.get(ds);
      if (wb) {
        wb.total += 1;
        if (st === 'late') wb.lateCount += 1;
        else if (st === 'absent') wb.absentCount += 1;
        else wb.onTimeCount += 1;
      }

      const sb = sparkBuckets.get(ds);
      if (sb) {
        sb.total += 1;
        if (st === 'late') sb.late += 1;
        else if (st === 'absent') sb.absent += 1;
      }
    }

    const chartDays = weekDates.map((wd) => weekBuckets.get(wd.dateStr)!);
    const maxCount = Math.max(...chartDays.map((d) => d.total), 1);
    const totalCount = chartDays.reduce((sum, d) => sum + d.total, 0);

    const sparkArr = sparkDates.map((ds) => sparkBuckets.get(ds)!);
    const todayB = sparkArr[sparkArr.length - 1];
    const yestB = sparkArr[sparkArr.length - 2];
    const hasSparkTotals = sparkArr.some((s) => s.total > 0);

    return {
      chartDays,
      maxCount,
      totalCount,
      attendanceSeries: sparkArr.map((s) => s.total),
      lateSeries: sparkArr.map((s) => s.late),
      absentSeries: sparkArr.map((s) => s.absent),
      todayLateFiltered: todayB?.late ?? 0,
      todayAbsentFiltered: todayB?.absent ?? 0,
      onDutyDeltaText: hasSparkTotals
        ? formatVsYesterday(todayB.total, yestB.total, 'shifts')
        : undefined,
      lateDeltaText: hasSparkTotals
        ? formatVsYesterday(todayB.late, yestB.late, 'late')
        : undefined,
      absentDeltaText: hasSparkTotals
        ? formatVsYesterday(todayB.absent, yestB.absent, 'absent')
        : undefined,
    };
  }, [attendanceWeekQuery.data, weekDates, sparkDates, matchesSiteFilter]);

  const isFilteredBySite = Boolean(filters.clientId || filters.branchId);

  const todayStatsValues = useMemo(() => {
    if (!isFilteredBySite) {
      return {
        onDutyCount: statsQuery.data?.onDutyCount ?? activeEmployees.length,
        lateCount: statsQuery.data?.lateCount ?? 0,
        absentCount: statsQuery.data?.absentCount ?? 0,
        missedPatrolsCount: statsQuery.data?.missedPatrolsCount ?? 0,
        openAlertsCount: statsQuery.data?.openAlertsCount ?? openAlerts.length,
        isFallback: false,
      };
    }

    const missedPatrols = openAlerts.filter(
      (a) => a.type.toLowerCase() === 'missed_patrol'
    ).length;
    const isAttendanceTruncated =
      (attendanceWeekQuery.data?.pagination?.total ?? 0) > 100;

    return {
      onDutyCount: activeEmployees.length,
      lateCount: isAttendanceTruncated
        ? statsQuery.data?.lateCount ?? 0
        : attendanceMetrics.todayLateFiltered,
      absentCount: isAttendanceTruncated
        ? statsQuery.data?.absentCount ?? 0
        : attendanceMetrics.todayAbsentFiltered,
      missedPatrolsCount: missedPatrols,
      openAlertsCount: openAlerts.length,
      isFallback: isAttendanceTruncated,
    };
  }, [
    isFilteredBySite,
    statsQuery.data,
    activeEmployees.length,
    openAlerts,
    attendanceWeekQuery.data?.pagination?.total,
    attendanceMetrics.todayLateFiltered,
    attendanceMetrics.todayAbsentFiltered,
  ]);

  // Welfare dot status by attendance_id
  const welfareStatusByAttendance = useMemo(() => {
    const map = new Map<string, WelfareDotStatus>();
    const items: any[] = welfareQuery.data?.items ?? [];
    for (const item of items) {
      if (!item.attendance_id) continue;
      // items are newest-first or chronological; prioritize missed > pending > answered
      const prev = map.get(item.attendance_id);
      const st = item.status as WelfareDotStatus;
      if (!prev || st === 'missed' || (st === 'pending' && prev === 'answered')) {
        map.set(item.attendance_id, st);
      }
    }
    return map;
  }, [welfareQuery.data]);

  // Patrol Completion Stats (filtered by site & timeRange)
  const patrolStats: PatrolCompletionStats = useMemo(() => {
    const rawScans: any[] = patrolQuery.data?.scans ?? patrolQuery.data?.items ?? [];
    const filteredScans = rawScans.filter(
      (s) =>
        matchesSiteFilter(s.qr?.branch?.id ?? s.qr?.branch_id ?? null) &&
        isWithinTimeRange(s.server_time || s.device_time, filters.timeRange)
    );

    const missedAlerts = openAlerts.filter(
      (a) =>
        a.type.toLowerCase() === 'missed_patrol' &&
        isWithinTimeRange(a.created_at, filters.timeRange)
    );

    const branchMap = new Map<
      string,
      { branchId: string; branchName: string; completed: number; missed: number }
    >();

    const ensureBranch = (bId: string, bName: string) => {
      let entry = branchMap.get(bId);
      if (!entry) {
        entry = { branchId: bId, branchName: bName, completed: 0, missed: 0 };
        branchMap.set(bId, entry);
      }
      return entry;
    };

    const latestMissed: MissedCheckpointItem[] = [];

    for (const s of filteredScans) {
      const bId = s.qr?.branch?.id ?? s.qr?.branch_id ?? 'unknown';
      const bName = s.qr?.branch?.name ?? branchById.get(bId)?.name ?? 'Site';
      const entry = ensureBranch(bId, bName);
      if (s.is_anomaly) {
        entry.missed += 1;
        latestMissed.push({
          id: `scan-${s.id}`,
          label: `${s.qr?.name || 'Checkpoint'} (${s.anomaly_reason || 'Anomaly'})`,
          branchName: bName,
          createdAt: s.server_time || s.device_time,
        });
      } else {
        entry.completed += 1;
      }
    }

    for (const a of missedAlerts) {
      const bId = a.branch_id || a.branch?.id || 'unknown';
      const bName = a.branch?.name || branchById.get(bId)?.name || 'Site';
      const entry = ensureBranch(bId, bName);
      entry.missed += 1;
      latestMissed.push({
        id: `alert-${a.id}`,
        label: a.message || 'Missed patrol checkpoint',
        branchName: bName,
        createdAt: a.created_at,
      });
    }

    latestMissed.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    const completed = filteredScans.filter((s) => !s.is_anomaly).length;
    const scanAnomalies = filteredScans.filter((s) => s.is_anomaly).length;
    const missed = scanAnomalies + missedAlerts.length;
    const total = completed + missed;
    const rate = total > 0 ? Math.round((completed / total) * 100) : 0;

    const byBranch: PatrolBranchBreakdown[] = Array.from(branchMap.values())
      .map((b) => {
        const bTotal = b.completed + b.missed;
        return {
          ...b,
          rate: bTotal > 0 ? Math.round((b.completed / bTotal) * 100) : 0,
        };
      })
      .sort((a, b) => b.completed + b.missed - (a.completed + a.missed));

    return {
      completed,
      missed,
      total,
      rate,
      hasData: total > 0,
      byBranch,
      latestMissed,
    };
  }, [patrolQuery.data, openAlerts, matchesSiteFilter, filters.timeRange, branchById]);

  // Client Requests (filtered by site & timeRange)
  const filteredClientRequests = useMemo(() => {
    const list = clientRequestsQuery.data ?? [];
    return list.filter((req) => {
      if (filters.clientId && req.client_id !== filters.clientId) return false;
      if (filters.branchId && req.branch_id && req.branch_id !== filters.branchId) return false;
      return isWithinTimeRange(req.created_at, filters.timeRange);
    });
  }, [clientRequestsQuery.data, filters.clientId, filters.branchId, filters.timeRange]);

  // Live Pay Summary
  const livePayData: LivePaySummaryData | null = useMemo(() => {
    const res = livePayrollQuery.data;
    if (!res) return null;
    const rows = res.rows ?? res.active_shifts ?? [];
    return {
      currency: res.currency || 'GBP',
      totalEarnedTodayPence:
        res.total_earned_today_pence ?? res.summary?.total_earned_today_pence ?? 0,
      guardsEarningNow:
        res.guards_earning_now_count ?? res.summary?.guards_earning_now_count ?? 0,
      completedTodayCount: res.summary?.completed_today_count ?? 0,
      waitingForClockOutCount: res.summary?.waiting_for_clock_out_count ?? 0,
      updateMode: res.update_mode || 'HOURLY',
      nextUpdateLocalTime:
        rows.find((r: any) => r.next_update_local_time)?.next_update_local_time ?? null,
    };
  }, [livePayrollQuery.data]);

  // Pay Queries Donut + Latest + Weeks to Approve
  const payQueriesSummary = useMemo(() => {
    const summary = payTicketsSummaryQuery.data;
    const tickets: any[] = Array.isArray(payTicketsListQuery.data)
      ? payTicketsListQuery.data
      : [];
    const byStatus: PayQueriesStatusCounts = {
      OPEN: summary?.by_status?.OPEN ?? 0,
      IN_REVIEW: summary?.by_status?.IN_REVIEW ?? 0,
      ANSWERED: summary?.by_status?.ANSWERED ?? 0,
      REOPENED: summary?.by_status?.REOPENED ?? 0,
      RESOLVED: summary?.by_status?.RESOLVED ?? 0,
    };

    const latestQueries: PayQuerySummaryItem[] = tickets
      .slice()
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 4);

    const periods: any[] = payPeriodsQuery.data?.periods ?? [];
    const inReview = periods.filter((p) => p.status === 'IN_REVIEW').length;
    const openOrReview = periods.filter(
      (p) => p.status === 'IN_REVIEW' || p.status === 'OPEN'
    ).length;

    return {
      byStatus,
      latestQueries,
      weeksToApproveCount: inReview > 0 ? inReview : openOrReview,
    };
  }, [payTicketsSummaryQuery.data, payTicketsListQuery.data, payPeriodsQuery.data]);

  // Last updated timestamp across active queries
  const lastUpdatedAt = Math.max(
    statsQuery.dataUpdatedAt || 0,
    rosterQuery.dataUpdatedAt || 0,
    alertsQuery.dataUpdatedAt || 0,
    attendanceWeekQuery.dataUpdatedAt || 0,
    livePayrollQuery.dataUpdatedAt || 0
  );

  const isAnyFetching =
    statsQuery.isFetching ||
    rosterQuery.isFetching ||
    alertsQuery.isFetching ||
    attendanceWeekQuery.isFetching ||
    patrolQuery.isFetching ||
    livePayrollQuery.isFetching;

  const handleManualRefresh = useCallback(async () => {
    if (isManualRefreshingRef.current) return;
    isManualRefreshingRef.current = true;
    try {
      await Promise.all([
        statsQuery.refetch(),
        rosterQuery.refetch(),
        alertsQuery.refetch(),
        ackAlertsQuery.refetch(),
        attendanceWeekQuery.refetch(),
        branchesQuery.refetch(),
        clientsQuery.refetch(),
        bottomRowInView ? patrolQuery.refetch() : Promise.resolve(),
        bottomRowInView ? clientRequestsQuery.refetch() : Promise.resolve(),
        showPayrollAdminSlots ? livePayrollQuery.refetch() : Promise.resolve(),
        showPayrollAdminSlots && bottomRowInView
          ? Promise.all([
              payTicketsSummaryQuery.refetch(),
              payTicketsListQuery.refetch(),
              payPeriodsQuery.refetch(),
            ])
          : Promise.resolve(),
      ]);
    } finally {
      isManualRefreshingRef.current = false;
    }
  }, [
    statsQuery,
    rosterQuery,
    alertsQuery,
    ackAlertsQuery,
    attendanceWeekQuery,
    branchesQuery,
    clientsQuery,
    bottomRowInView,
    patrolQuery,
    clientRequestsQuery,
    showPayrollAdminSlots,
    livePayrollQuery,
    payTicketsSummaryQuery,
    payTicketsListQuery,
    payPeriodsQuery,
  ]);

  const handleAcknowledgeAlert = useCallback(
    async (alert: DashboardAlertItem) => {
      if (isSosPluginOn && alert.sosId) {
        await apiFetch(`/sos/${alert.sosId}/acknowledge`, {
          method: 'PATCH',
          body: JSON.stringify({}),
        });
      } else {
        await api.updateAlertStatus(alert.id, 'acknowledged');
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['dashboardOpenAlerts'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboardAcknowledgedAlerts'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboardStats'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboardSosActive'] }),
      ]);
    },
    [isSosPluginOn, queryClient]
  );

  const handleLocateBranch = useCallback((branchId: string) => {
    setHighlightedBranchId(branchId);
    setLocateRequest((prev) => ({
      branchId,
      seq: (prev?.seq ?? 0) + 1,
    }));
  }, []);

  const handleSelectBranchFromGlobe = useCallback((branch: DashboardBranchOption) => {
    setHighlightedBranchId(branch.id);
    setFilters((prev) => ({
      ...prev,
      branchId: prev.branchId === branch.id ? '' : branch.id,
    }));
  }, []);

  return (
    <div className="dash-root">
      <div className="dash-grid">
        {/* Row 1: Full-width Top Bar */}
        <WidgetErrorBoundary>
          <DashboardTopBar
            adminFirstName={adminFirstName}
            firstBranch={allBranches[0] ?? null}
            clients={allClients}
            branches={allBranches}
            filters={filters}
            onChangeFilters={handleChangeFilters}
            lastUpdatedAt={lastUpdatedAt}
            isRefreshing={isAnyFetching}
            onRefresh={handleManualRefresh}
            onNavigate={handleNavigate}
          />
        </WidgetErrorBoundary>

        {/* Row 2 Left: Today Stats Card */}
        <WidgetErrorBoundary>
          <TodayStatsCard
            isLoading={statsQuery.isLoading && !statsQuery.data}
            error={!statsQuery.data ? getErrMessage(statsQuery.error) : null}
            onRetry={() => statsQuery.refetch()}
            filters={filters}
            isUnfilterableFallback={todayStatsValues.isFallback}
            onDutyCount={todayStatsValues.onDutyCount}
            lateCount={todayStatsValues.lateCount}
            absentCount={todayStatsValues.absentCount}
            missedPatrolsCount={todayStatsValues.missedPatrolsCount}
            openAlertsCount={todayStatsValues.openAlertsCount}
            hasCriticalAlert={hasCriticalAlert}
            attendanceDailySeries={attendanceMetrics.attendanceSeries}
            lateDailySeries={attendanceMetrics.lateSeries}
            absentDailySeries={attendanceMetrics.absentSeries}
            onDutyDeltaText={attendanceMetrics.onDutyDeltaText}
            lateDeltaText={attendanceMetrics.lateDeltaText}
            absentDeltaText={attendanceMetrics.absentDeltaText}
            onNavigate={handleNavigate}
          />
        </WidgetErrorBoundary>

        {/* Row 2 Center: Live Sites GlobeStage */}
        <WidgetErrorBoundary>
          <GlobeStage
            branches={activeClientBranches}
            alerts={allOpenAlertsUnfiltered}
            acknowledgedAlerts={allAckAlertsUnfiltered}
            activeEmployees={allActiveEmployeesRaw}
            filters={filters}
            highlightedBranchId={highlightedBranchId}
            locateRequest={locateRequest}
            onClearHighlight={() => setHighlightedBranchId(null)}
            onSelectBranch={handleSelectBranchFromGlobe}
            onAcknowledgeAlert={handleAcknowledgeAlert}
            onNavigate={handleNavigate}
            isLoading={branchesQuery.isLoading && allBranches.length === 0}
            error={allBranches.length === 0 ? getErrMessage(branchesQuery.error) : null}
            onRetry={() => branchesQuery.refetch()}
          />
        </WidgetErrorBoundary>

        {/* Row 2 Right: Urgent Alerts + Live Pay Today (Payroll plugin slot) */}
        <div className="dash-right-col">
          <WidgetErrorBoundary>
            <UrgentAlertsCard
              isLoading={alertsQuery.isLoading && !alertsQuery.data && !statsQuery.data}
              error={
                !alertsQuery.data && !statsQuery.data
                  ? getErrMessage(alertsQuery.error)
                  : null
              }
              onRetry={() => alertsQuery.refetch()}
              alerts={openAlerts}
              highlightedBranchId={highlightedBranchId}
              onLocateBranch={handleLocateBranch}
              onAcknowledge={handleAcknowledgeAlert}
              onNavigate={handleNavigate}
            />
          </WidgetErrorBoundary>

          {showPayrollAdminSlots && (
            <WidgetErrorBoundary>
              <LivePayCard
                isLoading={livePayrollQuery.isLoading && !livePayrollQuery.data}
                error={!livePayrollQuery.data ? getErrMessage(livePayrollQuery.error) : null}
                onRetry={() => livePayrollQuery.refetch()}
                data={livePayData}
                onNavigate={handleNavigate}
              />
            </WidgetErrorBoundary>
          )}
        </div>

        {/* Row 3 Columns 1 & 2: On-Duty Roster */}
        <WidgetErrorBoundary>
          <RosterCard
            isLoading={rosterQuery.isLoading && !rosterQuery.data && !statsQuery.data}
            error={
              !rosterQuery.data && !statsQuery.data ? getErrMessage(rosterQuery.error) : null
            }
            onRetry={() => rosterQuery.refetch()}
            employees={activeEmployees}
            branchClientMap={branchClientMap}
            showWelfareDot={isWelfarePluginOn}
            welfareStatusByAttendance={welfareStatusByAttendance}
            onNavigate={handleNavigate}
          />
        </WidgetErrorBoundary>

        {/* Row 3 Column 3: Attendance This Week (Lazy Chart) */}
        <div ref={weekChartRef} className="dash-week-wrap">
          {weekChartInView ? (
            <WidgetErrorBoundary fallback={<AttendanceWeekSkeleton />}>
              <Suspense fallback={<AttendanceWeekSkeleton />}>
                <LazyAttendanceWeekCard
                  isLoading={attendanceWeekQuery.isLoading && !attendanceWeekQuery.data}
                  error={
                    !attendanceWeekQuery.data
                      ? getErrMessage(attendanceWeekQuery.error)
                      : null
                  }
                  onRetry={() => attendanceWeekQuery.refetch()}
                  days={attendanceMetrics.chartDays}
                  maxCount={attendanceMetrics.maxCount}
                  totalCount={attendanceMetrics.totalCount}
                  branchId={filters.branchId || undefined}
                  onNavigate={handleNavigate}
                />
              </Suspense>
            </WidgetErrorBoundary>
          ) : (
            <AttendanceWeekSkeleton />
          )}
        </div>

        {/* Row 4: Patrol Completion (ring), Client Requests, Pay Queries (ring, plugin slot) */}
        <div
          ref={bottomRowRef}
          className={`dash-bottom-row${showPayrollAdminSlots ? '' : ' is-two-cols'}`}
        >
          {bottomRowInView ? (
            <>
              <WidgetErrorBoundary fallback={<BottomRingSkeleton />}>
                <Suspense fallback={<BottomRingSkeleton />}>
                  <LazyPatrolCompletionCard
                    isLoading={patrolQuery.isLoading && !patrolQuery.data}
                    error={!patrolQuery.data ? getErrMessage(patrolQuery.error) : null}
                    onRetry={() => patrolQuery.refetch()}
                    stats={patrolStats}
                    onNavigate={handleNavigate}
                  />
                </Suspense>
              </WidgetErrorBoundary>

              <WidgetErrorBoundary>
                <ClientRequestsCard
                  isLoading={
                    (clientsQuery.isLoading && allClients.length === 0) ||
                    (clientRequestsQuery.isLoading && !clientRequestsQuery.data)
                  }
                  error={
                    !clientRequestsQuery.data && !clientsQuery.isLoading
                      ? getErrMessage(clientRequestsQuery.error)
                      : null
                  }
                  onRetry={() => clientRequestsQuery.refetch()}
                  requests={filteredClientRequests}
                  onNavigate={handleNavigate}
                />
              </WidgetErrorBoundary>

              {showPayrollAdminSlots && (
                <WidgetErrorBoundary fallback={<BottomRingSkeleton />}>
                  <Suspense fallback={<BottomRingSkeleton />}>
                    <LazyPayQueriesCard
                      isLoading={
                        (payTicketsSummaryQuery.isLoading && !payTicketsSummaryQuery.data) ||
                        (payTicketsListQuery.isLoading && !payTicketsListQuery.data)
                      }
                      error={
                        !payTicketsSummaryQuery.data
                          ? getErrMessage(payTicketsSummaryQuery.error)
                          : null
                      }
                      onRetry={() => {
                        payTicketsSummaryQuery.refetch();
                        payTicketsListQuery.refetch();
                        payPeriodsQuery.refetch();
                      }}
                      byStatus={payQueriesSummary.byStatus}
                      latestQueries={payQueriesSummary.latestQueries}
                      weeksToApproveCount={payQueriesSummary.weeksToApproveCount}
                      isFilteredBySite={isFilteredBySite}
                      onNavigate={handleNavigate}
                    />
                  </Suspense>
                </WidgetErrorBoundary>
              )}
            </>
          ) : (
            <>
              <BottomRingSkeleton />
              <BottomRingSkeleton />
              {showPayrollAdminSlots && <BottomRingSkeleton />}
            </>
          )}
        </div>

        {/* Optional Extra Non-Payroll Plugin Widgets */}
        {extraPluginWidgets.length > 0 && (
          <div style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {extraPluginWidgets.map((w) => (
              <WidgetErrorBoundary key={w.name}>{w.element}</WidgetErrorBoundary>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
