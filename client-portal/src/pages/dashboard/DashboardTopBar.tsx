import React, { Suspense, lazy, useCallback, useState } from 'react';
import {
  Cloud,
  FileText,
  MessageSquarePlus,
  RefreshCw,
} from 'lucide-react';
import type { ClientBranchItem, ClientUser } from '../../types';
import { useSecondTick } from './clockStore';
import {
  getClientGreetingFirstName,
  type DashboardFilters,
  type TimeRangeFilter,
} from './dashboardTypes';
import { WidgetErrorBoundary } from './WidgetErrorBoundary';
import { WeatherWidgetSkeleton } from './WeatherWidget';

const LazyWeatherWidget = lazy(() => import('./WeatherWidget'));

function getBrowserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function formatShortZoneLabel(date: Date, timeZone: string): string {
  if (timeZone === 'Asia/Kolkata' || timeZone === 'Asia/Calcutta') {
    return 'IST';
  }
  if (timeZone === 'Europe/London') {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone,
        timeZoneName: 'short',
      }).formatToParts(date);
      const val = parts.find((p) => p.type === 'timeZoneName')?.value?.trim() || '';
      if (val === 'BST' || val === 'GMT+1' || val === 'UTC+1') return 'BST';
      return 'GMT';
    } catch {
      return 'GMT';
    }
  }
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      timeZoneName: 'longOffset',
    }).formatToParts(date);
    const offsetVal = parts.find((p) => p.type === 'timeZoneName')?.value?.trim() || '';
    if (offsetVal === 'GMT' || offsetVal === 'UTC') return 'GMT+00:00';
    if (offsetVal.startsWith('GMT+') || offsetVal.startsWith('GMT-')) return offsetVal;
    if (offsetVal.startsWith('UTC+') || offsetVal.startsWith('UTC-')) {
      return `GMT${offsetVal.slice(3)}`;
    }
  } catch {
    // Fallback below
  }
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const absMin = Math.abs(offsetMin);
  return `GMT${sign}${String(Math.floor(absMin / 60)).padStart(2, '0')}:${String(absMin % 60).padStart(2, '0')}`;
}

function formatZonedParts(
  date: Date,
  timeZone: string
): { hour: number; timeStr: string; dateStr: string } {
  try {
    const hourParts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const parsedHour = Number(hourParts.find((p) => p.type === 'hour')?.value);
    const hour = Number.isFinite(parsedHour) ? parsedHour % 24 : date.getHours();

    const timeStr = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).format(date);

    const dateStr = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(date);

    return { hour, timeStr, dateStr };
  } catch {
    return {
      hour: date.getHours(),
      timeStr: date.toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }),
      dateStr: date.toLocaleDateString('en-GB', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    };
  }
}

/**
 * Isolated memoized 1-second clock & greeting subtree so only these nodes update per second.
 */
const LiveGreetingAndClock: React.FC<{
  contactFirstName: string | null;
  timeZone: string | null;
}> = React.memo(({ contactFirstName, timeZone }) => {
  const nowMs = useSecondTick();
  const now = new Date(nowMs);
  const effectiveTimeZone = timeZone || getBrowserTimeZone();

  const { hour, timeStr, dateStr } = formatZonedParts(now, effectiveTimeZone);
  const greeting =
    hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const tzLabel = formatShortZoneLabel(now, effectiveTimeZone);

  const hh = String(now.getUTCHours()).padStart(2, '0');
  const mm = String(now.getUTCMinutes()).padStart(2, '0');
  const ss = String(now.getUTCSeconds()).padStart(2, '0');
  const utcTime = `${hh}:${mm}:${ss} UTC`;

  const greetingText = contactFirstName ? `${greeting}, ${contactFirstName}` : greeting;

  return (
    <>
      <div className="cp-topbar-greet-block">
        <h1 className="cp-title cp-ellipsis" title={greetingText}>
          {greetingText}
        </h1>
        <div className="cp-clock-meta">
          <span className="cp-ellipsis">{dateStr}</span>
          <span className="cp-utc-sub cp-num" aria-label="Current UTC time">
            {utcTime}
          </span>
        </div>
      </div>

      <div
        className="cp-big-clock cp-num"
        aria-label={`Current time ${timeStr} ${tzLabel}`}
        title={`Time zone: ${effectiveTimeZone}`}
      >
        <span>{timeStr}</span>
        <span className="cp-clock-tz">{tzLabel}</span>
      </div>
    </>
  );
});

LiveGreetingAndClock.displayName = 'LiveGreetingAndClock';

export interface DashboardTopBarProps {
  client: ClientUser | null;
  branches: ClientBranchItem[];
  filters: DashboardFilters;
  onChangeFilters: (next: Partial<DashboardFilters>) => void;
  lastUpdatedAt: number;
  isRefreshing: boolean;
  isManualRefreshing: boolean;
  refreshToast: string | null;
  onRefresh: () => void;
  onNavigate: (path: string) => void;
  onOpenNewRequest: () => void;
}

