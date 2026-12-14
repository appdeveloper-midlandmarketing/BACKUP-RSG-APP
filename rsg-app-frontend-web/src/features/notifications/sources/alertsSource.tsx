import { useMemo, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ClipboardList,
  HeartPulse,
  MapPinOff,
  QrCode,
  ShieldAlert,
  UserX,
} from 'lucide-react';
import { api, apiFetch, type User } from '../../../api/client';
import type {
  NotificationItem,
  NotificationSeverity,
  NotificationSourceContext,
  NotificationSourceDefinition,
  NotificationSourceResult,
} from '../types';

const MAX_ALERT_ITEMS = 20;
const POLL_INTERVAL_MS = 15_000;

export function hasManagerAccess(user: User | null): boolean {
  if (!user) return false;
  return user.role === 'admin' || user.role === 'manager' || user.managerial_access === true;
}

function getAlertTypeIcon(type?: string): ReactNode {
  const t = (type || '').toLowerCase();
  if (t === 'sos') return <ShieldAlert size={15} />;
  if (t.includes('welfare')) return <HeartPulse size={15} />;
  if (t.includes('patrol')) return <QrCode size={15} />;
  if (t.includes('geofence')) return <MapPinOff size={15} />;
  if (t.includes('no_show') || t.includes('absent') || t.includes('auto_checkout')) {
    return <UserX size={15} />;
  }
  if (t.includes('handover')) return <ClipboardList size={15} />;
  return <AlertTriangle size={15} />;
}

