import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, apiFetch, getAccessToken } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { getEnabledPlugins, getPluginDashboardWidgets } from '../plugins';
import { DASHBOARD_REFRESH_EVENT } from '../features/notifications';
import { getGreetingFirstName } from '../utils/userName';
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
  formatLocalYmd,
  getTimeRangeBounds,
  isWithinBounds,
  type DashboardAlertItem,
  type DashboardBranchOption,
  type DashboardClientOption,
  type DashboardFilters,
  type TimeRangeFilter,
} from './dashboard/dashboardTypes';
import { parseBranchCoordinates } from './dashboard/globeDataUtils';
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

function formatVsPreviousPeriod(current: number, previous: number): string {
  const diff = current - previous;
  if (diff === 0) return `No change (${previous}) vs previous period`;
  const sign = diff > 0 ? '+' : '';
  return `${sign}${diff} vs previous period`;
}

function formatHmsTime(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function getErrMessage(err: unknown): string | null {
  if (!err) return null;
  if (typeof err === 'object' && 'message' in err && typeof (err as any).message === 'string') {
    return (err as any).message;
  }
  return 'Unable to load widget data';
}

const MAX_ENTITY_PAGES = 50;
const MAX_REPORT_PAGES = 10;
const TIME_RANGE_STORAGE_KEY = 'rsg_dashboard_time_range';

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

function mergeUniqueById<T extends { id: string }>(pages: T[][]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const list of pages) {
    for (const item of list) {
      if (!item || !item.id || seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
  }
  return out;
}

async function fetchAllClients(): Promise<{
  items: DashboardClientOption[];
  pagination: { total: number; totalPages: number; pagesLoaded: number };
}> {
  const first = await api.getClients({ page: 1, limit: 100 });
  const firstItems: DashboardClientOption[] = Array.isArray(first?.items) ? first.items : [];
  const totalPages = Math.min(
    MAX_ENTITY_PAGES,
    Math.max(1, Number(first?.pagination?.totalPages ?? 1))
  );

  if (totalPages <= 1) {
    return {
      items: firstItems,
      pagination: {
        total: Number(first?.pagination?.total ?? firstItems.length),
        totalPages: 1,
        pagesLoaded: 1,
      },
    };
  }

  const restPages: DashboardClientOption[][] = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, i) =>
      api
        .getClients({ page: i + 2, limit: 100 })
        .then((r): DashboardClientOption[] => (Array.isArray(r?.items) ? r.items : []))
    )
  );
  const merged = mergeUniqueById<DashboardClientOption>([firstItems, ...restPages]);
  return {
    items: merged,
    pagination: {
      total: Number(first?.pagination?.total ?? merged.length),
      totalPages,
      pagesLoaded: totalPages,
    },
  };
}

async function fetchAllBranches(): Promise<{
  items: DashboardBranchOption[];
  pagination: { total: number; totalPages: number; pagesLoaded: number };
}> {
  const first = await api.getBranches({ page: 1, limit: 100 });
  const firstItems: DashboardBranchOption[] = Array.isArray(first?.items) ? first.items : [];
  const totalPages = Math.min(
    MAX_ENTITY_PAGES,
    Math.max(1, Number(first?.pagination?.totalPages ?? 1))
  );

  if (totalPages <= 1) {
    return {
      items: firstItems,
      pagination: {
        total: Number(first?.pagination?.total ?? firstItems.length),
        totalPages: 1,
        pagesLoaded: 1,
      },
    };
  }

  const restPages: DashboardBranchOption[][] = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, i) =>
      api
        .getBranches({ page: i + 2, limit: 100 })
        .then((r): DashboardBranchOption[] => (Array.isArray(r?.items) ? r.items : []))
    )
  );
  const merged = mergeUniqueById<DashboardBranchOption>([firstItems, ...restPages]);
  return {
    items: merged,
    pagination: {
      total: Number(first?.pagination?.total ?? merged.length),
      totalPages,
      pagesLoaded: totalPages,
    },
  };
}

async function fetchAllAttendance(params: {
  start_date: string;
  end_date: string;
  branch_id?: string;
}): Promise<{
  items: any[];
  pagination: { total: number; totalPages: number };
  truncated: boolean;
}> {
  const first = await api.getAttendance({ ...params, page: 1, limit: 100 });
  const firstItems: any[] = Array.isArray(first?.items) ? first.items : [];
  const rawTotalPages = Math.max(1, Number(first?.pagination?.totalPages ?? 1));
  const cappedPages = Math.min(MAX_REPORT_PAGES, rawTotalPages);

  if (cappedPages <= 1) {
    return {
      items: firstItems,
      pagination: {
        total: Number(first?.pagination?.total ?? firstItems.length),
        totalPages: rawTotalPages,
      },
      truncated: rawTotalPages > MAX_REPORT_PAGES,
    };
  }

  const restPages = await Promise.all(
    Array.from({ length: cappedPages - 1 }, (_, i) =>
      api
        .getAttendance({ ...params, page: i + 2, limit: 100 })
        .then((r) => (Array.isArray(r?.items) ? r.items : []))
    )
  );
  return {
    items: mergeUniqueById([firstItems, ...restPages]),
    pagination: {
      total: Number(first?.pagination?.total ?? firstItems.length),
      totalPages: rawTotalPages,
    },
    truncated: rawTotalPages > MAX_REPORT_PAGES,
  };
}

