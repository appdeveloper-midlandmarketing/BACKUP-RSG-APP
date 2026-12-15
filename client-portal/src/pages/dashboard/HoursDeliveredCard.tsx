import React, { useState } from 'react';
import { ArrowRight, Clock, RefreshCw } from 'lucide-react';
import { useCountUp } from './useCountUp';
import type { TimeRangeFilter } from './dashboardTypes';

export interface HoursBarBucket {
  key: string;
  label: string;
  axisLabel?: string;
  tooltipTitle: string;
  approvedHours: number;
  pendingHours: number;
  totalHours: number;
  isToday: boolean;
}

export interface HoursDeliveredCardProps {
  isLoading: boolean;
  error?: string | null;
  onRetry: () => void;
  buckets: HoursBarBucket[];
  maxHours: number;
  approvedTotal: number;
  pendingTotal: number;
  monthTotalApproved: number;
  monthTotalPending: number;
  contractedHours?: number | null;
  timeRange: TimeRangeFilter;
  rangeLabel: string;
  branchId?: string;
  onNavigate: (path: string) => void;
}

export const HoursDeliveredCard: React.FC<HoursDeliveredCardProps> = React.memo(
  ({
    isLoading,
    error,
    onRetry,
    buckets,
    maxHours,
    approvedTotal,
    pendingTotal,
    monthTotalApproved,
    monthTotalPending,
    contractedHours = null,
    timeRange,
    rangeLabel,
    branchId,
    onNavigate,
  }) => {
    const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
    const animatedApproved = useCountUp(
      approvedTotal,
      !isLoading && !error,
      550,
      approvedTotal % 1 !== 0 ? 1 : 0
    );
    const isDense = buckets.length > 10;
    const hasAnyHours = approvedTotal > 0 || pendingTotal > 0;
    const branchQuery = branchId ? `?branch_id=${encodeURIComponent(branchId)}` : '';

    const subtitle =
      timeRange === 'today'
        ? 'Hourly delivery today (00:00–23:00)'
        : timeRange === '30d'
        ? 'Daily hours across the last 30 days'
        : 'Daily hours across the last 7 days';

    const chartSummary = `${approvedTotal.toFixed(1)} approved hours and ${pendingTotal.toFixed(
      1
    )} pending approval hours for ${rangeLabel}. Month total: ${monthTotalApproved.toFixed(
      1
    )} approved hours.`;

    return (
      <section
        className="cp-card cp-hours-card cp-enter"
        style={{ '--stagger': 6 } as React.CSSProperties}
        aria-label={`Hours Delivered (${rangeLabel})`}
      >
        <div className="cp-panel-header">
          <div className="cp-panel-heading-min">
            <div className="cp-panel-title-row">
              <h2 className="cp-section-title">Hours delivered</h2>
              <span className="cp-chip-neutral">{rangeLabel}</span>
            </div>
            <p className="cp-section-sub">{subtitle}</p>
          </div>

          <button
            type="button"
            className="cp-link-btn"
            onClick={() => onNavigate(`/attendance${branchQuery}`)}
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
          <div className="cp-hours-skel" aria-label="Loading hours delivered">
            <div className="cp-skel" style={{ width: '130px', height: '24px' }} />
            <div className="cp-bars-stage">
              {[38, 62, 54, 78, 66, 48, 42].map((h, i) => (
                <div key={i} className="cp-bar-col">
                  <div className="cp-skel" style={{ width: '20px', height: `${h}px` }} />
                  <div className="cp-skel" style={{ width: '18px', height: '10px' }} />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="cp-hours-body">
            {/* Summary Totals Header */}
            <div className="cp-hours-summary">
              <div className="cp-hours-metric">
                <span className="cp-hours-hero cp-num">{animatedApproved}h</span>
                <span className="cp-micro-label">Approved ({rangeLabel})</span>
              </div>
              <div className="cp-hours-meta-col">
                <div className="cp-hours-meta-row">
                  <span className="cp-hours-meta-lbl">This month</span>
                  <strong className="cp-num">{monthTotalApproved.toFixed(1)}h</strong>
                </div>
                {(pendingTotal > 0 || monthTotalPending > 0) && (
                  <div className="cp-hours-meta-row is-pending">
                    <span className="cp-hours-meta-lbl">Pending approval</span>
                    <strong className="cp-num">{pendingTotal.toFixed(1)}h</strong>
                  </div>
                )}
                {typeof contractedHours === 'number' && contractedHours > 0 && (
                  <div className="cp-hours-meta-row">
                    <span className="cp-hours-meta-lbl">Contracted</span>
                    <strong className="cp-num">{contractedHours.toFixed(1)}h</strong>
                  </div>
                )}
              </div>
            </div>

            {!hasAnyHours ? (
              <div className="cp-state-box is-compact">
                <div className="cp-empty-icon">
                  <Clock size={17} />
                </div>
                <p className="cp-state-text">No hours recorded in this period.</p>
              </div>
            ) : (
              <>
                <div className="cp-week-legend" aria-hidden="true">
                  <span className="cp-legend-tag">
                    <span
                      className="cp-legend-dot"
                      style={{ backgroundColor: 'var(--color-primary)' }}
                    />
                    Approved
                  </span>
                  <span className="cp-legend-tag">
                    <span
                      className="cp-legend-dot"
                      style={{
                        backgroundColor: 'var(--dash-pending-bar)',
                        border: '1px solid var(--dash-pending-bar-border)',
                      }}
                    />
                    Pending approval
                  </span>
                </div>

                <div
                  className={`cp-bars-stage is-sm${isDense ? ' is-dense' : ''}`}
                  role="img"
                  aria-label={`Hours delivered chart (${rangeLabel}). ${chartSummary}`}
                >
                  {buckets.map((b, idx) => {
                    const totalPct =
                      b.totalHours > 0
                        ? Math.max(12, Math.round((b.totalHours / maxHours) * 100))
                        : 6;
                    const approvedPct =
                      b.totalHours > 0 ? Math.round((b.approvedHours / b.totalHours) * 100) : 0;
                    const pendingPct = Math.max(0, 100 - approvedPct);
                    const showTip = hoveredIdx === idx;
                    const axisText = b.axisLabel !== undefined ? b.axisLabel : b.label;

                    return (
                      <button
                        key={b.key}
                        type="button"
                        className={`cp-bar-col${b.isToday ? ' is-today' : ''}${isDense ? ' is-dense' : ''}`}
                        onClick={() => onNavigate(`/attendance${branchQuery}`)}
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onMouseLeave={() => setHoveredIdx(null)}
                        onFocus={() => setHoveredIdx(idx)}
                        onBlur={() => setHoveredIdx(null)}
                        aria-label={`${b.tooltipTitle}: ${b.approvedHours.toFixed(
                          1
                        )}h approved, ${b.pendingHours.toFixed(1)}h pending approval`}
                      >
                        {showTip && (
                          <div className="cp-tooltip" role="tooltip">
                            <div>
                              <strong>{b.tooltipTitle}</strong>
                            </div>
                            <div>
                              Approved {b.approvedHours.toFixed(1)}h &bull; Pending{' '}
                              {b.pendingHours.toFixed(1)}h
                            </div>
                          </div>
                        )}

                        {!isDense && (
                          <span className="cp-bar-num cp-num">
                            {b.totalHours > 0 ? b.totalHours.toFixed(b.totalHours >= 10 ? 0 : 1) : 0}
                          </span>
                        )}

                        <div className="cp-bar-track is-sm">
                          <div
                            className="cp-bar-stack"
                            style={
                              {
                                height: `${totalPct}%`,
                                '--bar-idx': idx,
                              } as React.CSSProperties
                            }
                          >
                            {b.totalHours === 0 ? (
                              <div className="cp-bar-seg is-empty" style={{ height: '100%' }} />
                            ) : (
                              <>
                                {b.pendingHours > 0 && (
                                  <div
                                    className="cp-bar-seg"
                                    style={{
                                      height: `${pendingPct}%`,
                                      backgroundColor: 'var(--dash-pending-bar)',
                                    }}
                                  />
                                )}
                                {b.approvedHours > 0 && (
                                  <div
                                    className="cp-bar-seg"
                                    style={{
                                      height: `${approvedPct}%`,
                                      backgroundColor: 'var(--color-primary)',
                                    }}
                                  />
                                )}
                              </>
                            )}
                          </div>
                        </div>

                        <span className={`cp-bar-day${b.isToday ? ' is-today' : ''}`}>
                          {axisText || '\u00A0'}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="cp-chart-text-summary">{chartSummary}</p>
              </>
            )}
          </div>
        )}
      </section>
    );
  }
);

HoursDeliveredCard.displayName = 'HoursDeliveredCard';
