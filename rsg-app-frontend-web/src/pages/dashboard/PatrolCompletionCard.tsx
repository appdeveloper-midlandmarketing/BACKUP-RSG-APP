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
  onNavigate: (path: string) => void;
}

const PatrolCompletionCard: React.FC<PatrolCompletionCardProps> = React.memo(
  ({ isLoading, error, onRetry, stats, rangeLabel, onNavigate }) => {
    const [hovered, setHovered] = useState(false);
    const animatedRate = useCountUp(stats.rate, !isLoading && !error && stats.hasData, 600);
    const radius = 40;
    const circumference = Number((2 * Math.PI * radius).toFixed(2));
    const targetOffset = Number((circumference - (stats.rate / 100) * circumference).toFixed(2));

    const ringStroke =
      stats.rate >= 85
        ? 'var(--color-success)'
        : stats.rate >= 65
        ? 'var(--color-warning)'
        : 'var(--dash-red-accent)';

    const summaryText = `Patrol completion ${stats.rate}% (${stats.completed} verified of ${stats.total} expected across ${stats.byBranch.length} branches)`;

    return (
      <section
        className="dash-card dash-bottom-card dash-enter"
        style={{ '--stagger': 7 } as React.CSSProperties}
        aria-label="Patrol Completion"
      >
        <div className="dash-panel-header">
          <div className="dash-panel-heading-min">
            <div className="dash-panel-title-row">
              <h2 className="dash-section-title">Patrol completion</h2>
              <span className="dash-chip-neutral">{rangeLabel}</span>
            </div>
            <p className="dash-section-sub">QR checkpoint scan compliance</p>
          </div>

          <button
            type="button"
            className="dash-link-btn"
            onClick={() => onNavigate('/patrol')}
          >
            <span>View details</span>
            <ArrowRight size={13} />
          </button>
        </div>

        {error ? (
          <div className="dash-state-box" role="alert">
            <p className="dash-state-text">{error}</p>
            <button type="button" className="dash-retry-btn" onClick={onRetry}>
              <RefreshCw size={13} />
              <span>Retry</span>
            </button>
          </div>
        ) : isLoading ? (
          <div className="dash-patrol-skel" aria-label="Loading patrol completion">
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              <div
                className="dash-skel"
                style={{ width: '104px', height: '104px', borderRadius: '50%' }}
              />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div className="dash-skel" style={{ width: '100%', height: '14px' }} />
                <div className="dash-skel" style={{ width: '84%', height: '14px' }} />
                <div className="dash-skel" style={{ width: '70%', height: '14px' }} />
              </div>
            </div>
          </div>
        ) : !stats.hasData ? (
          <div className="dash-state-box">
            <div className="dash-empty-icon">
              <QrCode size={18} />
            </div>
            <p className="dash-state-text" title="No patrol scans in this range.">
              No patrol scans in this range.
            </p>
          </div>
        ) : (
          <div className="dash-patrol-body">
            <div className="dash-patrol-top">
              <div
                className="dash-ring-box"
                tabIndex={0}
                role="img"
                aria-label={summaryText}
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                onFocus={() => setHovered(true)}
                onBlur={() => setHovered(false)}
              >
                {hovered && (
                  <div className="dash-tooltip" role="tooltip">
                    {stats.completed} verified / {stats.missed} missed ({stats.rate}%)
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
                    className="dash-ring-arc"
                    style={
                      {
                        '--ring-circ': circumference,
                        '--ring-target': targetOffset,
                      } as React.CSSProperties
                    }
                  />
                </svg>

                <div className="dash-donut-center">
                  <span className="dash-donut-pct dash-num">{animatedRate}%</span>
                  <span className="dash-micro-label" style={{ fontSize: '9.5px' }}>
                    Verified
                  </span>
                </div>
              </div>

              {/* Per-branch bars */}
              <div className="dash-branch-bars">
                {stats.byBranch.slice(0, 4).map((b) => (
                  <div key={b.branchId} className="dash-branch-bar-row">
                    <div className="dash-branch-bar-head">
                      <span className="dash-branch-bar-name" title={b.branchName}>
                        {b.branchName}
                      </span>
                      <span className="dash-branch-bar-pct dash-num">{b.rate}%</span>
                    </div>
                    <div className="dash-mini-track">
                      <div
                        className="dash-mini-fill"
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

            {/* Latest missed checkpoints */}
            <div className="dash-missed-section">
              <div className="dash-micro-label">Latest missed checkpoints</div>
              {stats.latestMissed.length === 0 ? (
                <div className="dash-missed-clear">
                  No missed checkpoints or patrol anomalies.
                </div>
              ) : (
                <div className="dash-missed-list">
                  {stats.latestMissed.slice(0, 2).map((m) => {
                    const metaText = `${m.branchName} • ${formatTimeAgo(m.createdAt)}`;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        className="dash-missed-row"
                        onClick={() => onNavigate('/patrol')}
                      >
                        <span className="dash-missed-label" title={m.label}>
                          {m.label}
                        </span>
                        <span className="dash-missed-meta dash-num" title={metaText}>
                          {metaText}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    );
  }
);

PatrolCompletionCard.displayName = 'PatrolCompletionCard';

export default PatrolCompletionCard;
