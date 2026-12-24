import React, { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { FileText, MessageSquareText, ShieldAlert } from 'lucide-react';
import { clientApi } from '../../api/client';
import { isApprovedClientIncident } from '../../pages/dashboard/dashboardTypes';
import {
  buildBranchTimeZoneMap,
  resolveRecordTimeZone,
} from '../../utils/timezone';
import { registerNotificationSource } from './registry';
import type { NotificationItem, NotificationSourceDefinition } from './types';

const POLL_MS = 15_000;

function getErrorMsg(err: unknown, fallback: string): string | null {
  if (!err) return null;
  if (typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return (err as { message: string }).message;
  }
  return fallback;
}

/**
 * (a) Replies and status changes on client requests.
 * Shares query key ['clientDashboardRequests'] with the My requests widget.
 */
const requestsSource: NotificationSourceDefinition = {
  id: 'requests',
  tabLabel: 'Requests',
  order: 1,
  emptyTitle: 'No request updates',
  emptyDescription: 'Replies and status changes on your requests will appear here.',
  useSourceData: (ctx) => {
    const branchesQuery = useQuery({
      queryKey: ['clientDashboardBranches'],
      queryFn: () => clientApi.getBranches(),
      staleTime: 60_000,
    });
    const branchTzMap = useMemo(
      () => buildBranchTimeZoneMap(Array.isArray(branchesQuery.data) ? branchesQuery.data : []),
      [branchesQuery.data]
    );

    const query = useQuery({
      queryKey: ['clientDashboardRequests'],
      queryFn: () => clientApi.getRequests(),
      refetchInterval: ctx.isTabVisible ? POLL_MS : false,
      refetchIntervalInBackground: false,
      placeholderData: keepPreviousData,
      staleTime: 10_000,
    });

    const items = useMemo<NotificationItem[]>(() => {
      const list = Array.isArray(query.data) ? query.data : [];
      return list
        .filter((r) => Boolean(r && typeof r === 'object') && (Boolean(r.reply) || r.status === 'in_progress' || r.status === 'done'))
        .map((r): NotificationItem => {
          const statusLabel =
            r.status === 'done'
              ? 'Done'
              : r.status === 'in_progress' || r.reply
              ? 'Replied'
              : 'New';
          const ts = r.replied_at || r.updated_at || r.created_at;
          return {
            id: `req:${r.id}:${r.status}:${r.replied_at || ''}`,
            rawId: r.id,
            sourceId: 'requests',
            title: r.title || 'Request update',
            subtitle: r.branch_name || 'All Branches / General',
            preview: r.reply ? `Reply: ${r.reply}` : r.message,
            timestamp: ts,
            branchId: r.branch_id,
            branchTimeZone: r.branch_id ? resolveRecordTimeZone(r, branchTzMap) : null,
            severity: r.status === 'done' ? 'low' : 'info',
            statusBadge: statusLabel,
            icon: <MessageSquareText size={15} />,
            navigateTo: '/requests',
          };
        });
    }, [query.data, branchTzMap]);

    return {
      items,
      totalCount: items.length,
      isLoading: query.isLoading && !query.data,
      isFetching: query.isFetching,
      error: query.isError ? getErrorMsg(query.error, 'Could not load request updates.') : null,
      retry: () => {
        if (!query.isFetching) query.refetch();
      },
      footerLink: { label: 'Open Requests & Support', to: '/requests' },
    };
  },
};

/**
 * (b) Newly approved incidents for this client's branches.
 */
const incidentsSource: NotificationSourceDefinition = {
  id: 'incidents',
  tabLabel: 'Incidents',
  order: 2,
  emptyTitle: 'No approved incidents',
  emptyDescription: 'Newly approved security incident reports for your sites appear here.',
  useSourceData: (ctx) => {
    const branchesQuery = useQuery({
      queryKey: ['clientDashboardBranches'],
      queryFn: () => clientApi.getBranches(),
      staleTime: 60_000,
    });
    const branchTzMap = useMemo(
      () => buildBranchTimeZoneMap(Array.isArray(branchesQuery.data) ? branchesQuery.data : []),
      [branchesQuery.data]
    );

    const query = useQuery({
      queryKey: ['clientNotificationsIncidents'],
      queryFn: () => clientApi.getIncidents(),
      refetchInterval: ctx.isTabVisible ? POLL_MS : false,
      refetchIntervalInBackground: false,
      placeholderData: keepPreviousData,
      staleTime: 10_000,
    });

    const items = useMemo<NotificationItem[]>(() => {
      const list = Array.isArray(query.data) ? query.data : [];
      return list
        .filter((inc) => Boolean(inc && typeof inc === 'object') && isApprovedClientIncident(inc))
        .map((inc): NotificationItem => {
        const sev = (inc.severity || 'medium').toLowerCase();
        const mappedSev =
          sev === 'critical'
            ? 'critical'
            : sev === 'high'
            ? 'high'
            : sev === 'low'
            ? 'low'
            : 'medium';
        return {
          id: `inc:${inc.id}:${inc.approved_at || inc.time_of_event}`,
          rawId: inc.id,
          sourceId: 'incidents',
          title: inc.title || `Incident #${inc.incident_number}`,
          subtitle: `${inc.branch_name} • #${inc.incident_number}`,
          preview: inc.category_name,
          timestamp: inc.approved_at || inc.time_of_event,
          branchId: inc.branch_id,
          branchTimeZone: resolveRecordTimeZone(inc, branchTzMap),
          severity: mappedSev,
          isCritical: mappedSev === 'critical' || mappedSev === 'high',
          statusBadge: inc.severity ? inc.severity.toUpperCase() : 'APPROVED',
          icon: <ShieldAlert size={15} />,
          navigateTo: '/incidents',
        };
      });
    }, [query.data, branchTzMap]);

    return {
      items,
      totalCount: items.length,
      isLoading: query.isLoading && !query.data,
      isFetching: query.isFetching,
      error: query.isError ? getErrorMsg(query.error, 'Could not load approved incidents.') : null,
      retry: () => {
        if (!query.isFetching) query.refetch();
      },
      footerLink: { label: 'Open Incidents', to: '/incidents' },
    };
  },
};

/**
 * (c) Newly available monthly reports.
 * Uses GET /client/reports/monthly?month=YYYY-MM for the latest completed month
 * and opens the Reports page directly on that month (Monthly view).
 */
const reportsSource: NotificationSourceDefinition = {
  id: 'reports',
  tabLabel: 'Reports',
  order: 3,
  emptyTitle: 'No monthly report ready',
  emptyDescription: 'Completed monthly operational reports will appear here once a month closes.',
  useSourceData: (ctx) => {
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevMonth = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
    const prevMonthLabel = prevDate.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

    const query = useQuery({
      queryKey: ['clientNotificationsMonthlyReport', prevMonth],
      queryFn: () => clientApi.getMonthlyReport({ month: prevMonth }),
      refetchInterval: ctx.isTabVisible ? 60_000 : false,
      refetchIntervalInBackground: false,
      placeholderData: keepPreviousData,
      staleTime: 60_000,
    });

    const items = useMemo<NotificationItem[]>(() => {
      const rep = query.data;
      if (!rep || typeof rep !== 'object' || rep instanceof Blob || rep.isPartial) {
        return [];
      }
      const summary = rep.summary;
      if (!summary || typeof summary !== 'object') {
        return [];
      }
      const shiftsPlanned = Number(summary.shifts_planned ?? 0) || 0;
      const shiftsDelivered = Number(summary.shifts_delivered ?? 0) || 0;
      const hoursOnSite = Number(summary.hours_on_site ?? 0) || 0;
      const logEntries = Number(summary.log_entries ?? 0) || 0;
      const incidentsCount = Number(summary.incidents ?? 0) || 0;
      const hasActivity =
        shiftsPlanned > 0 ||
        shiftsDelivered > 0 ||
        hoursOnSite > 0 ||
        logEntries > 0 ||
        incidentsCount > 0;
      if (!hasActivity || typeof rep.month !== 'string') return [];

      const endDate = typeof rep.end_date === 'string' && rep.end_date ? rep.end_date : `${rep.month}-28`;
      return [
        {
          id: `monthly-report:${rep.month}`,
          rawId: rep.month,
          sourceId: 'reports',
          title: `Monthly report ready — ${prevMonthLabel}`,
          subtitle: `${hoursOnSite.toFixed(1)}h delivered • ${shiftsDelivered}/${shiftsPlanned} shifts`,
          preview: `${logEntries} security logs • ${incidentsCount} incidents`,
          timestamp: rep.generatedAt || endDate,
          severity: 'info',
          statusBadge: 'READY',
          icon: <FileText size={15} />,
          navigateTo: `/reports#monthly=${rep.month}`,
        },
      ];
    }, [query.data, prevMonthLabel]);

    return {
      items,
      totalCount: items.length,
      isLoading: query.isLoading && !query.data,
      isFetching: query.isFetching,
      error: query.isError ? getErrorMsg(query.error, 'Could not check monthly report availability.') : null,
      retry: () => {
        if (!query.isFetching) query.refetch();
      },
      footerLink: { label: 'Open Monthly Report', to: `/reports#monthly=${currentMonth}` },
    };
  },
};

let initialized = false;
export function ensureClientNotificationSources(): void {
  if (initialized) return;
  initialized = true;
  registerNotificationSource(requestsSource);
  registerNotificationSource(incidentsSource);
  registerNotificationSource(reportsSource);
}
