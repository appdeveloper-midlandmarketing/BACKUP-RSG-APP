import React from 'react';
import { ArrowRight, PoundSterling, RefreshCw } from 'lucide-react';
import { formatPenceCurrency } from './dashboardTypes';

export interface LivePaySummaryData {
  currency: string;
  totalEarnedTodayPence: number;
  guardsEarningNow: number;
  completedTodayCount: number;
  waitingForClockOutCount: number;
  updateMode: 'HOURLY' | 'EVERY_MINUTE' | string;
  nextUpdateLocalTime: string | null;
}

interface LivePayCardProps {
  isLoading: boolean;
  error?: string | null;
  onRetry: () => void;
  data: LivePaySummaryData | null;
  onNavigate: (path: string) => void;
}

export const LivePayCard: React.FC<LivePayCardProps> = React.memo(
  ({ isLoading, error, onRetry, data, onNavigate }) => {
    const hasActivity =
      Boolean(data) &&
      (data!.totalEarnedTodayPence > 0 ||
        data!.guardsEarningNow > 0 ||
        data!.completedTodayCount > 0 ||
        data!.waitingForClockOutCount > 0);

    const guardsCount = data?.guardsEarningNow ?? 0;
    const scheduleText =
      data?.updateMode === 'EVERY_MINUTE' ? 'Updates every minute' : 'Updates hourly';
    const nextSuffix = data?.nextUpdateLocalTime
      ? ` • Next ${data.nextUpdateLocalTime}`
      : '';
    const subLine = `${guardsCount} ${guardsCount === 1 ? 'guard' : 'guards'} earning now • ${scheduleText}`;
    const fullTooltip = `${subLine}${nextSuffix}`;

    return (
      <section
        className="dash-card dash-livepay-card dash-enter"
        style={{ '--stagger': 4 } as React.CSSProperties}
        aria-label="Live pay today"
      >
        <div className="dash-panel-header">
          <div className="dash-panel-heading-min">
            <div className="dash-panel-title-row">
              <h2 className="dash-section-title">Live pay today</h2>
              {!isLoading && !error && data && (
                <span className="dash-live-chip-sm">
                  <span
                    className="dash-dot-core"
                    style={{ backgroundColor: 'var(--dash-red-accent)' }}
                  />
                  <span>LIVE</span>
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            className="dash-link-btn"
            onClick={() => onNavigate('/payroll/daily-pay')}
          >
            <span>Daily Pay</span>
            <ArrowRight size={13} />
          </button>
        </div>

        {error ? (
          <div className="dash-state-box" role="alert">
            <p className="dash-state-text" title={error}>
              {error}
            </p>
            <button type="button" className="dash-retry-btn" onClick={onRetry}>
              <RefreshCw size={13} />
              <span>Retry</span>
            </button>
          </div>
        ) : isLoading ? (
          <div className="dash-livepay-body" aria-label="Loading live pay">
            <div className="dash-skel" style={{ height: '42px', width: '65%', borderRadius: '10px' }} />
            <div className="dash-skel" style={{ height: '14px', width: '92%', borderRadius: '8px' }} />
          </div>
        ) : !hasActivity ? (
          <div className="dash-state-box is-compact">
            <div className="dash-empty-icon">
              <PoundSterling size={18} />
            </div>
            <p className="dash-state-text" title="No live shift earnings today.">
              No live shift earnings today.
            </p>
          </div>
        ) : (
          <div className="dash-livepay-body">
            <div className="dash-livepay-amount dash-num">
              {formatPenceCurrency(data?.totalEarnedTodayPence ?? 0, data?.currency || 'GBP')}
            </div>

            <div className="dash-livepay-subline dash-num" title={fullTooltip}>
              {subLine}
            </div>
          </div>
        )}
      </section>
    );
  }
);

LivePayCard.displayName = 'LivePayCard';
