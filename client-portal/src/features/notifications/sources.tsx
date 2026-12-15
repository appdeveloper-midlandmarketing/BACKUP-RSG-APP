import React, { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { MessageSquareText, ShieldAlert } from 'lucide-react';
import { clientApi } from '../../api/client';
import { isApprovedClientIncident } from '../../pages/dashboard/dashboardTypes';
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
        .filter((r) => Boolean(r.reply) || r.status === 'in_progress' || r.status === 'done')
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
            severity: r.status === 'done' ? 'low' : 'info',
            statusBadge: statusLabel,
            icon: <MessageSquareText size={15} />,
            navigateTo: '/requests',
          };
        });
    }, [query.data]);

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
      return list.filter(isApprovedClientIncident).map((inc): NotificationItem => {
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
          severity: mappedSev,
          isCritical: mappedSev === 'critical' || mappedSev === 'high',
          statusBadge: inc.severity ? inc.severity.toUpperCase() : 'APPROVED',
          icon: <ShieldAlert size={15} />,
          navigateTo: '/incidents',
        };
      });
    }, [query.data]);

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
 * The existing /client/... Swagger API only provides /client/reports/monthly for
 * generating a PDF/Excel download for a chosen month — there is no list endpoint for
 * newly published monthly reports, so this source cleanly displays "Not available yet".
 */
const reportsSource: NotificationSourceDefinition = {
  id: 'reports',
  tabLabel: 'Reports',
  order: 3,
  emptyTitle: 'Not available yet',
  emptyDescription: 'A feed of newly published monthly reports is not available in the client API yet.',
  useSourceData: () => ({
    items: [],
    totalCount: 0,
    isLoading: false,
    isFetching: false,
    error: null,
    isUnavailable: true,
    retry: () => {},
    footerLink: { label: 'Generate Monthly Report', to: '/reports' },
  }),
};

let initialized = false;
export function ensureClientNotificationSources(): void {
  if (initialized) return;
  initialized = true;
  registerNotificationSource(requestsSource);
  registerNotificationSource(incidentsSource);
  registerNotificationSource(reportsSource);
}
