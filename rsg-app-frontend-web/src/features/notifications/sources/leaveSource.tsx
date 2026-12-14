import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CalendarOff } from 'lucide-react';
import { apiFetch } from '../../../api/client';
import { hasManagerAccess } from './alertsSource';
import type {
  NotificationItem,
  NotificationSourceContext,
  NotificationSourceDefinition,
  NotificationSourceResult,
} from '../types';

const POLL_INTERVAL_MS = 15_000;

interface LeaveRequestSummary {
  id: string;
  start_date: string;
  end_date: string;
  is_half_day?: boolean;
  half_day_period?: 'morning' | 'afternoon' | null;
  days_count?: number;
  status?: string;
  created_at?: string;
  user_name?: string;
  branch_name?: string;
  leave_type_name?: string;
  leave_type_label?: string;
}

interface LeaveRequestsResponse {
  requests?: LeaveRequestSummary[];
  total?: number;
}

function formatShortDate(ymd?: string): string {
  if (!ymd) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  const dt = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date(ymd);
  if (Number.isNaN(dt.getTime())) return ymd;
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function formatLeaveDatesAndDays(req: LeaveRequestSummary): string {
  const start = formatShortDate(req.start_date);
  const end = formatShortDate(req.end_date);
  const dateRange = start && end && start !== end ? `${start} – ${end}` : start || end;

  let daysText = '';
  if (req.is_half_day) {
    const period = req.half_day_period ? ` (${req.half_day_period})` : '';
    daysText = `0.5 day${period}`;
  } else if (typeof req.days_count === 'number' && !Number.isNaN(req.days_count)) {
    const rounded = Number.isInteger(req.days_count)
      ? String(req.days_count)
      : req.days_count.toFixed(1);
    daysText = `${rounded} ${req.days_count === 1 ? 'day' : 'days'}`;
  }

  return [dateRange, daysText].filter(Boolean).join(' · ');
}

function getErrorMessage(err: unknown): string | null {
  if (!err) return null;
  if (typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return (err as { message: string }).message;
  }
  return 'Unable to load pending leave requests.';
}

function useLeaveNotificationSource(ctx: NotificationSourceContext): NotificationSourceResult {
  const canView = ctx.enabledPluginNames.has('leave') && hasManagerAccess(ctx.user);

  const leaveQuery = useQuery({
    queryKey: ['leaveRequests', 'pending'],
    queryFn: () =>
      apiFetch<LeaveRequestsResponse>('/leave/requests?status=pending&page=1&limit=50'),
    enabled: canView,
    refetchInterval: canView && ctx.isTabVisible ? POLL_INTERVAL_MS : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });

  const { items, totalCount } = useMemo(() => {
    const rawList = Array.isArray(leaveQuery.data?.requests) ? leaveQuery.data.requests : [];
    const pendingOnly = rawList.filter((r) => (r.status || 'pending').toLowerCase() === 'pending');

    const mapped: NotificationItem[] = pendingOnly.map((req) => {
      const employeeName = req.user_name?.trim() || 'Employee';
      const leaveType = req.leave_type_label || req.leave_type_name || 'Leave request';
      const dateSummary = formatLeaveDatesAndDays(req);
      const subtitleParts = [leaveType, req.branch_name].filter(Boolean);

      return {
        id: `leave:${req.id}`,
        rawId: String(req.id),
        sourceId: 'leave',
        title: employeeName,
        subtitle: subtitleParts.join(' · '),
        preview: dateSummary || null,
        timestamp: req.created_at || req.start_date || new Date().toISOString(),
        severity: 'medium',
        isCritical: false,
        statusBadge: 'Pending',
        icon: <CalendarOff size={15} />,
        navigateTo: `/leave?request=${encodeURIComponent(req.id)}`,
      };
    });

    mapped.sort((a, b) => (new Date(b.timestamp).getTime() || 0) - (new Date(a.timestamp).getTime() || 0));

    return {
      items: mapped,
      totalCount: typeof leaveQuery.data?.total === 'number' ? leaveQuery.data.total : mapped.length,
    };
  }, [leaveQuery.data]);

  return {
    items,
    totalCount,
    isLoading: leaveQuery.isLoading && !leaveQuery.data,
    isFetching: leaveQuery.isFetching,
    error: leaveQuery.error ? getErrorMessage(leaveQuery.error) : null,
    retry: () => {
      void leaveQuery.refetch();
    },
    footerLink: {
      label: 'Open leave requests',
      to: '/leave',
    },
  };
}

export const leaveNotificationSource: NotificationSourceDefinition = {
  id: 'leave',
  tabLabel: 'Leave',
  order: 20,
  pluginName: 'leave',
  isVisible: (ctx) => ctx.enabledPluginNames.has('leave') && hasManagerAccess(ctx.user),
  emptyTitle: 'No pending leave',
  emptyDescription: 'All employee leave requests have been reviewed.',
  useSourceData: useLeaveNotificationSource,
};
