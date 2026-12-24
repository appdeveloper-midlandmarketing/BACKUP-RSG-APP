import type React from 'react';
import type { QueryClient } from '@tanstack/react-query';
import type { ClientUser } from '../../types';

export type NotificationSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export interface NotificationItem {
  id: string;
  rawId: string;
  sourceId: string;
  title: string;
  subtitle?: string | null;
  preview?: string | null;
  timestamp: string;
  branchId?: string | null;
  branchTimeZone?: string | null;
  severity: NotificationSeverity;
  isCritical?: boolean;
  statusBadge?: string | null;
  icon: React.ReactNode;
  navigateTo: string;
}

export interface NotificationSourceContext {
  user: ClientUser | null;
  isTabVisible: boolean;
  isPanelOpen: boolean;
  queryClient: QueryClient;
}

export interface NotificationSourceFooterLink {
  label: string;
  to: string;
}

export interface NotificationSourceResult {
  items: NotificationItem[];
  totalCount?: number;
  isLoading: boolean;
  isFetching: boolean;
  error: string | null;
  retry: () => void;
  isUnavailable?: boolean;
  footerLink?: NotificationSourceFooterLink;
}

export interface NotificationSourceDefinition {
  id: string;
  tabLabel: string;
  order: number;
  emptyTitle: string;
  emptyDescription: string;
  useSourceData: (ctx: NotificationSourceContext) => NotificationSourceResult;
}
