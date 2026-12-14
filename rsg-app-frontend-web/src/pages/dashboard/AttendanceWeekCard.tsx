import React, { useState } from 'react';
import { ArrowRight, CalendarDays, RefreshCw } from 'lucide-react';
import { useCountUp } from './useCountUp';

export interface AttendanceWeekDay {
  label: string;
  dateStr: string;
  onTimeCount: number;
  lateCount: number;
  absentCount: number;
  total: number;
  isToday: boolean;
}

export interface AttendanceWeekCardProps {
  isLoading: boolean;
  error?: string | null;
  onRetry: () => void;
  days: AttendanceWeekDay[];
  maxCount: number;
  totalCount: number;
  branchId?: string;
  onNavigate: (path: string) => void;
}

const AttendanceWeekCard: React.FC<AttendanceWeekCardProps> = React.memo(
  ({ isLoading, error, onRetry, days, maxCount, totalCount, branchId, onNavigate }) => {
    const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
    const animatedTotal = useCountUp(totalCount, !isLoading && !error, 550);

    const chartSummary = days
      .map((d) => `${d.label}: ${d.onTimeCount} on time, ${d.lateCount} late, ${d.absentCount} absent`)
      .join('; ');

    return (
      <section
        className="dash-card dash-week-card dash-enter"
        style={{ '--stagger': 6 } as React.CSSProperties}
        aria-label="Attendance This Week"
      >
        <div className="dash-panel-header">
          <div className="dash-panel-heading-min">
            <div className="dash-panel-title-row">
              <h2 className="dash-section-title">Attendance this week</h2>
              {!isLoading && !error && (
                <span className="dash-chip-neutral dash-num">{animatedTotal}</span>
              )}
            </div>
            <p className="dash-section-sub">Monday to Sunday shift status</p>
          </div>

          <button
            type="button"
            className="dash-link-btn"
            onClick={() =>
              onNavigate(
                branchId ? `/attendance?branch_id=${encodeURIComponent(branchId)}` : '/attendance'
              )
            }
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
          <div className="dash-week-skel" aria-label="Loading weekly attendance chart">
            <div className="dash-bars-stage">
              {[42, 68, 56, 82, 70, 50, 38].map((h, i) => (
                <div key={i} className="dash-bar-col">
                  <div className="dash-skel" style={{ width: '24px', height: `${h}px` }} />
                  <div className="dash-skel" style={{ width: '22px', height: '10px' }} />
                </div>
              ))}
            </div>
          </div>
        ) : totalCount === 0 ? (
          <div className="dash-state-box">
            <div className="dash-empty-icon">
              <CalendarDays size={18} />
            </div>
            <p className="dash-state-text" title="No attendance logged this week.">
              No attendance logged this week.
            </p>
          </div>
        ) : (
          <div className="dash-week-body">
            <div className="dash-week-legend" aria-hidden="true">
              <span className="dash-legend-tag">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--color-success)' }} />
                On time
              </span>
              <span className="dash-legend-tag">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--color-warning)' }} />
                Late
              </span>
              <span className="dash-legend-tag">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--dash-red-accent)' }} />
                Absent
              </span>
            </div>

            <div
              className="dash-bars-stage"
              role="group"
              aria-label={`Weekly attendance bar chart. ${chartSummary}`}
            >
              {days.map((day, idx) => {
                const totalHeightPct =
                  day.total > 0 ? Math.max(14, Math.round((day.total / maxCount) * 100)) : 6;
                const onTimePct = day.total > 0 ? Math.round((day.onTimeCount / day.total) * 100) : 0;
                const latePct = day.total > 0 ? Math.round((day.lateCount / day.total) * 100) : 0;
                const absentPct = Math.max(0, 100 - onTimePct - latePct);
                const showTip = hoveredIdx === idx;
                const targetPath = branchId
                  ? `/attendance?date=${day.dateStr}&branch_id=${encodeURIComponent(branchId)}`
                  : `/attendance?date=${day.dateStr}`;

                return (
                  <button
                    key={day.dateStr}
                    type="button"
                    className={`dash-bar-col${day.isToday ? ' is-today' : ''}`}
                    onClick={() => onNavigate(targetPath)}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    onFocus={() => setHoveredIdx(idx)}
                    onBlur={() => setHoveredIdx(null)}
                    aria-label={`${day.label} (${day.dateStr}): ${day.onTimeCount} on time, ${day.lateCount} late, ${day.absentCount} absent. Open Attendance.`}
                  >
                    {showTip && (
                      <div className="dash-tooltip" role="tooltip">
                        <div>
                          <strong>{day.label}</strong> ({day.dateStr})
                        </div>
                        <div>
                          On time {day.onTimeCount} &bull; Late {day.lateCount} &bull; Absent{' '}
                          {day.absentCount}
                        </div>
                      </div>
                    )}

                    <span className="dash-bar-num dash-num">{day.total}</span>

                    <div className="dash-bar-track">
                      <div
                        className="dash-bar-stack"
                        style={
                          {
                            height: `${totalHeightPct}%`,
                            '--bar-idx': idx,
                          } as React.CSSProperties
                        }
                      >
                        {day.total === 0 ? (
                          <div className="dash-bar-seg is-empty" style={{ height: '100%' }} />
                        ) : (
                          <>
                            {day.absentCount > 0 && (
                              <div
                                className="dash-bar-seg"
                                style={{
                                  height: `${absentPct}%`,
                                  backgroundColor: 'var(--dash-red-accent)',
                                }}
                              />
                            )}
                            {day.lateCount > 0 && (
                              <div
                                className="dash-bar-seg"
                                style={{
                                  height: `${latePct}%`,
                                  backgroundColor: 'var(--color-warning)',
                                }}
                              />
                            )}
                            {day.onTimeCount > 0 && (
                              <div
                                className="dash-bar-seg"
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

                    <span className={`dash-bar-day${day.isToday ? ' is-today' : ''}`}>
                      {day.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>
    );
  }
);

AttendanceWeekCard.displayName = 'AttendanceWeekCard';

export default AttendanceWeekCard;
