import React, { Suspense, lazy } from 'react';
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
    <div className="dash-skel" style={{ width: '32px', height: '32px', borderRadius: '10px' }} />
    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
      <div className="dash-skel" style={{ width: '82px', height: '13px' }} />
      <div className="dash-skel" style={{ width: '60px', height: '10px' }} />
    </div>
  </div>
);

/**
 * Isolated 1-second clock & greeting subtree so only these text nodes re-render
 * each second while the rest of the Dashboard stays completely idle.
 */
const LiveGreetingAndClock: React.FC<{ adminFirstName: string }> = React.memo(
  ({ adminFirstName }) => {
    const nowMs = useSecondTick();
    const now = new Date(nowMs);
    const hour = now.getHours();
    const greeting =
      hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

    const dateFormatted = now.toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });

    const localTime = now.toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });

    const hh = String(now.getUTCHours()).padStart(2, '0');
    const mm = String(now.getUTCMinutes()).padStart(2, '0');
    const ss = String(now.getUTCSeconds()).padStart(2, '0');
    const utcTime = `${hh}:${mm}:${ss} UTC`;

    return (
      <div className="dash-topbar-identity">
        <div className="dash-topbar-greet-block">
          <h1 className="dash-title">
            {greeting}, {adminFirstName}
          </h1>
          <div className="dash-clock-meta">
            <span>{dateFormatted}</span>
            <span aria-hidden="true">&bull;</span>
            <span className="dash-num" aria-label="Current UTC time">
              {utcTime}
            </span>
          </div>
        </div>

        <div className="dash-big-clock dash-num" aria-label="Current local time">
          {localTime}
        </div>
      </div>
    );
  }
);

LiveGreetingAndClock.displayName = 'LiveGreetingAndClock';

interface DashboardTopBarProps {
  adminFirstName: string;
  firstBranch: DashboardBranchOption | null;
  clients: DashboardClientOption[];
  branches: DashboardBranchOption[];
  filters: DashboardFilters;
  onChangeFilters: (next: Partial<DashboardFilters>) => void;
  lastUpdatedAt: number;
  isRefreshing: boolean;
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
    onRefresh,
    onNavigate,
  }) => {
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
        <div className="dash-topbar-top">
          <LiveGreetingAndClock adminFirstName={adminFirstName} />

          <div className="dash-topbar-right">
            <WidgetErrorBoundary
              fallback={
                <div className="dash-weather-box" role="status">
                  <div className="dash-weather-icon-tile">
                    <Cloud size={16} style={{ color: 'var(--dash-text-muted)' }} />
                  </div>
                  <span className="dash-weather-desc">Weather unavailable</span>
                </div>
              }
            >
              <Suspense fallback={<WeatherFallbackSkeleton />}>
                <LazyWeatherWidget firstBranch={firstBranch} />
              </Suspense>
            </WidgetErrorBoundary>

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
        </div>

        <div className="dash-topbar-controls">
          <div className="dash-filters-group">
            <label className="dash-filter-field">
              <span className="dash-filter-label">Client</span>
              <select
                className="dash-select"
                aria-label="Filter dashboard by client"
                value={filters.clientId}
                onChange={(e) => {
                  const nextClientId = e.target.value;
                  const nextBranchStillValid =
                    !nextClientId ||
                    branches.some(
                      (b) =>
                        b.id === filters.branchId &&
                        (b.client_id ?? b.client?.id) === nextClientId
                    );
                  onChangeFilters({
                    clientId: nextClientId,
                    branchId: nextBranchStillValid ? filters.branchId : '',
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

            <div className="dash-range-group" role="group" aria-label="Time range filter">
              {TIME_RANGES.map((tr) => {
                const active = filters.timeRange === tr.value;
                return (
                  <button
                    key={tr.value}
                    type="button"
                    aria-pressed={active}
                    className={`dash-range-btn${active ? ' is-active' : ''}`}
                    onClick={() => onChangeFilters({ timeRange: tr.value })}
                  >
                    {tr.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="dash-live-status">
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
              aria-label="Refresh dashboard data"
              title="Refresh live data"
            >
              <RefreshCw size={14} className={isRefreshing ? 'dash-spin' : undefined} />
            </button>
          </div>
        </div>
      </header>
    );
  }
);

DashboardTopBar.displayName = 'DashboardTopBar';
