import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowRight, Bell, CheckCheck, Inbox, RefreshCw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { usePageVisible } from '../../pages/dashboard/clockStore';
import {
  formatCompactBranchTime,
  formatViewerLocalTooltip,
  getViewerTimeZone,
} from '../../utils/timezone';
import { getRegisteredNotificationSources } from './registry';
import { ensureClientNotificationSources } from './sources';
import { appendReadNotificationIds, loadReadNotificationIds } from './readStateStore';
import type {
  NotificationItem,
  NotificationSourceContext,
  NotificationSourceDefinition,
  NotificationSourceResult,
} from './types';
import './notifications.css';

ensureClientNotificationSources();

export const CLIENT_DASHBOARD_REFRESH_EVENT = 'rsg:client-dashboard-refresh';

interface SourceSnapshot {
  source: NotificationSourceDefinition;
  result: NotificationSourceResult;
}

const NotificationSourceRunner: React.FC<{
  source: NotificationSourceDefinition;
  ctx: NotificationSourceContext;
  refreshSignal: number;
  onSnapshot: (sourceId: string, snapshot: SourceSnapshot) => void;
  onUnmount: (sourceId: string) => void;
}> = React.memo(({ source, ctx, refreshSignal, onSnapshot, onUnmount }) => {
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
    result.footerLink?.label,
    result.footerLink?.to,
  ]);

  useEffect(() => {
    if (refreshSignal !== lastSignalRef.current) {
      lastSignalRef.current = refreshSignal;
      if (!isFetchingRef.current) {
        retryRef.current();
      }
    }
  }, [refreshSignal]);

  useEffect(() => () => onUnmount(source.id), [source.id, onUnmount]);

  return null;
});

NotificationSourceRunner.displayName = 'NotificationSourceRunner';

function sortNewestFirst(a: NotificationItem, b: NotificationItem): number {
  const aTs = new Date(a.timestamp).getTime() || 0;
  const bTs = new Date(b.timestamp).getTime() || 0;
  return bTs - aTs;
}

