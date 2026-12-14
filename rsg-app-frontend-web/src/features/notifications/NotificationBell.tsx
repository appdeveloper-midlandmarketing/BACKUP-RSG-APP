import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowRight,
  Bell,
  Check,
  CheckCheck,
  Inbox,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getEnabledPlugins, plugins as allConfiguredPlugins } from '../../plugins';
import { usePageVisible } from '../../pages/dashboard/clockStore';
import { formatTimeAgo } from '../../pages/dashboard/dashboardTypes';
import { getRegisteredNotificationSources } from './registry';
import { ensureDefaultNotificationSources } from './sources';
import {
  appendReadNotificationIds,
  loadReadNotificationIds,
} from './readStateStore';
import type {
  NotificationItem,
  NotificationSourceContext,
  NotificationSourceDefinition,
  NotificationSourceResult,
} from './types';
import './notifications.css';

// Register default portal notification sources once at module load
ensureDefaultNotificationSources();

export const DASHBOARD_REFRESH_EVENT = 'rsg:dashboard-refresh';

interface SourceSnapshot {
  source: NotificationSourceDefinition;
  result: NotificationSourceResult;
}

interface SourceRunnerProps {
  source: NotificationSourceDefinition;
  ctx: NotificationSourceContext;
  refreshSignal: number;
  onSnapshot: (sourceId: string, snapshot: SourceSnapshot) => void;
  onUnmount: (sourceId: string) => void;
}

/**
 * Headless per-source runner so dynamically registered / toggled notification
 * sources always satisfy React's Rules of Hooks cleanly.
 */
const NotificationSourceRunner: React.FC<SourceRunnerProps> = React.memo(
  ({ source, ctx, refreshSignal, onSnapshot, onUnmount }) => {
    const result = source.useSourceData(ctx);
    const lastSignalRef = useRef(refreshSignal);
    const retryRef = useRef(result.retry);
    const isFetchingRef = useRef(result.isFetching);

    retryRef.current = result.retry;
    isFetchingRef.current = result.isFetching;

    useEffect(() => {
      onSnapshot(source.id, { source, result });
    }, [
      source,
      onSnapshot,
      result.items,
      result.totalCount,
      result.isLoading,
      result.isFetching,
      result.error,
      result.isUnavailable,
      result.hideTab,
      result.footerLink?.label,
      result.footerLink?.to,
    ]);

    useEffect(() => {
      if (refreshSignal !== lastSignalRef.current) {
        lastSignalRef.current = refreshSignal;
        // Avoid overlapping requests if a poll is already in flight
        if (!isFetchingRef.current) {
          retryRef.current();
        }
      }
    }, [refreshSignal]);

    useEffect(() => {
      return () => {
        onUnmount(source.id);
      };
    }, [source.id, onUnmount]);

    return null;
  }
);

NotificationSourceRunner.displayName = 'NotificationSourceRunner';

function sortNewestFirst(a: NotificationItem, b: NotificationItem): number {
  const aTs = new Date(a.timestamp).getTime() || 0;
  const bTs = new Date(b.timestamp).getTime() || 0;
  return bTs - aTs;
}

