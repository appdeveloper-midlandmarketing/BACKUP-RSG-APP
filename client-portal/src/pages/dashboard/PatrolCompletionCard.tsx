import React, { useState } from 'react';
import { ArrowRight, QrCode, RefreshCw } from 'lucide-react';
import { useCountUp } from './useCountUp';
import { formatTimeAgo } from './dashboardTypes';

export interface PatrolBranchBreakdown {
  branchId: string;
  branchName: string;
  completed: number;
  missed: number;
  rate: number;
}

export interface MissedCheckpointItem {
  id: string;
  label: string;
  branchName: string;
  createdAt: string;
}

export interface PatrolCompletionStats {
  completed: number;
  missed: number;
  total: number;
  rate: number;
  hasData: boolean;
  byBranch: PatrolBranchBreakdown[];
  latestMissed: MissedCheckpointItem[];
}

export interface PatrolCompletionCardProps {
  isLoading: boolean;
  error?: string | null;
  onRetry: () => void;
  stats: PatrolCompletionStats;
  rangeLabel: string;
  branchId?: string;
  onNavigate: (path: string) => void;
}

const PatrolCompletionCard: React.FC<PatrolCompletionCardProps> = React.memo(
  ({ isLoading, error, onRetry, stats, rangeLabel, branchId, onNavigate }) => {
    const [hovered, setHovered] = useState(false);
    const animatedRate = useCountUp(stats.rate, !isLoading && !error && stats.hasData, 600);
    const radius = 40;
    const circumference = Number((2 * Math.PI * radius).toFixed(2));
    const targetOffset = Number((circumference - (stats.rate / 100) * circumference).toFixed(2));
    const branchQuery = branchId ? `?branch_id=${encodeURIComponent(branchId)}` : '';

    const ringStroke =
      stats.rate >= 85
        ? 'var(--color-success)'
        : stats.rate >= 65
        ? 'var(--color-warning)'
        : 'var(--dash-red-accent)';

    const summaryText = `Patrol completion ${stats.rate}% (${stats.completed} verified of ${stats.total} scans across ${stats.byBranch.length} sites)`;

    return (
      <section
        className="cp-card cp-bottom-card cp-enter"
        style={{ '--stagger': 8 } as React.CSSProperties}
        aria-label="Patrol Completion"
      >
        <div className="cp-panel-header">
          <div className="cp-panel-heading-min">
            <div className="cp-panel-title-row">
              <h2 className="cp-section-title">Patrol completion</h2>
              <span className="cp-chip-neutral">{rangeLabel}</span>
            </div>
            <p className="cp-section-sub">A QR scan confirms the scan, not all conditions</p>
          </div>

          <button
            type="button"
            className="cp-link-btn"
            onClick={() => onNavigate(`/patrols${branchQuery}`)}
          >
            <span>View details</span>
            <ArrowRight size={13} />
          </button>
        </div>

        {error ? (
          <div className="cp-state-box" role="alert">
            <p className="cp-state-text" title={error}>
              {error}
            </p>
            <button type="button" className="cp-retry-btn" onClick={onRetry}>
              <RefreshCw size={13} />
              <span>Retry</span>
            </button>
          </div>
        ) : isLoading ? (
          <div className="cp-patrol-skel" aria-label="Loading patrol completion">
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              <div
                className="cp-skel"
                style={{ width: '104px', height: '104px', borderRadius: '50%' }}
              />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div className="cp-skel" style={{ width: '100%', height: '14px' }} />
                <div className="cp-skel" style={{ width: '84%', height: '14px' }} />
                <div className="cp-skel" style={{ width: '70%', height: '14px' }} />
              </div>
            </div>
          </div>
        ) : !stats.hasData ? (
          <div className="cp-state-box">
            <div className="cp-empty-icon">
              <QrCode size={18} />
            </div>
            <p className="cp-state-text">No patrol scans recorded in this range.</p>
          </div>
        ) : (
          <div className="cp-patrol-body">
            <div className="cp-patrol-top">
              <div
                className="cp-ring-box"
                tabIndex={0}
                role="img"
                aria-label={summaryText}
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                onFocus={() => setHovered(true)}
                onBlur={() => setHovered(false)}
              >
                {hovered && (
                  <div className="cp-tooltip" role="tooltip">
                    {stats.completed} verified / {stats.missed} unverified ({stats.rate}%)
                  </div>
                )}

                <svg width="104" height="104" viewBox="0 0 104 104" aria-hidden="true">
                  <circle
                    cx="52"
                    cy="52"
                    r={radius}
                    fill="transparent"
                    stroke="var(--dash-track)"
                    strokeWidth="9"
                  />
                  <circle
                    cx="52"
                    cy="52"
                    r={radius}
                    fill="transparent"
                    stroke={ringStroke}
                    strokeWidth="9"
                    strokeDasharray={circumference}
                    strokeDashoffset={targetOffset}
                    strokeLinecap="round"
                    transform="rotate(-90 52 52)"
                    className="cp-ring-arc"
                    style={
                      {
                        '--ring-circ': circumference,
                        '--ring-target': targetOffset,
                      } as React.CSSProperties
                    }
                  />
                </svg>

                <div className="cp-donut-center">
                  <span className="cp-donut-pct cp-num">{animatedRate}%</span>
                  <span className="cp-micro-label" style={{ fontSize: '9.5px' }}>
                    Verified
                  </span>
                </div>
              </div>

              <div className="cp-branch-bars">
                {stats.byBranch.slice(0, 4).map((b) => (
                  <div key={b.branchId} className="cp-branch-bar-row">
                    <div className="cp-branch-bar-head">
                      <span className="cp-branch-bar-name" title={b.branchName}>
                        {b.branchName}
                      </span>
                      <span className="cp-branch-bar-pct cp-num">{b.rate}%</span>
                    </div>
                    <div className="cp-mini-track">
                      <div
                        className="cp-mini-fill"
                        style={{
                          width: `${b.rate}%`,
                          backgroundColor:
                            b.rate >= 85
                              ? 'var(--color-success)'
                              : b.rate >= 65
                              ? 'var(--color-warning)'
                              : 'var(--dash-red-accent)',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="cp-missed-section">
              <div className="cp-micro-label">Latest missed checkpoints</div>
              {stats.latestMissed.length === 0 ? (
                <div className="cp-missed-clear">
                  No missed checkpoints or patrol anomalies in this period.
                </div>
              ) : (
                <div className="cp-missed-list">
                  {stats.latestMissed.slice(0, 2).map((m) => {
                    const metaText = `${m.branchName} • ${formatTimeAgo(m.createdAt)}`;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        className="cp-missed-row"
                        onClick={() => onNavigate(`/patrols${branchQuery}`)}
                      >
                        <span className="cp-missed-label" title={m.label}>
                          {m.label}
                        </span>
                        <span className="cp-missed-meta cp-num" title={metaText}>
                          {metaText}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <p className="cp-chart-text-summary">{summaryText}</p>
          </div>
        )}
      </section>
    );
  }
);

PatrolCompletionCard.displayName = 'PatrolCompletionCard';

export default PatrolCompletionCard;