async function fetchAllPatrolLogs(params: {
  start_date: string;
  end_date?: string;
  branch_id?: string;
}): Promise<{
  scans: any[];
  pagination: { total: number; totalPages: number };
  truncated: boolean;
}> {
  const first = await api.getPatrolLogs({ ...params, page: 1, limit: 100 });
  const firstScans: any[] = Array.isArray(first?.scans)
    ? first.scans
    : Array.isArray(first?.items)
    ? first.items
    : [];
  const rawTotalPages = Math.max(1, Number(first?.pagination?.totalPages ?? 1));
  const cappedPages = Math.min(MAX_REPORT_PAGES, rawTotalPages);

  if (cappedPages <= 1) {
    return {
      scans: firstScans,
      pagination: {
        total: Number(first?.pagination?.total ?? firstScans.length),
        totalPages: rawTotalPages,
      },
      truncated: rawTotalPages > MAX_REPORT_PAGES,
    };
  }

  const restPages = await Promise.all(
    Array.from({ length: cappedPages - 1 }, (_, i) =>
      api
        .getPatrolLogs({ ...params, page: i + 2, limit: 100 })
        .then((r) => (Array.isArray(r?.scans) ? r.scans : Array.isArray(r?.items) ? r.items : []))
    )
  );
  return {
    scans: mergeUniqueById([firstScans, ...restPages]),
    pagination: {
      total: Number(first?.pagination?.total ?? firstScans.length),
      totalPages: rawTotalPages,
    },
    truncated: rawTotalPages > MAX_REPORT_PAGES,
  };
}