function getAlertTypeLabel(type?: string): string {
  const t = (type || 'alert').toLowerCase();
  if (t === 'sos') return 'SOS Alert';
  if (t.includes('welfare')) return 'Missed Welfare Check';
  if (t.includes('patrol')) return 'Missed Patrol';
  if (t.includes('geofence')) return 'Geofence Breach';
  if (t.includes('no_show')) return 'Guard No-Show';
  if (t.includes('handover')) return 'Handover Alert';
  const spaced = t.replace(/_/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function normalizeSeverity(severity?: string, type?: string): NotificationSeverity {
  const s = (severity || '').toLowerCase();
  const isSos = (type || '').toLowerCase() === 'sos';
  if (s === 'critical' || isSos) return 'critical';
  if (s === 'high') return 'high';
  if (s === 'medium') return 'medium';
  if (s === 'low') return 'low';
  return 'info';
}

function getErrorMessage(err: unknown): string | null {
  if (!err) return null;
  if (typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return (err as { message: string }).message;
  }
  return 'Unable to load alerts.';
}

function compareAlertsCriticalFirst(a: NotificationItem, b: NotificationItem): number {
  const aCrit = a.isCritical ? 1 : 0;
  const bCrit = b.isCritical ? 1 : 0;
  if (aCrit !== bCrit) return bCrit - aCrit;
  const aTs = new Date(a.timestamp).getTime() || 0;
  const bTs = new Date(b.timestamp).getTime() || 0;
  return bTs - aTs;
}

function useAlertsNotificationSource(ctx: NotificationSourceContext): NotificationSourceResult {
  const isSosPluginOn = ctx.enabledPluginNames.has('sos');
  const canView = hasManagerAccess(ctx.user);

  // Reuses the exact ['dashboardOpenAlerts'] query key used by Dashboard.tsx
  const openAlertsQuery = useQuery({
    queryKey: ['dashboardOpenAlerts'],
    queryFn: () => api.getAlerts({ status: 'open' }),
    enabled: canView,
    refetchInterval: canView && ctx.isTabVisible ? POLL_INTERVAL_MS : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 5_000,
  });

  // Optional SOS enrichment when the SOS plugin is enabled (shares ['dashboardSosActive'] key)
  const sosActiveQuery = useQuery({
    queryKey: ['dashboardSosActive'],
    queryFn: () => apiFetch<{ activeAlerts?: any[] }>('/sos/active'),
    enabled: canView && isSosPluginOn,
    refetchInterval: canView && isSosPluginOn && ctx.isTabVisible ? POLL_INTERVAL_MS : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 5_000,
    retry: false,
  });

  const { items, totalCount } = useMemo(() => {
    const rawAlerts: any[] = Array.isArray(openAlertsQuery.data) ? openAlertsQuery.data : [];
    const sosByAlertId = new Map<string, any>();
    const activeSosList: any[] = Array.isArray(sosActiveQuery.data?.activeAlerts)
      ? sosActiveQuery.data.activeAlerts
      : [];
    for (const s of activeSosList) {
      if (s?.alert_id) sosByAlertId.set(s.alert_id, s);
    }

    const mapped: NotificationItem[] = rawAlerts.map((raw) => {
      const matchedSos = sosByAlertId.get(raw.id);
      const severity = normalizeSeverity(raw.severity, raw.type);
      const isCritical = severity === 'critical';
      const isSos = (raw.type || '').toLowerCase() === 'sos';
      const branchName = raw.branch?.name || matchedSos?.branch_name || 'General Operations';
      const titleText =
        typeof raw.message === 'string' && raw.message.trim().length > 0
          ? raw.message.trim()
          : getAlertTypeLabel(raw.type);
      const typeLabel = getAlertTypeLabel(raw.type);
      const subtitle =
        titleText.toLowerCase() === typeLabel.toLowerCase()
          ? branchName
          : `${typeLabel} · ${branchName}`;
      const sosId: string | undefined = matchedSos?.id;

      return {
        id: `alert:${raw.id}`,
        rawId: String(raw.id),
        sourceId: 'alerts',
        title: titleText,
        subtitle,
        preview: matchedSos?.user_name ? `Guard: ${matchedSos.user_name}` : null,
        timestamp: raw.created_at || new Date().toISOString(),
        severity,
        isCritical,
        icon: getAlertTypeIcon(raw.type),
        navigateTo: isSos && isSosPluginOn ? '/sos' : '/alerts',
        onAcknowledge: async () => {
          if (isSosPluginOn && sosId) {
            await apiFetch(`/sos/${sosId}/acknowledge`, {
              method: 'PATCH',
              body: JSON.stringify({}),
            });
          } else {
            await api.updateAlertStatus(String(raw.id), 'acknowledged');
          }
          await Promise.all([
            ctx.queryClient.invalidateQueries({ queryKey: ['dashboardOpenAlerts'] }),
            ctx.queryClient.invalidateQueries({ queryKey: ['dashboardOpenAlertsBranch'] }),
            ctx.queryClient.invalidateQueries({ queryKey: ['dashboardAcknowledgedAlerts'] }),
            ctx.queryClient.invalidateQueries({ queryKey: ['dashboardAlertsHistory'] }),
            ctx.queryClient.invalidateQueries({ queryKey: ['dashboardStats'] }),
            ctx.queryClient.invalidateQueries({ queryKey: ['dashboardSosActive'] }),
            ctx.queryClient.invalidateQueries({ queryKey: ['alertsQueue'] }),
          ]);
        },
      };
    });

    mapped.sort(compareAlertsCriticalFirst);
    return {
      items: mapped.slice(0, MAX_ALERT_ITEMS),
      totalCount: mapped.length,
    };
  }, [openAlertsQuery.data, sosActiveQuery.data, isSosPluginOn, ctx.queryClient]);

  return {
    items,
    totalCount,
    isLoading: openAlertsQuery.isLoading && !openAlertsQuery.data,
    isFetching: openAlertsQuery.isFetching || (isSosPluginOn && sosActiveQuery.isFetching),
    error: openAlertsQuery.error ? getErrorMessage(openAlertsQuery.error) : null,
    retry: () => {
      void openAlertsQuery.refetch();
      if (isSosPluginOn) {
        void sosActiveQuery.refetch();
      }
    },
    footerLink: {
      label: totalCount > MAX_ALERT_ITEMS ? `View all ${totalCount} alerts` : 'View all alerts',
      to: '/alerts',
    },
  };
}

export const alertsNotificationSource: NotificationSourceDefinition = {
  id: 'alerts',
  tabLabel: 'Alerts',
  order: 10,
  isVisible: (ctx) => hasManagerAccess(ctx.user),
  emptyTitle: 'All clear',
  emptyDescription: 'No open alerts right now.',
  sortInOwnTab: compareAlertsCriticalFirst,
  useSourceData: useAlertsNotificationSource,
};
