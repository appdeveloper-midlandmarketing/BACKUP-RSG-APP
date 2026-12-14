import type React from 'react';
import type { QueryClient } from '@tanstack/react-query';
import type { User } from '../../api/client';

export type NotificationSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export interface NotificationItem {
  /** Globally unique ID across all sources (e.g. `alert:123`, `leave:456`). */
  id: string;
  /** Raw entity ID from the backend API. */
  rawId: string;
  /** Registered notification source ID. */
  sourceId: string;
  /** Primary headline. */
  title: string;
  /** Secondary metadata line (e.g. branch name, client + branch). */
  subtitle?: string | null;
  /** Optional message / date preview line. */
  preview?: string | null;
  /** ISO timestamp used for sorting and relative time display. */
  timestamp: string;
  /** Visual severity level. */
  severity: NotificationSeverity;
  /** Highlights critical items with a brand-red left edge and prioritizes them in Alerts. */
  isCritical?: boolean;
  /** Optional compact status badge (e.g. "New", "Pending"). */
  statusBadge?: string | null;
  /** Visual type icon rendered on the left side of the row. */
  icon: React.ReactNode;
  /** Route navigated to when the item is clicked. */
  navigateTo: string;
  /** Optional quick Acknowledge action (used by Alerts where supported). */
  onAcknowledge?: () => Promise<void>;
}

export interface NotificationSourceContext {
  user: User | null;
  enabledPluginNames: ReadonlySet<string>;
  /** All configured plugins in `plugin.list.ts` (including disabled ones). */
  allPluginNames: ReadonlySet<string>;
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
  /** Total active count (defaults to `items.length`; can exceed `items.length` when capped). */
  totalCount?: number;
  isLoading: boolean;
  isFetching: boolean;
  error: string | null;
  retry: () => void;
  /** Set true when the source is visible but lacks a usable backend API. */
  isUnavailable?: boolean;
  /** Set true if runtime detection confirms the source's backend plugin is disabled. */
  hideTab?: boolean;
  /** Optional footer action link rendered for this tab (e.g. "View all alerts"). */
  footerLink?: NotificationSourceFooterLink;
}

export interface NotificationSourceDefinition {
  id: string;
  tabLabel: string;
  order: number;
  /**
   * Optional plugin name in `src/plugins/plugin.list.ts`.
   * When set, the source is hidden if that plugin is disabled or absent.
   */
  pluginName?: string;
  /** Determines whether the current user/plugin setup can see this source. */
  isVisible: (ctx: NotificationSourceContext) => boolean;
  emptyTitle: string;
  emptyDescription: string;
  /** Optional custom comparator used when viewing this source's own tab. */
  sortInOwnTab?: (a: NotificationItem, b: NotificationItem) => number;
  /** React hook that loads and returns this source's live notification items. */
  useSourceData: (ctx: NotificationSourceContext) => NotificationSourceResult;
}
