import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { MessageSquare } from 'lucide-react';
import { api, apiFetch } from '../../../api/client';
import type { DashboardClientOption } from '../../../pages/dashboard/dashboardTypes';
import type { DashboardClientRequestItem } from '../../../pages/dashboard/ClientRequestsCard';
import { hasManagerAccess } from './alertsSource';
import type {
  NotificationItem,
  NotificationSourceContext,
  NotificationSourceDefinition,
  NotificationSourceResult,
} from '../types';

const POLL_INTERVAL_MS = 15_000;
const MAX_ENTITY_PAGES = 50;

function isClientPortalEnabledInRegistry(ctx: NotificationSourceContext): boolean {
  // If a `client-portal` entry is registered in plugin.list.ts, respect its enabled toggle.
  if (ctx.allPluginNames.has('client-portal')) {
    return ctx.enabledPluginNames.has('client-portal');
  }
  return true;
}

async function fetchAllClientsShared(): Promise<{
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

  const seen = new Set<string>();
  const merged: DashboardClientOption[] = [];
  for (const pageItems of [firstItems, ...restPages]) {
    for (const item of pageItems) {
      if (!item?.id || seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
  }

  return {
    items: merged,
    pagination: {
      total: Number(first?.pagination?.total ?? merged.length),
      totalPages,
      pagesLoaded: totalPages,
    },
  };
}

function getErrorMessage(err: unknown): string | null {
  if (!err) return null;
  if (typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return (err as { message: string }).message;
  }
  return 'Unable to load client requests.';
}

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status = (err as { status?: number }).status;
  return status === 404;
}

function useClientRequestsNotificationSource(
  ctx: NotificationSourceContext
): NotificationSourceResult {
  const canView = isClientPortalEnabledInRegistry(ctx) && hasManagerAccess(ctx.user);

  // Reuses the exact ['dashboardClients'] cache key from Dashboard.tsx
  const clientsQuery = useQuery({
    queryKey: ['dashboardClients'],
    queryFn: fetchAllClientsShared,
    enabled: canView,
    refetchInterval: canView && ctx.isTabVisible ? 60_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  const activeClients = useMemo(() => {
    const all = clientsQuery.data?.items ?? [];
    return all.filter((c) => !c.status || c.status === 'active').slice(0, 25);
  }, [clientsQuery.data]);

  const clientIdsKey = useMemo(
    () => activeClients.map((c) => c.id).join(','),
    [activeClients]
  );

  // Reuses the exact ['dashboardClientRequests', 'all', clientIdsKey] cache key from Dashboard.tsx
  const requestsQuery = useQuery({
    queryKey: ['dashboardClientRequests', 'all', clientIdsKey],
    queryFn: async () => {
      if (activeClients.length === 0) return [];
      const settled = await Promise.allSettled(
        activeClients.map(async (client) => {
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

      const fulfilled: DashboardClientRequestItem[] = [];
      const errors: unknown[] = [];

      for (const res of settled) {
        if (res.status === 'fulfilled') {
          fulfilled.push(...res.value);
        } else {
          errors.push(res.reason);
        }
      }

      if (fulfilled.length === 0 && errors.length > 0 && errors.length === settled.length) {
        throw errors[0];
      }

      return fulfilled.sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    },
    enabled: canView && activeClients.length > 0,
    refetchInterval: canView && activeClients.length > 0 && ctx.isTabVisible ? POLL_INTERVAL_MS : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    retry: false,
  });

  const isBackendPluginDisabled = Boolean(
    requestsQuery.error && isNotFoundError(requestsQuery.error)
  );

  const items = useMemo(() => {
    const rawList = Array.isArray(requestsQuery.data) ? requestsQuery.data : [];
    const newOnly = rawList.filter((r) => (r.status || 'open').toLowerCase() === 'open');

    const mapped: NotificationItem[] = newOnly.map((req) => {
      const previewText = req.title
        ? req.message
          ? `${req.title}: ${req.message}`
          : req.title
        : req.message || 'New client message';

      return {
        id: `client-request:${req.id}`,
        rawId: String(req.id),
        sourceId: 'client-requests',
        title: req.client_name || 'Client',
        subtitle: req.branch_name || null,
        preview: previewText,
        timestamp: req.created_at || new Date().toISOString(),
        severity: 'info',
        isCritical: false,
        statusBadge: 'New',
        icon: <MessageSquare size={15} />,
        navigateTo: `/clients/${req.client_id}`,
      };
    });

    mapped.sort((a, b) => (new Date(b.timestamp).getTime() || 0) - (new Date(a.timestamp).getTime() || 0));
    return mapped;
  }, [requestsQuery.data]);

  const combinedError = isBackendPluginDisabled
    ? null
    : clientsQuery.error
      ? getErrorMessage(clientsQuery.error)
      : requestsQuery.error
        ? getErrorMessage(requestsQuery.error)
        : null;

  return {
    items,
    totalCount: items.length,
    isLoading:
      (clientsQuery.isLoading && !clientsQuery.data) ||
      (activeClients.length > 0 && requestsQuery.isLoading && !requestsQuery.data),
    isFetching: clientsQuery.isFetching || requestsQuery.isFetching,
    error: combinedError,
    hideTab: isBackendPluginDisabled,
    retry: () => {
      void clientsQuery.refetch();
      if (activeClients.length > 0) {
        void requestsQuery.refetch();
      }
    },
    footerLink: {
      label: 'View all clients',
      to: '/clients',
    },
  };
}

export const clientRequestsNotificationSource: NotificationSourceDefinition = {
  id: 'client-requests',
  tabLabel: 'Client requests',
  order: 30,
  isVisible: (ctx) => isClientPortalEnabledInRegistry(ctx) && hasManagerAccess(ctx.user),
  emptyTitle: 'No new client requests',
  emptyDescription: 'All client portal messages have been answered.',
  useSourceData: useClientRequestsNotificationSource,
};
