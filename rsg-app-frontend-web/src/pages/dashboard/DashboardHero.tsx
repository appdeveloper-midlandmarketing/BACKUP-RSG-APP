import React, { Suspense, lazy } from 'react';
import { CalendarDays, Cloud, MapPin, PlusCircle, RefreshCw } from 'lucide-react';
import { useSecondTick } from './clockStore';
import { WidgetErrorBoundary } from './WidgetErrorBoundary';

const LazyWeatherWidget = lazy(() => import('./WeatherWidget'));

const WeatherFallbackSkeleton: React.FC = () => (
  <div className="dash-weather-box" aria-hidden="true">
    <div className="dash-skel" style={{ width: '34px', height: '34px', borderRadius: '10px' }} />
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <div className="dash-skel" style={{ width: '88px', height: '14px' }} />
      <div className="dash-skel" style={{ width: '64px', height: '10px' }} />
    </div>
  </div>
);

/**
 * Isolated memoized clock & greeting block — ONLY this tiny subtree
 * updates each second via the shared singleton timer.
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

    const localTime = now.toLocaleTimeString([], {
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
      <div className="dash-hero-left">
        <div>
          <h1 className="dash-title">
            {greeting}, {adminFirstName}
          </h1>
          <p className="dash-subtitle">
            Operational Command Centre &bull; Real-time personnel and site safety.
          </p>
        </div>

        <div className="dash-clock-strip">
          <span className="dash-clock-date">{dateFormatted}</span>
          <span aria-hidden="true" style={{ color: 'var(--color-border-light)' }}>
            &bull;
          </span>
          <span className="dash-clock-pill" aria-label="Current local time">
            {localTime}
          </span>
          <span className="dash-clock-utc" aria-label="Current UTC time">
            ({utcTime})
          </span>
        </div>
      </div>
    );
  }
);

LiveGreetingAndClock.displayName = 'LiveGreetingAndClock';

interface DashboardHeroProps {
  adminFirstName: string;
  isRefreshing: boolean;
  onRefresh: () => void;
  onNavigate: (path: string) => void;
}

export const DashboardHero: React.FC<DashboardHeroProps> = React.memo(
  ({ adminFirstName, isRefreshing, onRefresh, onNavigate }) => {
    return (
      <section
        className="dash-card dash-card-hero dash-enter"
        style={{ '--stagger': 0 } as React.CSSProperties}
        aria-label="Welcome and Quick Actions"
      >
        <div className="dash-hero-grid">
          <LiveGreetingAndClock adminFirstName={adminFirstName} />

          <div className="dash-hero-right">
            <WidgetErrorBoundary
              fallback={
                <div className="dash-weather-box">
                  <div className="dash-weather-icon-tile">
                    <Cloud size={17} style={{ color: 'var(--color-text-muted)' }} />
                  </div>
                  <span className="dash-weather-desc">Weather unavailable</span>
                </div>
              }
            >
              <Suspense fallback={<WeatherFallbackSkeleton />}>
                <LazyWeatherWidget />
              </Suspense>
            </WidgetErrorBoundary>

            <div className="dash-actions">
              <button
                type="button"
                className="dash-action-btn dash-action-btn-icon"
                onClick={onRefresh}
                aria-label="Refresh dashboard data"
                title="Refresh live data"
              >
                <RefreshCw size={15} className={isRefreshing ? 'dash-spin' : undefined} />
              </button>
              <button
                type="button"
                className="dash-action-btn"
                onClick={() => onNavigate('/live-map')}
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
      </section>
    );
  }
);

DashboardHero.displayName = 'DashboardHero';