const TIME_RANGES: Array<{ value: TimeRangeFilter; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
];

export const DashboardTopBar: React.FC<DashboardTopBarProps> = React.memo(
  ({
    client,
    branches,
    filters,
    onChangeFilters,
    lastUpdatedAt,
    isRefreshing,
    isManualRefreshing,
    refreshToast,
    onRefresh,
    onNavigate,
    onOpenNewRequest,
  }) => {
    const [weatherTimeZone, setWeatherTimeZone] = useState<string | null>(null);

    const handleTimeZoneChange = useCallback((nextTz: string | null) => {
      setWeatherTimeZone((prev) => (prev === nextTz ? prev : nextTz));
    }, []);

    const contactFirstName = getClientGreetingFirstName(client?.contact_name);
    const firstBranch = branches[0] ?? null;

    const updatedTimeStr = lastUpdatedAt
      ? new Date(lastUpdatedAt).toLocaleTimeString('en-GB', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        })
      : '--:--:--';

    return (
      <header
        className="cp-card cp-topbar cp-enter"
        style={{ '--stagger': 0 } as React.CSSProperties}
        aria-label="Client Portal Dashboard Controls"
      >
        {/* Row 1 (72px): Greeting + Date/UTC | Clock | Weather | Spacer | Actions */}
        <div className="cp-topbar-top">
          <LiveGreetingAndClock
            contactFirstName={contactFirstName}
            timeZone={weatherTimeZone}
          />

          <div className="cp-topbar-weather-slot">
            <WidgetErrorBoundary
              fallback={
                <div className="cp-weather-box" role="status">
                  <div className="cp-weather-icon-tile">
                    <Cloud size={17} style={{ color: 'var(--dash-text-muted)' }} />
                  </div>
                  <div className="cp-weather-info">
                    <span className="cp-weather-desc">Weather unavailable</span>
                  </div>
                </div>
              }
            >
              <Suspense fallback={<WeatherWidgetSkeleton />}>
                <LazyWeatherWidget
                  firstBranch={firstBranch}
                  onTimeZoneChange={handleTimeZoneChange}
                />
              </Suspense>
            </WidgetErrorBoundary>
          </div>

          <div className="cp-topbar-spacer" aria-hidden="true" />

          <div className="cp-actions">
            <button
              type="button"
              className="cp-action-btn"
              onClick={() => onNavigate('/reports')}
            >
              <FileText size={15} />
              <span>Reports</span>
            </button>
            <button
              type="button"
              className="cp-action-btn cp-action-btn-primary"
              onClick={onOpenNewRequest}
            >
              <MessageSquarePlus size={15} />
              <span>New request</span>
            </button>
          </div>
        </div>

        <div className="cp-topbar-divider" aria-hidden="true" />

        {/* Row 2 (48px): Branch select | Time range segmented | Spacer | Live pill + Refresh */}
        <div className="cp-topbar-controls">
          <div className="cp-filters-group">
            <label className="cp-filter-field">
              <span className="cp-filter-label">Branch</span>
              <select
                className="cp-select"
                aria-label="Filter dashboard by branch"
                value={filters.branchId}
                onChange={(e) => onChangeFilters({ branchId: e.target.value })}
              >
                <option value="">All branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>

            <div
              className="cp-range-group"
              role="group"
              aria-label="Time range filter"
              title="Period for history widgets. Live widgets always show now."
            >
              {TIME_RANGES.map((tr) => {
                const active = filters.timeRange === tr.value;
                return (
                  <button
                    key={tr.value}
                    type="button"
                    aria-pressed={active}
                    className={`cp-range-btn${active ? ' is-active' : ''}`}
                    onClick={() => onChangeFilters({ timeRange: tr.value })}
                  >
                    {tr.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="cp-topbar-spacer" aria-hidden="true" />

          <div className="cp-live-status">
            {refreshToast && (
              <span className="cp-refresh-toast cp-num" role="status" aria-live="polite">
                {refreshToast}
              </span>
            )}

            <span className="cp-live-pill">
              <span className="cp-dot-wrap" aria-hidden="true">
                <span className="cp-dot-ping" style={{ backgroundColor: 'var(--color-success)' }} />
                <span className="cp-dot-core" style={{ backgroundColor: 'var(--color-success)' }} />
              </span>
              <span className="cp-num">Live, updated {updatedTimeStr}</span>
            </span>

            <button
              type="button"
              className="cp-icon-refresh"
              onClick={onRefresh}
              disabled={isManualRefreshing}
              aria-busy={isManualRefreshing}
              aria-label={isManualRefreshing ? 'Refreshing dashboard data' : 'Refresh dashboard data'}
              title="Refresh all widgets, globe data, and weather"
            >
              <RefreshCw
                size={14}
                className={isManualRefreshing || isRefreshing ? 'cp-spin' : undefined}
              />
            </button>
          </div>
        </div>
      </header>
    );
  }
);

DashboardTopBar.displayName = 'DashboardTopBar';
