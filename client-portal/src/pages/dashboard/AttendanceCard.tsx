import React, { useState } from 'react';
import { ArrowRight, CalendarDays, RefreshCw } from 'lucide-react';
import { useCountUp } from './useCountUp';
import type { TimeRangeFilter } from './dashboardTypes';

export interface AttendanceDayBar {
  key: string;
  label: string;
  axisLabel?: string;
  dateStr: string;
  tooltipTitle?: string;
  onTimeCount: number;
  lateCount: number;
  absentCount: number;
  total: number;
  isToday: boolean;
}

export interface AttendanceCardProps {
  isLoading: boolean;
  error?: string | null;
  onRetry: () => void;
  days: AttendanceDayBar[];
  maxCount: number;
  totalCount: number;
  timeRange: TimeRangeFilter;
  rangeLabel: string;
  branchId?: string;
  onNavigate: (path: string) => void;
}

const AttendanceCard: React.FC<AttendanceCardProps> = React.memo(
  ({
    isLoading,
    error,
    onRetry,
    days,
    maxCount,
    totalCount,
    timeRange,
    rangeLabel,
    branchId,
    onNavigate,
  }) => {
    const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
    const animatedTotal = useCountUp(totalCount, !isLoading && !error, 550);
    const isDense = days.length > 10;
    const branchQuery = branchId ? `?branch_id=${encodeURIComponent(branchId)}` : '';

    const subtitle =
      timeRange === 'today'
        ? 'Hourly check-ins today (00:00–23:00)'
        : timeRange === '30d'
        ? 'Shift status across the last 30 days'
        : 'Shift status across the last 7 days';

    const summaryTotals = days.reduce(
      (acc, d) => {
        acc.onTime += d.onTimeCount;
        acc.late += d.lateCount;
        acc.absent += d.absentCount;
        return acc;
      },
      { onTime: 0, late: 0, absent: 0 }
    );

    const chartSummary = `${summaryTotals.onTime} on time, ${summaryTotals.late} late, ${summaryTotals.absent} absent (${rangeLabel}).`;

    return (
      <section
        className="cp-card cp-bottom-card cp-enter"
        style={{ '--stagger': 7 } as React.CSSProperties}
        aria-label={`Attendance (${rangeLabel})`}
      >
        <div className="cp-panel-header">
          <div className="cp-panel-heading-min">
            <div className="cp-panel-title-row">
              <h2 className="cp-section-title">Attendance</h2>
              <span className="cp-chip-neutral">{rangeLabel}</span>
              {!isLoading && !error && (
                <span className="cp-chip-neutral cp-num">{animatedTotal}</span>
              )}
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
          <div className="cp-week-skel" aria-label="Loading attendance chart">
            <div className="cp-bars-stage">
              {[42, 68, 56, 82, 70, 50, 38].map((h, i) => (
                <div key={i} className="cp-bar-col">
                  <div className="cp-skel" style={{ width: '22px', height: `${h}px` }} />
                  <div className="cp-skel" style={{ width: '20px', height: '10px' }} />
                </div>
              ))}
            </div>
          </div>
        ) : totalCount === 0 ? (
          <div className="cp-state-box">
            <div className="cp-empty-icon">
              <CalendarDays size={18} />
            </div>
            <p className="cp-state-text">No attendance records in this period.</p>
          </div>
        ) : (
          <div className="cp-week-body">
            <div className="cp-week-legend" aria-hidden="true">
              <span className="cp-legend-tag">
                <span className="cp-legend-dot" style={{ backgroundColor: 'var(--color-success)' }} />
                On time
              </span>
              <span className="cp-legend-tag">
                <span className="cp-legend-dot" style={{ backgroundColor: 'var(--color-warning)' }} />
                Late
              </span>
              <span className="cp-legend-tag">
                <span className="cp-legend-dot" style={{ backgroundColor: 'var(--dash-red-accent)' }} />
                Absent
              </span>
            </div>

            <div
              className={`cp-bars-stage${isDense ? ' is-dense' : ''}`}
              role="img"
              aria-label={`Attendance bar chart (${rangeLabel}). ${chartSummary}`}
            >
              {days.map((day, idx) => {
                const totalHeightPct =
                  day.total > 0 ? Math.max(14, Math.round((day.total / maxCount) * 100)) : 6;
                const onTimePct = day.total > 0 ? Math.round((day.onTimeCount / day.total) * 100) : 0;
                const latePct = day.total > 0 ? Math.round((day.lateCount / day.total) * 100) : 0;
                const absentPct = Math.max(0, 100 - onTimePct - latePct);
                const showTip = hoveredIdx === idx;
                const axisText = day.axisLabel !== undefined ? day.axisLabel : day.label;

                return (
                  <button
                    key={day.key}
                    type="button"
                    className={`cp-bar-col${day.isToday ? ' is-today' : ''}${isDense ? ' is-dense' : ''}`}
                    onClick={() => onNavigate(`/attendance${branchQuery}`)}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    onFocus={() => setHoveredIdx(idx)}
                    onBlur={() => setHoveredIdx(null)}
                    aria-label={`${day.tooltipTitle || `${day.label} (${day.dateStr})`}: ${
                      day.onTimeCount
                    } on time, ${day.lateCount} late, ${day.absentCount} absent.`}
                  >
                    {showTip && (
                      <div className="cp-tooltip" role="tooltip">
                        <div>
                          <strong>{day.tooltipTitle || day.label}</strong>
                          {!day.tooltipTitle && ` (${day.dateStr})`}
                        </div>
                        <div>
                          On time {day.onTimeCount} &bull; Late {day.lateCount} &bull; Absent{' '}
                          {day.absentCount}
                        </div>
                      </div>
                    )}

                    {!isDense && <span className="cp-bar-num cp-num">{day.total}</span>}

                    <div className="cp-bar-track">
                      <div
                        className="cp-bar-stack"
                        style={
                          {
                            height: `${totalHeightPct}%`,
                            '--bar-idx': idx,
                          } as React.CSSProperties
                        }
                      >
                        {day.total === 0 ? (
                          <div className="cp-bar-seg is-empty" style={{ height: '100%' }} />
                        ) : (
                          <>
                            {day.absentCount > 0 && (
                              <div
                                className="cp-bar-seg"
                                style={{
                                  height: `${absentPct}%`,
                                  backgroundColor: 'var(--dash-red-accent)',
                                }}
                              />
                            )}
                            {day.lateCount > 0 && (
                              <div
                                className="cp-bar-seg"
                                style={{
                                  height: `${latePct}%`,
                                  backgroundColor: 'var(--color-warning)',
                                }}
                              />
                            )}
                            {day.onTimeCount > 0 && (
                              <div
                                className="cp-bar-seg"
                                style={{
                                  height: `${onTimePct}%`,
                                  backgroundColor: 'var(--color-success)',
                                }}
                              />
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    <span className={`cp-bar-day${day.isToday ? ' is-today' : ''}`}>
                      {axisText || '\u00A0'}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="cp-chart-text-summary">{chartSummary}</p>
          </div>
        )}
      </section>
    );
  }
);

AttendanceCard.displayName = 'AttendanceCard';

export default AttendanceCard;