export const NotificationBell: React.FC<{ refreshSignal?: number }> = React.memo(
  ({ refreshSignal: externalRefreshSignal = 0 }) => {
    const { client, user } = useAuth();
    const currentUser = user || client;
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const isTabVisible = usePageVisible();

    const [isOpen, setIsOpen] = useState(false);
    const [activeTab, setActiveTab] = useState<string>('all');
    const [localRefreshSignal, setLocalRefreshSignal] = useState(0);
    const [snapshots, setSnapshots] = useState<Record<string, SourceSnapshot>>({});
    const [readIds, setReadIds] = useState<Set<string>>(() =>
      loadReadNotificationIds(currentUser?.id)
    );
    const [isAnimatingNew, setIsAnimatingNew] = useState(false);

    const containerRef = useRef<HTMLDivElement | null>(null);
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const panelRef = useRef<HTMLDivElement | null>(null);
    const seenIdsRef = useRef<Set<string>>(new Set());
    const hasBaselineRef = useRef(false);
    const animTimerRef = useRef<number | null>(null);

    const combinedRefreshSignal = externalRefreshSignal + localRefreshSignal;

    useEffect(() => {
      const handleDashboardRefresh = () => {
        setLocalRefreshSignal((s) => s + 1);
      };
      window.addEventListener(CLIENT_DASHBOARD_REFRESH_EVENT, handleDashboardRefresh);
      return () => {
        window.removeEventListener(CLIENT_DASHBOARD_REFRESH_EVENT, handleDashboardRefresh);
      };
    }, []);

    useEffect(() => {
      setReadIds(loadReadNotificationIds(currentUser?.id));
      seenIdsRef.current = new Set();
      hasBaselineRef.current = false;
    }, [currentUser?.id]);

    useEffect(() => {
      return () => {
        if (animTimerRef.current !== null) {
          window.clearTimeout(animTimerRef.current);
        }
      };
    }, []);

    const sourceCtx = useMemo<NotificationSourceContext>(
      () => ({
        user: currentUser,
        isTabVisible,
        isPanelOpen: isOpen,
        queryClient,
      }),
      [currentUser, isTabVisible, isOpen, queryClient]
    );

    const sources = useMemo(() => getRegisteredNotificationSources(), []);

    const handleSnapshot = useCallback((sourceId: string, snapshot: SourceSnapshot) => {
      setSnapshots((prev) => ({ ...prev, [sourceId]: snapshot }));
    }, []);

    const handleUnmountSource = useCallback((sourceId: string) => {
      setSnapshots((prev) => {
        if (!(sourceId in prev)) return prev;
        const next = { ...prev };
        delete next[sourceId];
        return next;
      });
    }, []);

    const sourceSnapshots = useMemo(() => {
      return sources.map(
        (source) =>
          snapshots[source.id] ?? {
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
    }, [sources, snapshots]);

    const allItemsSorted = useMemo(() => {
      const merged: NotificationItem[] = [];
      for (const snap of sourceSnapshots) {
        merged.push(...snap.result.items);
      }
      merged.sort(sortNewestFirst);
      return merged;
    }, [sourceSnapshots]);

    const totalCountAll = useMemo(
      () =>
        sourceSnapshots.reduce(
          (sum, snap) => sum + (snap.result.totalCount ?? snap.result.items.length),
          0
        ),
      [sourceSnapshots]
    );

    const unreadCount = useMemo(
      () => allItemsSorted.filter((item) => !readIds.has(item.id)).length,
      [allItemsSorted, readIds]
    );

    const anyInitialLoading =
      sourceSnapshots.length > 0 &&
      sourceSnapshots.every((s) => s.result.isLoading && s.result.items.length === 0);

    // Shake + badge pop ONLY when a genuinely new unread notification arrives
    useEffect(() => {
      const anyLoaded = sourceSnapshots.some((s) => !s.result.isLoading);
      if (!anyLoaded) return;

      const currentIds = allItemsSorted.map((i) => i.id);
      if (!hasBaselineRef.current) {
        for (const id of currentIds) seenIdsRef.current.add(id);
        hasBaselineRef.current = true;
        return;
      }

      let hasNewUnread = false;
      for (const id of currentIds) {
        if (!seenIdsRef.current.has(id)) {
          seenIdsRef.current.add(id);
          if (!readIds.has(id)) hasNewUnread = true;
        }
      }

      if (hasNewUnread) {
        if (animTimerRef.current !== null) window.clearTimeout(animTimerRef.current);
        setIsAnimatingNew(false);
        window.requestAnimationFrame(() => {
          setIsAnimatingNew(true);
          animTimerRef.current = window.setTimeout(() => {
            setIsAnimatingNew(false);
            animTimerRef.current = null;
          }, 650);
        });
      }
    }, [allItemsSorted, sourceSnapshots, readIds]);

    const closePanel = useCallback((restoreFocus: boolean) => {
      setIsOpen(false);
      if (restoreFocus) {
        window.requestAnimationFrame(() => {
          triggerRef.current?.focus();
        });
      }
    }, []);

    const togglePanel = useCallback(() => {
      setIsOpen((prev) => {
        const next = !prev;
        if (next) setLocalRefreshSignal((s) => s + 1);
        return next;
      });
    }, []);

    useEffect(() => {
      if (!isOpen) return;
      const raf = window.requestAnimationFrame(() => panelRef.current?.focus());
      return () => window.cancelAnimationFrame(raf);
    }, [isOpen]);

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
      setReadIds((prev) => appendReadNotificationIds(currentUser?.id, prev, ids));
    }, [allItemsSorted, currentUser?.id]);

    const handleItemClick = useCallback(
      (item: NotificationItem) => {
        setReadIds((prev) => appendReadNotificationIds(currentUser?.id, prev, [item.id]));
        setIsOpen(false);
        navigate(item.navigateTo);
      },
      [currentUser?.id, navigate]
    );

    const activeSnapshot = useMemo(
      () => sourceSnapshots.find((s) => s.source.id === activeTab) ?? null,
      [sourceSnapshots, activeTab]
    );

    const displayedItems = useMemo(() => {
      if (activeTab === 'all') return allItemsSorted;
      if (!activeSnapshot) return [];
      return activeSnapshot.result.items.slice().sort(sortNewestFirst);
    }, [activeTab, activeSnapshot, allItemsSorted]);

    const tabErrors = useMemo(() => {
      if (activeTab === 'all') {
        return sourceSnapshots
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
    }, [activeTab, activeSnapshot, sourceSnapshots]);

    const isTabLoading =
      activeTab === 'all'
        ? anyInitialLoading
        : Boolean(activeSnapshot?.result.isLoading && displayedItems.length === 0);

    const isTabUnavailable =
      activeTab !== 'all' && Boolean(activeSnapshot?.result.isUnavailable);

    const footerLink = activeTab !== 'all' ? activeSnapshot?.result.footerLink ?? null : null;

    const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);
    const triggerAriaLabel =
      unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications';

    return (
      <div ref={containerRef} className="cp-notif-root">
        {sources.map((source) => (
          <NotificationSourceRunner
            key={source.id}
            source={source}
            ctx={sourceCtx}
            refreshSignal={combinedRefreshSignal}
            onSnapshot={handleSnapshot}
            onUnmount={handleUnmountSource}
          />
        ))}

        <button
          ref={triggerRef}
          type="button"
          className={`cp-topbar-glass-btn cp-notif-trigger${isOpen ? ' is-open' : ''}`}
          onClick={togglePanel}
          aria-label={triggerAriaLabel}
          title={triggerAriaLabel}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          aria-controls="cp-notifications-panel"
        >
          <span
            className={`cp-notif-bell-icon${isAnimatingNew ? ' is-shaking' : ''}`}
            aria-hidden="true"
          >
            <Bell size={18} />
          </span>

          {unreadCount > 0 && (
            <span
              className={`cp-notif-badge cp-notif-num${isAnimatingNew ? ' is-popping' : ''}`}
              aria-live="polite"
              aria-atomic="true"
            >
              {badgeText}
            </span>
          )}
        </button>

        {isOpen && (
          <div
            ref={panelRef}
            id="cp-notifications-panel"
            role="dialog"
            aria-label="Notifications"
            aria-modal="false"
            tabIndex={-1}
            className="cp-notif-panel"
          >
            <section className="cp-notif-header" aria-label="Notification controls">
              <div className="cp-notif-header-left">
                <h2 className="cp-notif-title">Notifications</h2>
                <span className="cp-notif-unread-pill cp-notif-num">{unreadCount} unread</span>
              </div>

              <button
                type="button"
                className="cp-notif-mark-all"
                onClick={handleMarkAllRead}
                disabled={unreadCount === 0}
              >
                <CheckCheck size={14} aria-hidden="true" />
                <span>Mark all as read</span>
              </button>
            </section>

            <nav className="cp-notif-tabs" role="tablist" aria-label="Notification categories">
              <button
                type="button"
                role="tab"
                id="cp-notif-tab-all"
                aria-selected={activeTab === 'all'}
                aria-controls="cp-notif-tabpanel"
                className={`cp-notif-tab${activeTab === 'all' ? ' is-active' : ''}`}
                onClick={() => setActiveTab('all')}
              >
                <span>All</span>
                <span className="cp-notif-tab-count cp-notif-num">{totalCountAll}</span>
              </button>

              {sourceSnapshots.map((snap) => {
                const count = snap.result.totalCount ?? snap.result.items.length;
                const selected = activeTab === snap.source.id;
                return (
                  <button
                    key={snap.source.id}
                    type="button"
                    role="tab"
                    id={`cp-notif-tab-${snap.source.id}`}
                    aria-selected={selected}
                    aria-controls="cp-notif-tabpanel"
                    className={`cp-notif-tab${selected ? ' is-active' : ''}`}
                    onClick={() => setActiveTab(snap.source.id)}
                  >
                    <span>{snap.source.tabLabel}</span>
                    <span className="cp-notif-tab-count cp-notif-num">
                      {snap.result.isUnavailable ? '—' : count}
                    </span>
                  </button>
                );
              })}
            </nav>

            <section
              id="cp-notif-tabpanel"
              role="tabpanel"
              aria-labelledby={
                activeTab === 'all' ? 'cp-notif-tab-all' : `cp-notif-tab-${activeTab}`
              }
              className="cp-notif-body"
            >
              {tabErrors.map((err) => (
                <div key={err.id} className="cp-notif-error-row" role="alert">
                  <AlertCircle size={15} className="cp-notif-error-icon" aria-hidden="true" />
                  <div className="cp-notif-error-copy">
                    <strong className="cp-notif-error-source">{err.label}:</strong>{' '}
                    <span className="cp-notif-error-text">{err.message}</span>
                  </div>
                  <button
                    type="button"
                    className="cp-notif-retry-btn"
                    onClick={err.retry}
                  >
                    <RefreshCw size={12} aria-hidden="true" />
                    <span>Retry</span>
                  </button>
                </div>
              ))}

              {isTabUnavailable ? (
                <div className="cp-notif-empty">
                  <div className="cp-notif-empty-icon" aria-hidden="true">
                    <Inbox size={20} />
                  </div>
                  <p className="cp-notif-empty-title">Not available yet</p>
                  <p className="cp-notif-empty-sub">
                    {activeSnapshot?.source.emptyDescription}
                  </p>
                </div>
              ) : isTabLoading ? (
                <div className="cp-notif-skeletons" aria-label="Loading notifications">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="cp-notif-skel-row">
                      <div className="cp-notif-skel" style={{ width: '32px', height: '32px', borderRadius: '8px', flexShrink: 0 }} />
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        <div className="cp-notif-skel" style={{ width: '76%', height: '12px' }} />
                        <div className="cp-notif-skel" style={{ width: '54%', height: '10px' }} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : displayedItems.length === 0 ? (
                tabErrors.length === 0 && (
                  <div className="cp-notif-empty">
                    <div className="cp-notif-empty-icon" aria-hidden="true">
                      <Inbox size={20} />
                    </div>
                    <p className="cp-notif-empty-title">
                      {activeSnapshot ? activeSnapshot.source.emptyTitle : "You're all caught up"}
                    </p>
                    <p className="cp-notif-empty-sub">
                      {activeSnapshot
                        ? activeSnapshot.source.emptyDescription
                        : 'No new request updates or newly approved incidents.'}
                    </p>
                  </div>
                )
              ) : (
                <ul className="cp-notif-list">
                  {displayedItems.map((item) => {
                    const isUnread = !readIds.has(item.id);
                    return (
                      <li
                        key={item.id}
                        className={`cp-notif-item${item.isCritical ? ' is-critical' : ''}${
                          isUnread ? ' is-unread' : ' is-read'
                        }`}
                      >
                        <button
                          type="button"
                          className="cp-notif-item-btn"
                          onClick={() => handleItemClick(item)}
                        >
                          <span
                            className={`cp-notif-item-icon is-${item.severity}`}
                            aria-hidden="true"
                          >
                            {item.icon}
                          </span>

                          <span className="cp-notif-item-content">
                            <span className="cp-notif-item-top">
                              <span className="cp-notif-item-title">{item.title}</span>
                              <span
                                className="cp-notif-item-time cp-notif-num"
                                title={formatViewerLocalTooltip(item.timestamp)}
                              >
                                {formatCompactBranchTime(
                                  item.timestamp,
                                  item.branchTimeZone || getViewerTimeZone()
                                )}
                              </span>
                            </span>

                            {item.subtitle && (
                              <span className="cp-notif-item-sub">{item.subtitle}</span>
                            )}

                            {item.preview && (
                              <span className="cp-notif-item-preview">{item.preview}</span>
                            )}

                            {item.statusBadge && (
                              <span className="cp-notif-item-meta">
                                <span className={`cp-notif-status-tag is-${item.sourceId}`}>
                                  {item.statusBadge}
                                </span>
                              </span>
                            )}
                          </span>

                          {isUnread && (
                            <span
                              className="cp-notif-unread-dot"
                              title="Unread"
                              aria-label="Unread"
                            />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {footerLink && (
              <footer className="cp-notif-footer">
                <button
                  type="button"
                  className="cp-notif-footer-link"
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
  }
);

NotificationBell.displayName = 'NotificationBell';
