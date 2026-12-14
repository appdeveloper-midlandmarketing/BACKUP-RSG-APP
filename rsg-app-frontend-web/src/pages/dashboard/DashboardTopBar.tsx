import React, { Suspense, lazy, useCallback, useState } from 'react';
import { CalendarDays, Cloud, MapPin, PlusCircle, RefreshCw } from 'lucide-react';
import { useSecondTick } from './clockStore';
import { WidgetErrorBoundary } from './WidgetErrorBoundary';
import type {
  DashboardBranchOption,
  DashboardClientOption,
  DashboardFilters,
  TimeRangeFilter,
} from './dashboardTypes';

const LazyWeatherWidget = lazy(() => import('./WeatherWidget'));

const WeatherFallbackSkeleton: React.FC = () => (
  <div className="dash-weather-box" aria-hidden="true">
    <div className="dash-skel" style={{ width: '36px', height: '36px', borderRadius: '10px', flexShrink: 0 }} />
    <div className="dash-skel" style={{ width: '40px', height: '20px', flexShrink: 0 }} />
    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', flex: 1, minWidth: 0 }}>
      <div className="dash-skel" style={{ width: '78px', height: '11px' }} />
      <div className="dash-skel" style={{ width: '108px', height: '10px' }} />
    </div>
  </div>
);

function getBrowserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/**
 * Formats short zone label for the chosen IANA time zone:
 * - Asia/Kolkata -> IST
 * - Europe/London -> GMT or BST
 * - Otherwise -> GMT±hh:mm
 */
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
    // Fall back to numeric local offset
  }

  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const absMin = Math.abs(offsetMin);
  const oh = String(Math.floor(absMin / 60)).padStart(2, '0');
  const om = String(absMin % 60).padStart(2, '0');
  return `GMT${sign}${oh}:${om}`;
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
      weekday: 'long',
      day: 'numeric',
      month: 'long',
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
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
    };
  }
}

/**
 * Isolated 1-second clock & greeting subtree so only these text nodes re-render
 * each second while the rest of the Dashboard stays completely idle.
 */
const LiveGreetingAndClock: React.FC<{
  adminFirstName: string | null;
  timeZone: string | null;
}> = React.memo(({ adminFirstName, timeZone }) => {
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

  return (
    <>
      <div className="dash-topbar-greet-block">
        <h1 className="dash-title">
          {adminFirstName ? `${greeting}, ${adminFirstName}` : greeting}
        </h1>
        <div className="dash-clock-meta">
          <span>{dateStr}</span>
          <span aria-hidden="true">&bull;</span>
          <span className="dash-num" aria-label="Current UTC time">
            {utcTime}
          </span>
        </div>
      </div>

      <div
        className="dash-big-clock dash-num"
        aria-label={`Current time ${timeStr} ${tzLabel}`}
        title={`Time zone: ${effectiveTimeZone}`}
      >
        <span>{timeStr}</span>
        <span className="dash-clock-tz">{tzLabel}</span>
      </div>
    </>
  );
});

LiveGreetingAndClock.displayName = 'LiveGreetingAndClock';

interface DashboardTopBarProps {
  adminFirstName: string | null;
  firstBranch: DashboardBranchOption | null;
  clients: DashboardClientOption[];
  branches: DashboardBranchOption[];
  filters: DashboardFilters;
  onChangeFilters: (next: Partial<DashboardFilters>) => void;
  lastUpdatedAt: number;
  isRefreshing: boolean;
  isManualRefreshing: boolean;
  refreshToast?: string | null;
  onRefresh: () => void;
  onNavigate: (path: string) => void;
}

const TIME_RANGES: Array<{ value: TimeRangeFilter; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
];

