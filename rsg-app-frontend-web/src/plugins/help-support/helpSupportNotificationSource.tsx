import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { LifeBuoy, Lock, Clock } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { hasManagerAccess } from '../../features/notifications/sources/alertsSource';
import type {
  NotificationItem,
  NotificationSourceContext,
  NotificationSourceDefinition,
  NotificationSourceResult,
} from '../../features/notifications/types';

const POLL_INTERVAL_MS = 15_000;

interface HelpSupportSummary {
  id: string;
  request_number: string;
  request_type: 'login_unlock' | 'checkin_unlock' | 'general';
  user_id?: string | null;
  email?: string | null;
  employee_name?: string | null;
  branch_name?: string | null;
  reason?: string;
  status?: string;
  created_at?: string;
}

interface HelpSupportResponse {
  requests?: HelpSupportSummary[];
  total?: number;
}

function useHelpSupportNotificationSource(
  ctx: NotificationSourceContext
): NotificationSourceResult {
  const canView = ctx.enabledPluginNames.has('help-support') && hasManagerAccess(ctx.user);

  const query = useQuery({
    queryKey: ['helpSupportRequests', 'pending', 'notifications'],
    queryFn: () =>
      apiFetch<HelpSupportResponse>('/help-support/requests?status=pending&page=1&limit=50'),
    enabled: canView,
    refetchInterval: canView && ctx.isTabVisible ? POLL_INTERVAL_MS : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });

  const { items, totalCount } = useMemo(() => {
    const list = Array.isArray(query.data?.requests) ? query.data.requests : [];
    const mapped: NotificationItem[] = list.map((req) => {
      const name = req.employee_name?.trim() || req.email?.trim() || 'Guard';
      const isLogin = req.request_type === 'login_unlock';
      const isCheckin = req.request_type === 'checkin_unlock';
      const typeLabel = isLogin
        ? 'Login Unlock Request'
        : isCheckin
        ? 'Check-In Unlock Request'
        : 'Support Request';

      const navigateTo =
        isLogin && req.user_id
          ? `/employees/${req.user_id}`
          : isCheckin
          ? '/attendance'
          : '/help-support';

      return {
        id: `help-support:${req.id}`,
        rawId: req.id,
        sourceId: 'help-support',
        title: name,
        subtitle: [typeLabel, req.branch_name].filter(Boolean).join(' · '),
        preview: req.reason || null,
        timestamp: req.created_at || new Date().toISOString(),
        severity: isLogin ? 'high' : 'medium',
        isCritical: false,
        statusBadge: 'Pending',
        icon: isLogin ? (
          <Lock size={15} />
        ) : isCheckin ? (
          <Clock size={15} />
        ) : (
          <LifeBuoy size={15} />
        ),
        navigateTo,
      };
    });

    mapped.sort(
      (a, b) => (new Date(b.timestamp).getTime() || 0) - (new Date(a.timestamp).getTime() || 0)
    );

    return {
      items: mapped,
      totalCount: typeof query.data?.total === 'number' ? query.data.total : mapped.length,
    };
  }, [query.data]);

  return {
    items,
    totalCount,
    isLoading: query.isLoading && !query.data,
    isFetching: query.isFetching,
    error: query.error ? (query.error as Error).message : null,
    retry: () => {
      void query.refetch();
    },
    footerLink: {
      label: 'Open Help & Support',
      to: '/help-support',
    },
  };
}

export const helpSupportNotificationSource: NotificationSourceDefinition = {
  id: 'help-support',
  tabLabel: 'Support',
  order: 25,
  pluginName: 'help-support',
  isVisible: (ctx) => ctx.enabledPluginNames.has('help-support') && hasManagerAccess(ctx.user),
  emptyTitle: 'No pending support requests',
  emptyDescription: 'All login and check-in unlock requests have been handled.',
  useSourceData: useHelpSupportNotificationSource,
};