export const NotificationBell: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const isTabVisible = usePageVisible();

  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<string>('all');
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [snapshots, setSnapshots] = useState<Record<string, SourceSnapshot>>({});
  const [readIds, setReadIds] = useState<Set<string>>(() =>
    loadReadNotificationIds(user?.id)
  );
  const [ackingId, setAckingId] = useState<string | null>(null);
  const [ackError, setAckError] = useState<string | null>(null);
  const [isAnimatingNew, setIsAnimatingNew] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const seenItemIdsRef = useRef<Set<string>>(new Set());
  const hasBaselineRef = useRef(false);
  const animTimerRef = useRef<number | null>(null);

  // Reload per-user read state whenever logged-in user changes
  useEffect(() => {
    setReadIds(loadReadNotificationIds(user?.id));
    seenItemIdsRef.current = new Set();
    hasBaselineRef.current = false;
  }, [user?.id]);

  // Cleanup animation timer on unmount
  useEffect(() => {
    return () => {
      if (animTimerRef.current !== null) {
        window.clearTimeout(animTimerRef.current);
      }
    };
  }, []);

  // Listen to Dashboard manual refresh event so all notification sources refresh together
  useEffect(() => {
    const handleDashboardRefresh = () => {
      setRefreshSignal((s) => s + 1);
    };
    window.addEventListener(DASHBOARD_REFRESH_EVENT, handleDashboardRefresh);
    return () => {
      window.removeEventListener(DASHBOARD_REFRESH_EVENT, handleDashboardRefresh);
    };
  }, []);

  // Close panel if route changes externally
  useEffect(() => {
    setIsOpen(false);
  }, [location.pathname, location.search]);

  const enabledPluginNames = useMemo(
    () => new Set(getEnabledPlugins().map((p) => p.name)),
    []
  );
  const allPluginNames = useMemo(
    () => new Set(allConfiguredPlugins.map((p) => p.name)),
    []
  );

  const sourceCtx = useMemo<NotificationSourceContext>(
    () => ({
      user,
      enabledPluginNames,
      allPluginNames,
      isTabVisible,
      isPanelOpen: isOpen,
      queryClient,
    }),
    [user, enabledPluginNames, allPluginNames, isTabVisible, isOpen, queryClient]
  );

  const registeredSources = useMemo(() => {
    return getRegisteredNotificationSources().filter((source) => {
      if (source.pluginName && !enabledPluginNames.has(source.pluginName)) {
        return false;
      }
      return source.isVisible(sourceCtx);
    });
  }, [enabledPluginNames, sourceCtx]);

  const handleSnapshot = useCallback((sourceId: string, snapshot: SourceSnapshot) => {
    setSnapshots((prev) => ({
      ...prev,
      [sourceId]: snapshot,
    }));
  }, []);

  const handleUnmountSource = useCallback((sourceId: string) => {
    setSnapshots((prev) => {
      if (!(sourceId in prev)) return prev;
      const next = { ...prev };
      delete next[sourceId];
      return next;
    });
  }, []);

  // Visible sources in registry order (excluding any source hidden at runtime, e.g. disabled backend plugin)
  const visibleSourceSnapshots = useMemo(() => {
    const list: SourceSnapshot[] = [];
    for (const source of registeredSources) {
      const snap = snapshots[source.id];
      if (snap?.result.hideTab) continue;
      list.push(
        snap ?? {
          source,
          result: {
            items: [],
            totalCount: 0,
            isLoading: true,
            isFetching: false,
            error: null,
            retry: () => {},
          },
        }
      );
    }
    return list;
  }, [registeredSources, snapshots]);

  // Reset active tab to 'all' if the previously active source tab becomes hidden
  useEffect(() => {
    if (
      activeTab !== 'all' &&
      !visibleSourceSnapshots.some((s) => s.source.id === activeTab)
    ) {
      setActiveTab('all');
    }
  }, [activeTab, visibleSourceSnapshots]);

  const allItemsSorted = useMemo(() => {
    const merged: NotificationItem[] = [];
    for (const snap of visibleSourceSnapshots) {
      merged.push(...snap.result.items);
    }
    merged.sort(sortNewestFirst);
    return merged;
  }, [visibleSourceSnapshots]);

  const totalCountAll = useMemo(() => {
    return visibleSourceSnapshots.reduce(
      (sum, snap) => sum + (snap.result.totalCount ?? snap.result.items.length),
      0
    );
  }, [visibleSourceSnapshots]);

  const unreadItems = useMemo(
    () => allItemsSorted.filter((item) => !readIds.has(item.id)),
    [allItemsSorted, readIds]
  );

  const unreadCount = unreadItems.length;
  const anyInitialLoading =
    visibleSourceSnapshots.length > 0 &&
    visibleSourceSnapshots.every((s) => s.result.isLoading && s.result.items.length === 0);

  // Trigger bell shake (600ms) + single badge pop ONLY when a genuinely new item ID arrives
  useEffect(() => {
    if (visibleSourceSnapshots.length === 0) return;
    const anyLoaded = visibleSourceSnapshots.some((s) => !s.result.isLoading);
    if (!anyLoaded) return;

    const currentIds = allItemsSorted.map((item) => item.id);

    if (!hasBaselineRef.current) {
      for (const id of currentIds) {
        seenItemIdsRef.current.add(id);
      }
      hasBaselineRef.current = true;
      return;
    }

    let hasNewUnreadArrival = false;
    for (const id of currentIds) {
      if (!seenItemIdsRef.current.has(id)) {
        seenItemIdsRef.current.add(id);
        if (!readIds.has(id)) {
          hasNewUnreadArrival = true;
        }
      }
    }

    if (hasNewUnreadArrival) {
      if (animTimerRef.current !== null) {
        window.clearTimeout(animTimerRef.current);
      }
      setIsAnimatingNew(false);
      // Force restart cleanly on next frame if a brand-new distinct item arrives
      window.requestAnimationFrame(() => {
        setIsAnimatingNew(true);
        animTimerRef.current = window.setTimeout(() => {
          setIsAnimatingNew(false);
          animTimerRef.current = null;
        }, 650);
      });
    }
  }, [allItemsSorted, visibleSourceSnapshots, readIds]);

  const closePanel = useCallback((restoreFocus: boolean) => {
    setIsOpen(false);
    setAckError(null);
    if (restoreFocus) {
      window.requestAnimationFrame(() => {
        triggerRef.current?.focus();
      });
    }
  }, []);

  const togglePanel = useCallback(() => {
    setIsOpen((prev) => {
      const next = !prev;
      if (next) {
        setAckError(null);
        // Refresh all sources when opening the panel
        setRefreshSignal((s) => s + 1);
      }
      return next;
    });
  }, []);

  // Move focus into the panel when it opens
  useEffect(() => {
    if (!isOpen) return;
    const raf = window.requestAnimationFrame(() => {
      panelRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isOpen]);

  // Close on Escape (and return focus to bell) or click outside
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closePanel(true);
      }
    };

    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        closePanel(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [isOpen, closePanel]);

  const handleMarkAllRead = useCallback(() => {
    const ids = allItemsSorted.map((i) => i.id);
    if (ids.length === 0) return;
    setReadIds((prev) => appendReadNotificationIds(user?.id, prev, ids));
  }, [allItemsSorted, user?.id]);

  const handleItemClick = useCallback(
    (item: NotificationItem) => {
      setReadIds((prev) => appendReadNotificationIds(user?.id, prev, [item.id]));
      setIsOpen(false);
      setAckError(null);
      navigate(item.navigateTo);
    },
    [user?.id, navigate]
  );

  const handleAcknowledge = useCallback(
    async (e: React.MouseEvent, item: NotificationItem) => {
      e.stopPropagation();
      if (!item.onAcknowledge || ackingId) return;
      setAckingId(item.id);
      setAckError(null);
      try {
        await item.onAcknowledge();
        setReadIds((prev) => appendReadNotificationIds(user?.id, prev, [item.id]));
      } catch (err: unknown) {
        const msg =
          typeof err === 'object' &&
          err !== null &&
          'message' in err &&
          typeof (err as { message?: unknown }).message === 'string'
            ? (err as { message: string }).message
            : 'Failed to acknowledge alert.';
        setAckError(msg);
      } finally {
        setAckingId(null);
      }
    },
    [ackingId, user?.id]
  );

  // Active tab view data
  const activeSnapshot = useMemo(
    () => visibleSourceSnapshots.find((s) => s.source.id === activeTab) ?? null,
    [visibleSourceSnapshots, activeTab]
  );

  const displayedItems = useMemo(() => {
    if (activeTab === 'all') return allItemsSorted;
    if (!activeSnapshot) return [];
    const copy = activeSnapshot.result.items.slice();
    if (activeSnapshot.source.sortInOwnTab) {
      copy.sort(activeSnapshot.source.sortInOwnTab);
    } else {
      copy.sort(sortNewestFirst);
    }
    return copy;
  }, [activeTab, activeSnapshot, allItemsSorted]);

  const tabErrors = useMemo(() => {
    if (activeTab === 'all') {
      return visibleSourceSnapshots
        .filter((s) => Boolean(s.result.error))
        .map((s) => ({
          id: s.source.id,
          label: s.source.tabLabel,
          message: s.result.error!,
          retry: s.result.retry,
        }));
    }
    if (activeSnapshot?.result.error) {
      return [
        {
          id: activeSnapshot.source.id,
          label: activeSnapshot.source.tabLabel,
          message: activeSnapshot.result.error,
          retry: activeSnapshot.result.retry,
        },
      ];
    }
    return [];
  }, [activeTab, activeSnapshot, visibleSourceSnapshots]);

  const isTabLoading =
    activeTab === 'all'
      ? anyInitialLoading
      : Boolean(activeSnapshot?.result.isLoading && displayedItems.length === 0);

  const isTabUnavailable =
    activeTab !== 'all' && Boolean(activeSnapshot?.result.isUnavailable);

  const footerLink =
    activeTab !== 'all' ? activeSnapshot?.result.footerLink ?? null : null;

  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);
  const triggerAriaLabel =
    unreadCount > 0
      ? `Notifications, ${unreadCount} unread`
      : 'Notifications';

  // If no notification sources are visible for this role/plugin setup, hide the bell cleanly
  if (registeredSources.length === 0) {
    return null;
  }

  return (
    <div ref={containerRef} className="rsg-notif-root">
      {/* Headless data runners for each visible registered source */}
      {registeredSources.map((source) => (
        <NotificationSourceRunner
          key={source.id}
          source={source}
          ctx={sourceCtx}
          refreshSignal={refreshSignal}
          onSnapshot={handleSnapshot}
          onUnmount={handleUnmountSource}
        />
      ))}

      {/* 40px round glass notification bell button */}
      <button
        ref={triggerRef}
        type="button"
        className={`rsg-topbar-glass-btn rsg-notif-trigger${isOpen ? ' is-open' : ''}`}
        onClick={togglePanel}
        aria-label={triggerAriaLabel}
        title={triggerAriaLabel}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls="rsg-notifications-panel"
      >
        <span
          className={`rsg-notif-bell-icon${isAnimatingNew ? ' is-shaking' : ''}`}
          aria-hidden="true"
        >
          <Bell size={18} />
        </span>

        {unreadCount > 0 && (
          <span
            className={`rsg-notif-badge tabular-nums${isAnimatingNew ? ' is-popping' : ''}`}
            aria-live="polite"
            aria-atomic="true"
          >
            {badgeText}
          </span>
        )}
      </button>

      {/* Screen-reader live region when unread count changes */}
      <span className="rsg-sr-only" aria-live="polite" aria-atomic="true">
        {unreadCount > 0 ? `${unreadCount} unread notifications` : 'No unread notifications'}
      </span>

      {/* Glass Dropdown Panel (desktop) / Full-width Sheet (tablet & small screens) */}
      {isOpen && (
        <div
          ref={panelRef}
          id="rsg-notifications-panel"
          role="dialog"
          aria-label="Notifications"
          aria-modal="false"
          tabIndex={-1}
          className="rsg-notif-panel"
        >
          {/* Header (uses <section> to avoid light-theme global header / modal > div overrides) */}
          <section className="rsg-notif-header" aria-label="Notification controls">
            <div className="rsg-notif-header-left">
              <h2 className="rsg-notif-title">Notifications</h2>
              <span className="rsg-notif-unread-pill tabular-nums">
                {unreadCount} unread
              </span>
            </div>

            <button
              type="button"
              className="rsg-notif-mark-all"
              onClick={handleMarkAllRead}
              disabled={unreadCount === 0}
            >
              <CheckCheck size={14} aria-hidden="true" />
              <span>Mark all as read</span>
            </button>
          </section>

          {/* Tabs with counts */}
          <nav className="rsg-notif-tabs" role="tablist" aria-label="Notification categories">
            <button
              type="button"
              role="tab"
              id="rsg-notif-tab-all"
              aria-selected={activeTab === 'all'}
              aria-controls="rsg-notif-tabpanel"
              className={`rsg-notif-tab${activeTab === 'all' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('all')}
            >
              <span>All</span>
              <span className="rsg-notif-tab-count tabular-nums">{totalCountAll}</span>
            </button>

            {visibleSourceSnapshots.map((snap) => {
              const count = snap.result.totalCount ?? snap.result.items.length;
              const selected = activeTab === snap.source.id;
              return (
                <button
                  key={snap.source.id}
                  type="button"
                  role="tab"
                  id={`rsg-notif-tab-${snap.source.id}`}
                  aria-selected={selected}
                  aria-controls="rsg-notif-tabpanel"
                  className={`rsg-notif-tab${selected ? ' is-active' : ''}`}
                  onClick={() => setActiveTab(snap.source.id)}
                >
                  <span>{snap.source.tabLabel}</span>
                  <span className="rsg-notif-tab-count tabular-nums">{count}</span>
                </button>
              );
            })}
          </nav>

          {/* Scrollable Body */}
          <section
            id="rsg-notif-tabpanel"
            role="tabpanel"
            aria-labelledby={
              activeTab === 'all' ? 'rsg-notif-tab-all' : `rsg-notif-tab-${activeTab}`
            }
            className="rsg-notif-body"
          >
            {/* Inline Acknowledge Error */}
            {ackError && (
              <div className="rsg-notif-error-row" role="alert">
                <AlertCircle size={15} className="rsg-notif-error-icon" aria-hidden="true" />
                <span className="rsg-notif-error-text">{ackError}</span>
              </div>
            )}

            {/* Per-source Error Rows with Retry (never blocks other working sources) */}
            {tabErrors.map((err) => (
              <div key={err.id} className="rsg-notif-error-row" role="alert">
                <AlertCircle size={15} className="rsg-notif-error-icon" aria-hidden="true" />
                <div className="rsg-notif-error-copy">
                  <strong className="rsg-notif-error-source">{err.label}:</strong>{' '}
                  <span className="rsg-notif-error-text">{err.message}</span>
                </div>
                <button
                  type="button"
                  className="rsg-notif-retry-btn"
                  onClick={err.retry}
                >
                  <RefreshCw size={12} aria-hidden="true" />
                  <span>Retry</span>
                </button>
              </div>
            ))}

            {/* Unavailable API State */}
            {isTabUnavailable ? (
              <div className="rsg-notif-empty">
                <div className="rsg-notif-empty-icon" aria-hidden="true">
                  <Inbox size={20} />
                </div>
                <p className="rsg-notif-empty-title">Not available yet</p>
                <p className="rsg-notif-empty-sub">
                  This notification feed is not available for this environment yet.
                </p>
              </div>
            ) : isTabLoading ? (
              <div className="rsg-notif-skeletons" aria-label="Loading notifications">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="rsg-notif-skel-row">
                    <div className="rsg-notif-skel rsg-notif-skel-icon" />
                    <div className="rsg-notif-skel-lines">
                      <div className="rsg-notif-skel rsg-notif-skel-line-lg" />
                      <div className="rsg-notif-skel rsg-notif-skel-line-md" />
                      <div className="rsg-notif-skel rsg-notif-skel-line-sm" />
                    </div>
                  </div>
                ))}
              </div>
            ) : displayedItems.length === 0 ? (
              tabErrors.length === 0 && (
                <div className="rsg-notif-empty">
                  <div className="rsg-notif-empty-icon" aria-hidden="true">
                    <Inbox size={20} />
                  </div>
                  <p className="rsg-notif-empty-title">
                    {activeSnapshot ? activeSnapshot.source.emptyTitle : "You're all caught up"}
                  </p>
                  <p className="rsg-notif-empty-sub">
                    {activeSnapshot
                      ? activeSnapshot.source.emptyDescription
                      : 'No open alerts, pending leave requests, or new client requests.'}
                  </p>
                </div>
              )
            ) : (
              <ul className="rsg-notif-list">
                {displayedItems.map((item) => {
                  const isUnread = !readIds.has(item.id);
                  const isAcking = ackingId === item.id;
                  return (
                    <li
                      key={item.id}
                      className={`rsg-notif-item${item.isCritical ? ' is-critical' : ''}${
                        isUnread ? ' is-unread' : ' is-read'
                      }`}
                    >
                      <button
                        type="button"
                        className="rsg-notif-item-btn"
                        onClick={() => handleItemClick(item)}
                      >
                        <span
                          className={`rsg-notif-item-icon is-${item.severity}`}
                          aria-hidden="true"
                        >
                          {item.icon}
                        </span>

                        <span className="rsg-notif-item-content">
                          <span className="rsg-notif-item-top">
                            <span className="rsg-notif-item-title">{item.title}</span>
                            <span className="rsg-notif-item-time tabular-nums">
                              {formatTimeAgo(item.timestamp)}
                            </span>
                          </span>

                          {item.subtitle && (
                            <span className="rsg-notif-item-sub">{item.subtitle}</span>
                          )}

                          {item.preview && (
                            <span className="rsg-notif-item-preview">{item.preview}</span>
                          )}

                          {item.statusBadge && (
                            <span className="rsg-notif-item-meta">
                              <span
                                className={`rsg-notif-status-tag is-${item.sourceId}`}
                              >
                                {item.statusBadge}
                              </span>
                            </span>
                          )}
                        </span>

                        {isUnread && (
                          <span
                            className="rsg-notif-unread-dot"
                            title="Unread"
                            aria-label="Unread"
                          />
                        )}
                      </button>

                      {item.onAcknowledge && (
                        <div className="rsg-notif-item-actions">
                          <button
                            type="button"
                            className="rsg-notif-ack-btn"
                            disabled={Boolean(ackingId)}
                            onClick={(e) => handleAcknowledge(e, item)}
                          >
                            <Check size={12} aria-hidden="true" />
                            <span>{isAcking ? 'Acknowledging…' : 'Acknowledge'}</span>
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Optional Footer Link (e.g. "View all alerts") */}
          {footerLink && (
            <footer className="rsg-notif-footer">
              <button
                type="button"
                className="rsg-notif-footer-link"
                onClick={() => {
                  setIsOpen(false);
                  navigate(footerLink.to);
                }}
              >
                <span>{footerLink.label}</span>
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </footer>
          )}
        </div>
      )}
    </div>
  );
};