export const DashboardTopBar: React.FC<DashboardTopBarProps> = React.memo(
  ({
    adminFirstName,
    firstBranch,
    clients,
    branches,
    filters,
    onChangeFilters,
    lastUpdatedAt,
    isRefreshing,
    isManualRefreshing,
    refreshToast,
    onRefresh,
    onNavigate,
  }) => {
    const [weatherTimeZone, setWeatherTimeZone] = useState<string | null>(null);

    const handleTimeZoneChange = useCallback((nextTz: string | null) => {
      setWeatherTimeZone((prev) => (prev === nextTz ? prev : nextTz));
    }, []);

    const filteredBranches = filters.clientId
      ? branches.filter((b) => (b.client_id ?? b.client?.id) === filters.clientId)
      : branches;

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
        className="dash-card dash-topbar dash-enter"
        style={{ '--stagger': 0 } as React.CSSProperties}
        aria-label="Operations Command Top Bar"
      >
        {/* Row 1 (72px): Greeting | Clock | Weather | Spacer | Quick Buttons */}
        <div className="dash-topbar-top">
          <LiveGreetingAndClock
            adminFirstName={adminFirstName}
            timeZone={weatherTimeZone}
          />

          <div className="dash-topbar-weather-slot">
            <WidgetErrorBoundary
              fallback={
                <div className="dash-weather-box" role="status">
                  <div className="dash-weather-icon-tile">
                    <Cloud size={18} style={{ color: 'var(--dash-text-muted)' }} />
                  </div>
                  <div className="dash-weather-info">
                    <span className="dash-weather-desc">Weather unavailable</span>
                  </div>
                </div>
              }
            >
              <Suspense fallback={<WeatherFallbackSkeleton />}>
                <LazyWeatherWidget
                  firstBranch={firstBranch}
                  onTimeZoneChange={handleTimeZoneChange}
                />
              </Suspense>
            </WidgetErrorBoundary>
          </div>

          <div className="dash-topbar-spacer" aria-hidden="true" />

          <div className="dash-actions">
            <button
              type="button"
              className="dash-action-btn"
              onClick={() =>
                onNavigate(
                  filters.branchId
                    ? `/live-map?branch_id=${encodeURIComponent(filters.branchId)}`
                    : '/live-map'
                )
              }
            >
              <MapPin size={15} />
              <span>Live Map</span>
            </button>
            <button
              type="button"
              className="dash-action-btn"
              onClick={() => onNavigate('/shifts')}
            >
              <CalendarDays size={15} />
              <span>Assign Shift</span>
            </button>
            <button
              type="button"
              className="dash-action-btn dash-action-btn-primary"
              onClick={() => onNavigate('/attendance')}
            >
              <PlusCircle size={15} />
              <span>Manual Attendance</span>
            </button>
          </div>
        </div>

        <div className="dash-topbar-divider" aria-hidden="true" />

        {/* Row 2 (48px): Filters | Spacer | Live Status + Refresh */}
        <div className="dash-topbar-controls">
          <div className="dash-filters-group">
            <label className="dash-filter-field">
              <span className="dash-filter-label">Client</span>
              <select
                className="dash-select"
                aria-label="Filter dashboard by client"
                value={filters.clientId}
                onChange={(e) => {
                  onChangeFilters({
                    clientId: e.target.value,
                    branchId: '',
                  });
                }}
              >
                <option value="">All clients</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="dash-filter-field">
              <span className="dash-filter-label">Branch</span>
              <select
                className="dash-select"
                aria-label="Filter dashboard by branch"
                value={filters.branchId}
                onChange={(e) => onChangeFilters({ branchId: e.target.value })}
              >
                <option value="">All branches</option>
                {filteredBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>

            <div
              className="dash-range-group"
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
                    title="Period for history widgets. Live widgets always show now."
                    className={`dash-range-btn${active ? ' is-active' : ''}`}
                    onClick={() => onChangeFilters({ timeRange: tr.value })}
                  >
                    {tr.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="dash-topbar-spacer" aria-hidden="true" />

          <div className="dash-live-status">
            {refreshToast && (
              <span className="dash-refresh-toast dash-num" role="status" aria-live="polite">
                {refreshToast}
              </span>
            )}

            <span className="dash-live-pill">
              <span className="dash-dot-wrap" aria-hidden="true">
                <span
                  className="dash-dot-ping"
                  style={{ backgroundColor: 'var(--color-success)' }}
                />
                <span
                  className="dash-dot-core"
                  style={{ backgroundColor: 'var(--color-success)' }}
                />
              </span>
              <span className="dash-num">Live, updated {updatedTimeStr}</span>
            </span>

            <button
              type="button"
              className="dash-icon-refresh"
              onClick={onRefresh}
              disabled={isManualRefreshing}
              aria-busy={isManualRefreshing}
              aria-label={isManualRefreshing ? 'Refreshing dashboard data' : 'Refresh dashboard data'}
              title="Refresh all widgets, globe data, and weather"
            >
              <RefreshCw
                size={14}
                className={isManualRefreshing || isRefreshing ? 'dash-spin' : undefined}
              />
            </button>
          </div>
        </div>
      </header>
    );
  }
);

DashboardTopBar.displayName = 'DashboardTopBar';