export const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const isTabVisible = usePageVisible();
  const isAdmin = user?.role === 'admin';
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const [refreshToast, setRefreshToast] = useState<string | null>(null);
  const [manualUpdatedAt, setManualUpdatedAt] = useState<number>(0);
  const [rangeRefreshTick, setRangeRefreshTick] = useState<number>(0);
  const [isRangeTransitioning, setIsRangeTransitioning] = useState(false);
  const refreshToastTimerRef = useRef<number | null>(null);
  const rangeTransitionTimerRef = useRef<number | null>(null);

  // On page load Client is always "All clients" and Branch is always "All branches"; remember only timeRange.
  const [filters, setFilters] = useState<DashboardFilters>(() => ({
    clientId: '',
    branchId: '',
    timeRange: readStoredTimeRange(),
  }));
  const [highlightedBranchId, setHighlightedBranchId] = useState<string | null>(null);
  const [locateRequest, setLocateRequest] = useState<GlobeLocateRequest | null>(null);

  useEffect(() => {
    return () => {
      if (refreshToastTimerRef.current !== null) {
        window.clearTimeout(refreshToastTimerRef.current);
      }
      if (rangeTransitionTimerRef.current !== null) {
        window.clearTimeout(rangeTransitionTimerRef.current);
      }
    };
  }, []);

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
    () => getGreetingFirstName(user?.name),
    [user?.name]
  );

  const handleNavigate = useCallback(
    (path: string) => {
      navigate(path);
    },
    [navigate]
  );

  const handleChangeFilters = useCallback((patch: Partial<DashboardFilters>) => {
    if (patch.timeRange) {
      writeStoredTimeRange(patch.timeRange);
      setIsRangeTransitioning(true);
      if (rangeTransitionTimerRef.current !== null) {
        window.clearTimeout(rangeTransitionTimerRef.current);
      }
      rangeTransitionTimerRef.current = window.setTimeout(() => {
        setIsRangeTransitioning(false);
        rangeTransitionTimerRef.current = null;
      }, 220);
    }
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleClearSiteFilters = useCallback(() => {
    setHighlightedBranchId(null);
    setFilters((prev) => ({ ...prev, clientId: '', branchId: '' }));
  }, []);

  // ── 1. Clients & Branches (all pages, 60s polling) ───────────────────────
  const clientsQuery = useQuery({
    queryKey: ['dashboardClients'],
    queryFn: fetchAllClients,
    refetchInterval: isTabVisible ? 60_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  const branchesQuery = useQuery({
    queryKey: ['dashboardBranchesAll'],
    queryFn: fetchAllBranches,
    refetchInterval: isTabVisible ? 60_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  const allClients: DashboardClientOption[] = useMemo(
    () => clientsQuery.data?.items ?? [],
    [clientsQuery.data]
  );

  const clientById = useMemo(() => {
    const map = new Map<string, DashboardClientOption>();
    for (const c of allClients) {
      map.set(c.id, c);
    }
    return map;
  }, [allClients]);

  const activeClients: DashboardClientOption[] = useMemo(
    () => allClients.filter((c) => !c.status || c.status === 'active'),
    [allClients]
  );

  const allBranches: DashboardBranchOption[] = useMemo(() => {
    const raw = branchesQuery.data?.items ?? [];
    return raw.map((b) => {
      const cId = b.client_id ?? b.client?.id ?? null;
      const matchedClient = cId ? clientById.get(cId) : undefined;
      if (!matchedClient) return b;
      return {
        ...b,
        client_id: cId,
        client: {
          id: matchedClient.id,
          name: b.client?.name || matchedClient.name,
          code: b.client?.code ?? matchedClient.code ?? null,
          status: matchedClient.status,
        },
      };
    });
  }, [branchesQuery.data, clientById]);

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
    if (allClients.length === 0) return allBranches;
    const activeClientIds = new Set(activeClients.map((c) => c.id));
    return allBranches.filter((b) => {
      const cId = b.client_id ?? b.client?.id ?? null;
      if (cId && clientById.has(cId) && !activeClientIds.has(cId)) {
        return false;
      }
      return true;
    });
  }, [allBranches, allClients.length, activeClients, clientById]);

  const firstBranchForWeather = useMemo(() => {
    return (
      activeClientBranches.find((b) => parseBranchCoordinates(b).valid) ??
      activeClientBranches[0] ??
      null
    );
  }, [activeClientBranches]);

  // ── 2. Today Stats Query (30s polling) ───────────────────────────────────
  const statsQuery = useQuery({
    queryKey: ['dashboardStats'],
    queryFn: () => api.getDashboardStats(),
    refetchInterval: isTabVisible ? 30_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });

  // ── 3. On-Duty Roster Query (30s polling, API branch_id when selected) ───
  const rosterQuery = useQuery({
    queryKey: ['dashboardActiveRoster', filters.branchId || 'all'],
    queryFn: () => api.getActiveAttendance(filters.branchId || undefined),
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

  const branchOpenAlertsQuery = useQuery({
    queryKey: ['dashboardOpenAlertsBranch', filters.branchId],
    queryFn: () => api.getAlerts({ status: 'open', branch_id: filters.branchId }),
    enabled: Boolean(filters.branchId),
    refetchInterval: isTabVisible && Boolean(filters.branchId) ? 10_000 : false,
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

  // All alerts (open + acknowledged + resolved) for history missed-patrol counts & comparisons
  const allAlertsHistoryQuery = useQuery({
    queryKey: ['dashboardAlertsHistory', filters.branchId || 'all'],
    queryFn: () => api.getAlerts({ branch_id: filters.branchId || undefined }),
    refetchInterval: isTabVisible ? 60_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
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

  // ── 5. Time Range Bounds & Attendance History Query (60s polling) ────────
  const rangeBounds = useMemo(
    () => getTimeRangeBounds(filters.timeRange, new Date()),
    // rangeRefreshTick refreshes `end = now` when manual Refresh is clicked
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filters.timeRange, rangeRefreshTick]
  );

  const todayStr = rangeBounds.endYmd;
  const rangeLabel = rangeBounds.label;

  const attendanceRangeQuery = useQuery({
    queryKey: [
      'dashboardAttendanceRange',
      filters.timeRange,
      rangeBounds.prevApiStartYmd,
      rangeBounds.apiEndYmd,
      filters.branchId || 'all',
    ],
    queryFn: async () => {
      const [currentRes, prevRes] = await Promise.all([
        fetchAllAttendance({
          start_date: rangeBounds.apiStartYmd,
          end_date: rangeBounds.apiEndYmd,
          branch_id: filters.branchId || undefined,
        }),
        fetchAllAttendance({
          start_date: rangeBounds.prevApiStartYmd,
          end_date: rangeBounds.prevApiEndYmd,
          branch_id: filters.branchId || undefined,
        }),
      ]);
      return {
        currentItems: currentRes.items,
        prevItems: prevRes.items,
        truncated: currentRes.truncated || prevRes.truncated,
      };
    },
    refetchInterval: isTabVisible ? 60_000 : false,
    refetchIntervalInBackground: false,
    staleTime: 30_000,
  });

  // ── 6. Patrol Logs Query (60s polling, lazy when bottom row enters view) ─
  const patrolQuery = useQuery({
    queryKey: [
      'dashboardPatrolLogs',
      filters.timeRange,
      rangeBounds.apiStartYmd,
      rangeBounds.apiEndYmd,
      filters.branchId || 'all',
    ],
    queryFn: () =>
      fetchAllPatrolLogs({
        start_date: rangeBounds.apiStartYmd,
        end_date: rangeBounds.apiEndYmd,
        branch_id: filters.branchId || undefined,
      }),
    enabled: bottomRowInView,
    refetchInterval: isTabVisible && bottomRowInView ? 60_000 : false,
    refetchIntervalInBackground: false,
    staleTime: 30_000,
  });

  // ── 7. Welfare Checks Query (45s polling, only when welfare-check plugin on)
  const welfareQuery = useQuery({
    queryKey: ['dashboardWelfareToday', todayStr, filters.branchId || 'all'],
    queryFn: () => {
      const q = new URLSearchParams({ start_date: todayStr, limit: '100' });
      if (filters.branchId) q.set('branch_id', filters.branchId);
      return apiFetch<{ items?: any[] }>(`/welfare-check/records?${q.toString()}`);
    },
    enabled: isWelfarePluginOn,
    refetchInterval: isTabVisible && isWelfarePluginOn ? 45_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 25_000,
    retry: false,
  });

  // ── 8. Client Requests Query (60s polling, lazy when bottom row enters view)
  const effectiveClientIdForRequests = useMemo(() => {
    if (filters.clientId) return filters.clientId;
    if (filters.branchId) {
      const br = branchById.get(filters.branchId);
      return br?.client_id ?? br?.client?.id ?? '';
    }
    return '';
  }, [filters.clientId, filters.branchId, branchById]);

  const targetClientsForRequests = useMemo(() => {
    if (effectiveClientIdForRequests) {
      return activeClients.filter((c) => c.id === effectiveClientIdForRequests);
    }
    return activeClients.slice(0, 25);
  }, [activeClients, effectiveClientIdForRequests]);

  const clientRequestsQuery = useQuery({
    queryKey: [
      'dashboardClientRequests',
      effectiveClientIdForRequests || 'all',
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
        matchesSiteFilter(
          row.shift?.branch?.id ?? row.shift?.branch_id ?? row.branch_id ?? null
        )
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

  const openAlerts: DashboardAlertItem[] = useMemo(() => {
    if (filters.branchId && Array.isArray(branchOpenAlertsQuery.data)) {
      const sosMapByAlertId = new Map<string, any>();
      const sosList = sosActiveQuery.data?.activeAlerts ?? [];
      for (const s of sosList) {
        if (s.alert_id) sosMapByAlertId.set(s.alert_id, s);
      }
      return branchOpenAlertsQuery.data.map((a: any): DashboardAlertItem => {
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
    }
    return allOpenAlertsUnfiltered.filter((a) =>
      matchesSiteFilter(a.branch_id ?? a.branch?.id ?? null)
    );
  }, [
    filters.branchId,
    branchOpenAlertsQuery.data,
    sosActiveQuery.data?.activeAlerts,
    branchById,
    branchClientMap,
    allOpenAlertsUnfiltered,
    matchesSiteFilter,
  ]);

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

  // Attendance Chart (hourly for Today, daily for 7d/30d) + Period Stats & vs-previous-period deltas
  const attendanceMetrics = useMemo(() => {
    const rawCurrent: any[] = attendanceRangeQuery.data?.currentItems ?? [];
    const rawPrev: any[] = attendanceRangeQuery.data?.prevItems ?? [];

    const filteredCurrent = rawCurrent.filter((rec) => {
      const ts = rec.check_in_at || rec.created_at;
      return (
        matchesSiteFilter(rec.shift?.branch?.id ?? rec.shift?.branch_id ?? null) &&
        isWithinBounds(ts, rangeBounds.startMs, rangeBounds.endMs)
      );
    });

    const filteredPrev = rawPrev.filter((rec) => {
      const ts = rec.check_in_at || rec.created_at;
      return (
        matchesSiteFilter(rec.shift?.branch?.id ?? rec.shift?.branch_id ?? null) &&
        isWithinBounds(ts, rangeBounds.prevStartMs, rangeBounds.prevEndMs)
      );
    });

    let chartDays: AttendanceWeekDay[] = [];

    if (filters.timeRange === 'today') {
      const currentHour = new Date().getHours();
      const hourlyBuckets: AttendanceWeekDay[] = Array.from({ length: 24 }, (_, h) => {
        const hh = String(h).padStart(2, '0');
        return {
          key: `${todayStr}-h${hh}`,
          label: `${hh}:00`,
          axisLabel: h % 3 === 0 ? hh : '',
          dateStr: todayStr,
          tooltipTitle: `${hh}:00–${hh}:59 (${todayStr})`,
          onTimeCount: 0,
          lateCount: 0,
          absentCount: 0,
          total: 0,
          isToday: h === currentHour,
        };
      });

      for (const rec of filteredCurrent) {
        const ts = rec.check_in_at || rec.created_at;
        if (!ts) continue;
        const dt = new Date(ts);
        if (Number.isNaN(dt.getTime())) continue;
        const bucket = hourlyBuckets[dt.getHours()];
        if (!bucket) continue;
        const st = String(rec.status || '').toLowerCase();
        bucket.total += 1;
        if (st === 'late') bucket.lateCount += 1;
        else if (st === 'absent') bucket.absentCount += 1;
        else bucket.onTimeCount += 1;
      }

      chartDays = hourlyBuckets;
    } else {
      const is30d = filters.timeRange === '30d';
      const dayBuckets = new Map<string, AttendanceWeekDay>();

      rangeBounds.localDates.forEach((ds, idx) => {
        const [y, m, d] = ds.split('-').map(Number);
        const localDateObj = new Date(y, m - 1, d);
        const weekdayShort = localDateObj.toLocaleDateString('en-GB', { weekday: 'short' });
        const dayMonthShort = localDateObj.toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
        });
        const isLast = idx === rangeBounds.localDates.length - 1;
        dayBuckets.set(ds, {
          key: ds,
          label: is30d ? dayMonthShort : weekdayShort,
          axisLabel: is30d ? (idx % 5 === 0 || isLast ? dayMonthShort : '') : weekdayShort,
          dateStr: ds,
          tooltipTitle: `${weekdayShort} ${dayMonthShort}`,
          onTimeCount: 0,
          lateCount: 0,
          absentCount: 0,
          total: 0,
          isToday: ds === todayStr,
        });
      });

      for (const rec of filteredCurrent) {
        const ts = rec.check_in_at || rec.created_at;
        if (!ts) continue;
        const dt = new Date(ts);
        if (Number.isNaN(dt.getTime())) continue;
        const localDs = formatLocalYmd(dt);
        const bucket = dayBuckets.get(localDs);
        if (!bucket) continue;
        const st = String(rec.status || '').toLowerCase();
        bucket.total += 1;
        if (st === 'late') bucket.lateCount += 1;
        else if (st === 'absent') bucket.absentCount += 1;
        else bucket.onTimeCount += 1;
      }

      chartDays = rangeBounds.localDates.map((ds) => dayBuckets.get(ds)!);
    }

    const maxCount = Math.max(...chartDays.map((d) => d.total), 1);
    const totalCount = chartDays.reduce((sum, d) => sum + d.total, 0);

    let periodLate = 0;
    let periodAbsent = 0;
    for (const rec of filteredCurrent) {
      const st = String(rec.status || '').toLowerCase();
      if (st === 'late') periodLate += 1;
      else if (st === 'absent') periodAbsent += 1;
    }

    let prevLate = 0;
    let prevAbsent = 0;
    for (const rec of filteredPrev) {
      const st = String(rec.status || '').toLowerCase();
      if (st === 'late') prevLate += 1;
      else if (st === 'absent') prevAbsent += 1;
    }

    const hasAttendanceData = Boolean(attendanceRangeQuery.data);

    return {
      chartDays,
      maxCount,
      totalCount,
      attendanceSeries: chartDays.map((d) => d.total),
      lateSeries: chartDays.map((d) => d.lateCount),
      absentSeries: chartDays.map((d) => d.absentCount),
      periodLate,
      periodAbsent,
      lateDeltaText: hasAttendanceData
        ? formatVsPreviousPeriod(periodLate, prevLate)
        : undefined,
      absentDeltaText: hasAttendanceData
        ? formatVsPreviousPeriod(periodAbsent, prevAbsent)
        : undefined,
    };
  }, [attendanceRangeQuery.data, filters.timeRange, rangeBounds, todayStr, matchesSiteFilter]);

  // Missed patrol alerts across the selected period & previous period (all statuses)
  const missedPatrolMetrics = useMemo(() => {
    const rawHistory: any[] = Array.isArray(allAlertsHistoryQuery.data)
      ? allAlertsHistoryQuery.data
      : allOpenAlertsUnfiltered;

    const matchingMissed = rawHistory.filter(
      (a: any) =>
        String(a.type || '').toLowerCase() === 'missed_patrol' &&
        matchesSiteFilter(a.branch_id ?? a.branch?.id ?? null)
    );

    const currentAlerts = matchingMissed.filter((a: any) =>
      isWithinBounds(a.created_at, rangeBounds.startMs, rangeBounds.endMs)
    );
    const prevAlerts = matchingMissed.filter((a: any) =>
      isWithinBounds(a.created_at, rangeBounds.prevStartMs, rangeBounds.prevEndMs)
    );

    const hasHistory =
      Array.isArray(allAlertsHistoryQuery.data) || Array.isArray(alertsQuery.data);

    return {
      currentAlerts,
      currentCount: currentAlerts.length,
      deltaText: hasHistory
        ? formatVsPreviousPeriod(currentAlerts.length, prevAlerts.length)
        : undefined,
    };
  }, [
    allAlertsHistoryQuery.data,
    allOpenAlertsUnfiltered,
    alertsQuery.data,
    matchesSiteFilter,
    rangeBounds,
  ]);

  const isFilteredBySite = Boolean(filters.clientId || filters.branchId);

  const todayStatsValues = useMemo(() => {
    // Live metrics (ignore time range): On duty now + Open alerts
    const unifiedOnDutyCount =
      Array.isArray(rosterQuery.data)
        ? activeEmployees.length
        : statsQuery.data?.onDutyCount ?? activeEmployees.length;

    const liveOpenAlertsCount = isFilteredBySite
      ? openAlerts.length
      : Array.isArray(alertsQuery.data)
      ? openAlerts.length
      : statsQuery.data?.openAlertsCount ?? openAlerts.length;

    // History metrics (follow selected time range): Late, Absent, Missed patrols
    const isAttendanceTruncated = Boolean(attendanceRangeQuery.data?.truncated);

    return {
      onDutyCount: unifiedOnDutyCount,
      lateCount: isAttendanceTruncated
        ? statsQuery.data?.lateCount ?? 0
        : attendanceMetrics.periodLate,
      absentCount: isAttendanceTruncated
        ? statsQuery.data?.absentCount ?? 0
        : attendanceMetrics.periodAbsent,
      missedPatrolsCount: missedPatrolMetrics.currentCount,
      openAlertsCount: liveOpenAlertsCount,
      isFallback: isAttendanceTruncated,
    };
  }, [
    isFilteredBySite,
    rosterQuery.data,
    alertsQuery.data,
    statsQuery.data,
    activeEmployees.length,
    openAlerts.length,
    attendanceRangeQuery.data?.truncated,
    attendanceMetrics.periodLate,
    attendanceMetrics.periodAbsent,
    missedPatrolMetrics.currentCount,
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

  // Patrol Completion Stats (filtered by site & exact local timeRange)
  const patrolStats: PatrolCompletionStats = useMemo(() => {
    const rawScans: any[] = patrolQuery.data?.scans ?? [];
    const filteredScans = rawScans.filter(
      (s) =>
        matchesSiteFilter(s.qr?.branch?.id ?? s.qr?.branch_id ?? null) &&
        isWithinBounds(s.server_time || s.device_time, rangeBounds.startMs, rangeBounds.endMs)
    );

    const missedAlerts = missedPatrolMetrics.currentAlerts;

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
  }, [patrolQuery.data, missedPatrolMetrics.currentAlerts, matchesSiteFilter, rangeBounds, branchById]);

  // Client Requests (filtered by site & exact local timeRange)
  const filteredClientRequests = useMemo(() => {
    const list = clientRequestsQuery.data ?? [];
    return list.filter((req) => {
      if (effectiveClientIdForRequests && req.client_id !== effectiveClientIdForRequests) {
        return false;
      }
      if (filters.branchId && req.branch_id !== filters.branchId) {
        return false;
      }
      return isWithinBounds(req.created_at, rangeBounds.startMs, rangeBounds.endMs);
    });
  }, [clientRequestsQuery.data, effectiveClientIdForRequests, filters.branchId, rangeBounds]);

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

  // Pay Queries Donut + Latest (filtered by selected time range) + Weeks to Approve (live only)
  const payQueriesSummary = useMemo(() => {
    const tickets: any[] = Array.isArray(payTicketsListQuery.data)
      ? payTicketsListQuery.data
      : [];

    const filteredTickets = tickets.filter((t) =>
      isWithinBounds(t.created_at, rangeBounds.startMs, rangeBounds.endMs)
    );

    const byStatus: PayQueriesStatusCounts = {
      OPEN: 0,
      IN_REVIEW: 0,
      ANSWERED: 0,
      REOPENED: 0,
      RESOLVED: 0,
    };

    for (const t of filteredTickets) {
      const st = String(t.status || '').toUpperCase();
      if (st === 'OPEN') byStatus.OPEN += 1;
      else if (st === 'IN_REVIEW') byStatus.IN_REVIEW += 1;
      else if (st === 'ANSWERED') byStatus.ANSWERED += 1;
      else if (st === 'REOPENED') byStatus.REOPENED += 1;
      else if (st === 'RESOLVED') byStatus.RESOLVED += 1;
    }

    const latestQueries: PayQuerySummaryItem[] = filteredTickets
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
  }, [payTicketsListQuery.data, payPeriodsQuery.data, rangeBounds]);

  // Last updated timestamp across queries that actually succeeded (never advances on failure)
  const lastUpdatedAt = Math.max(
    manualUpdatedAt,
    statsQuery.status === 'success' ? statsQuery.dataUpdatedAt : 0,
    rosterQuery.status === 'success' ? rosterQuery.dataUpdatedAt : 0,
    alertsQuery.status === 'success' ? alertsQuery.dataUpdatedAt : 0,
    attendanceRangeQuery.status === 'success' ? attendanceRangeQuery.dataUpdatedAt : 0,
    branchesQuery.status === 'success' ? branchesQuery.dataUpdatedAt : 0,
    livePayrollQuery.status === 'success' ? livePayrollQuery.dataUpdatedAt : 0
  );

  const isAnyFetching =
    isManualRefreshing ||
    statsQuery.isFetching ||
    rosterQuery.isFetching ||
    alertsQuery.isFetching ||
    attendanceRangeQuery.isFetching ||
    patrolQuery.isFetching ||
    livePayrollQuery.isFetching;

  // Refetches EVERY Dashboard widget, globe data, and weather at once without altering filters or globe camera
  const handleManualRefresh = useCallback(async () => {
    if (isManualRefreshing) return;
    setIsManualRefreshing(true);
    setRangeRefreshTick((t) => t + 1);
    window.dispatchEvent(new Event(DASHBOARD_REFRESH_EVENT));
    try {
      const tasks: Array<Promise<any>> = [
        statsQuery.refetch(),
        rosterQuery.refetch(),
        alertsQuery.refetch(),
        ackAlertsQuery.refetch(),
        allAlertsHistoryQuery.refetch(),
        attendanceRangeQuery.refetch(),
        branchesQuery.refetch(),
        clientsQuery.refetch(),
        queryClient.refetchQueries({ queryKey: ['dashboardWeather'], type: 'active' }),
        queryClient.refetchQueries({ queryKey: ['dashboardWeatherPlace'], type: 'active' }),
        queryClient.refetchQueries({ queryKey: ['dashboardWeatherApprox'], type: 'active' }),
      ];

      if (filters.branchId) tasks.push(branchOpenAlertsQuery.refetch());
      if (isSosPluginOn) tasks.push(sosActiveQuery.refetch());
      if (isWelfarePluginOn) tasks.push(welfareQuery.refetch());
      if (bottomRowInView) {
        tasks.push(patrolQuery.refetch());
        tasks.push(clientRequestsQuery.refetch());
      }
      if (showPayrollAdminSlots) {
        tasks.push(livePayrollQuery.refetch());
        if (bottomRowInView) {
          tasks.push(payTicketsSummaryQuery.refetch());
          tasks.push(payTicketsListQuery.refetch());
          tasks.push(payPeriodsQuery.refetch());
        }
      }

      const results = await Promise.allSettled(tasks);
      const anySucceeded = results.some((r) => {
        if (r.status !== 'fulfilled') return false;
        const val = r.value;
        if (val && typeof val === 'object' && 'status' in val) {
          return val.status === 'success';
        }
        return true;
      });

      if (anySucceeded) {
        const nowMs = Date.now();
        setManualUpdatedAt(nowMs);
        setRefreshToast(`Updated ${formatHmsTime(nowMs)}`);
        if (refreshToastTimerRef.current !== null) {
          window.clearTimeout(refreshToastTimerRef.current);
        }
        refreshToastTimerRef.current = window.setTimeout(() => {
          setRefreshToast(null);
          refreshToastTimerRef.current = null;
        }, 3500);
      }
    } finally {
      setIsManualRefreshing(false);
    }
  }, [
    isManualRefreshing,
    statsQuery,
    rosterQuery,
    alertsQuery,
    ackAlertsQuery,
    allAlertsHistoryQuery,
    attendanceRangeQuery,
    branchesQuery,
    clientsQuery,
    queryClient,
    filters.branchId,
    branchOpenAlertsQuery,
    isSosPluginOn,
    sosActiveQuery,
    isWelfarePluginOn,
    welfareQuery,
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
        queryClient.invalidateQueries({ queryKey: ['dashboardOpenAlertsBranch'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboardAcknowledgedAlerts'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboardAlertsHistory'] }),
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
            firstBranch={firstBranchForWeather}
            clients={activeClients}
            branches={activeClientBranches}
            filters={filters}
            onChangeFilters={handleChangeFilters}
            lastUpdatedAt={lastUpdatedAt}
            isRefreshing={isAnyFetching}
            isManualRefreshing={isManualRefreshing}
            refreshToast={refreshToast}
            onRefresh={handleManualRefresh}
            onNavigate={handleNavigate}
          />
        </WidgetErrorBoundary>

        {/* Row 2 Left: Today Stats Card */}
        <WidgetErrorBoundary>
          <TodayStatsCard
            isLoading={statsQuery.isLoading && !statsQuery.data}
            isHistoryLoading={
              isRangeTransitioning ||
              attendanceRangeQuery.isLoading ||
              (attendanceRangeQuery.isFetching && !attendanceRangeQuery.data)
            }
            error={statsQuery.isError ? getErrMessage(statsQuery.error) : null}
            onRetry={() => {
              statsQuery.refetch();
              attendanceRangeQuery.refetch();
              allAlertsHistoryQuery.refetch();
            }}
            filters={filters}
            rangeLabel={rangeLabel}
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
            onDutyDeltaText="Active right now"
            lateDeltaText={attendanceMetrics.lateDeltaText}
            absentDeltaText={attendanceMetrics.absentDeltaText}
            missedPatrolsDeltaText={missedPatrolMetrics.deltaText}
            onNavigate={handleNavigate}
          />
        </WidgetErrorBoundary>

        {/* Row 2 Center: Live Sites GlobeStage */}
        <WidgetErrorBoundary>
          <GlobeStage
            branches={activeClientBranches}
            allLoadedBranches={allBranches}
            alerts={allOpenAlertsUnfiltered}
            acknowledgedAlerts={allAckAlertsUnfiltered}
            activeEmployees={allActiveEmployeesRaw}
            filteredActiveEmployees={activeEmployees}
            onDutyTotalCount={todayStatsValues.onDutyCount}
            selectedClientName={
              filters.clientId ? clientById.get(filters.clientId)?.name ?? null : null
            }
            filters={filters}
            highlightedBranchId={highlightedBranchId}
            locateRequest={locateRequest}
            onClearHighlight={() => setHighlightedBranchId(null)}
            onClearFilters={handleClearSiteFilters}
            onSelectBranch={handleSelectBranchFromGlobe}
            onAcknowledgeAlert={handleAcknowledgeAlert}
            onNavigate={handleNavigate}
            isLoading={branchesQuery.isLoading && allBranches.length === 0}
            error={branchesQuery.isError ? getErrMessage(branchesQuery.error) : null}
            onRetry={() => branchesQuery.refetch()}
          />
        </WidgetErrorBoundary>

        {/* Row 2 Right: Urgent Alerts + Live Pay Today (Payroll plugin slot) */}
        <div className="dash-right-col">
          <WidgetErrorBoundary>
            <UrgentAlertsCard
              isLoading={alertsQuery.isLoading && !alertsQuery.data && !statsQuery.data}
              error={alertsQuery.isError ? getErrMessage(alertsQuery.error) : null}
              onRetry={() => {
                alertsQuery.refetch();
                if (filters.branchId) branchOpenAlertsQuery.refetch();
              }}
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
                error={livePayrollQuery.isError ? getErrMessage(livePayrollQuery.error) : null}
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
            error={rosterQuery.isError ? getErrMessage(rosterQuery.error) : null}
            onRetry={() => rosterQuery.refetch()}
            employees={activeEmployees}
            branchClientMap={branchClientMap}
            showWelfareDot={isWelfarePluginOn}
            welfareStatusByAttendance={welfareStatusByAttendance}
            onNavigate={handleNavigate}
          />
        </WidgetErrorBoundary>

        {/* Row 3 Column 3: Attendance Chart (Hourly for Today, Daily for 7d/30d) */}
        <div ref={weekChartRef} className="dash-week-wrap">
          {weekChartInView ? (
            <WidgetErrorBoundary fallback={<AttendanceWeekSkeleton />}>
              <Suspense fallback={<AttendanceWeekSkeleton />}>
                <LazyAttendanceWeekCard
                  isLoading={
                    isRangeTransitioning ||
                    attendanceRangeQuery.isLoading ||
                    (attendanceRangeQuery.isFetching && !attendanceRangeQuery.data)
                  }
                  error={
                    attendanceRangeQuery.isError
                      ? getErrMessage(attendanceRangeQuery.error)
                      : null
                  }
                  onRetry={() => attendanceRangeQuery.refetch()}
                  days={attendanceMetrics.chartDays}
                  maxCount={attendanceMetrics.maxCount}
                  totalCount={attendanceMetrics.totalCount}
                  timeRange={filters.timeRange}
                  rangeLabel={rangeLabel}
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
                    isLoading={
                      isRangeTransitioning ||
                      patrolQuery.isLoading ||
                      (patrolQuery.isFetching && !patrolQuery.data)
                    }
                    error={patrolQuery.isError ? getErrMessage(patrolQuery.error) : null}
                    onRetry={() => patrolQuery.refetch()}
                    stats={patrolStats}
                    rangeLabel={rangeLabel}
                    onNavigate={handleNavigate}
                  />
                </Suspense>
              </WidgetErrorBoundary>

              <WidgetErrorBoundary>
                <ClientRequestsCard
                  isLoading={
                    isRangeTransitioning ||
                    (clientsQuery.isLoading && allClients.length === 0) ||
                    (clientRequestsQuery.isLoading && !clientRequestsQuery.data)
                  }
                  error={
                    clientRequestsQuery.isError
                      ? getErrMessage(clientRequestsQuery.error)
                      : null
                  }
                  onRetry={() => clientRequestsQuery.refetch()}
                  requests={filteredClientRequests}
                  rangeLabel={rangeLabel}
                  onNavigate={handleNavigate}
                />
              </WidgetErrorBoundary>

              {showPayrollAdminSlots && (
                <WidgetErrorBoundary fallback={<BottomRingSkeleton />}>
                  <Suspense fallback={<BottomRingSkeleton />}>
                    <LazyPayQueriesCard
                      isLoading={
                        isRangeTransitioning ||
                        (payTicketsListQuery.isLoading && !payTicketsListQuery.data)
                      }
                      error={
                        payTicketsListQuery.isError
                          ? getErrMessage(payTicketsListQuery.error)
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
                      rangeLabel={rangeLabel}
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
