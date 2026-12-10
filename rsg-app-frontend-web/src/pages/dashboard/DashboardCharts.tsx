import React, { useState } from 'react';
import { ArrowRight, CalendarDays, QrCode } from 'lucide-react';
import { useCountUp } from './useCountUp';

export interface AttendanceDayPoint {
  label: string;
  dateStr: string;
  count: number;
}

export interface PatrolSummaryStats {
  completed: number;
  missed: number;
  total: number;
  rate: number;
  hasData: boolean;
}

interface DashboardChartsProps {
  attendanceLoading: boolean;
  attendanceDays: AttendanceDayPoint[];
  attendanceMax: number;
  attendanceTotal: number;
  patrolLoading: boolean;
  patrolStats: PatrolSummaryStats;
  onNavigate: (path: string) => void;
}

const AttendanceWeekChart: React.FC<{
  loading: boolean;
  days: AttendanceDayPoint[];
  maxCount: number;
  totalCount: number;
}> = React.memo(({ loading, days, maxCount, totalCount }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const animatedTotal = useCountUp(totalCount, !loading, 550);

  return (
    <section
      className="dash-card dash-chart-card dash-enter"
      style={{ '--stagger': 8 } as React.CSSProperties}
      aria-label="Attendance This Week"
    >
      <div className="dash-panel-header">
        <div>
          <h2 className="dash-section-title">Attendance This Week</h2>
          <p className="dash-section-sub">Daily active guard shifts across hubs</p>
        </div>
        <span className="badge badge-neutral dash-num">{animatedTotal} logged</span>
      </div>

      {loading ? (
        <div className="dash-bars-stage" aria-label="Loading attendance chart">
          {[42, 68, 56, 82, 70, 90, 62].map((h, i) => (
            <div key={i} className="dash-bar-col">
              <div className="dash-skel" style={{ width: '28px', height: `${h}px` }} />
              <div className="dash-skel" style={{ width: '26px', height: '12px' }} />
            </div>
          ))}
        </div>
      ) : totalCount === 0 ? (
        <div className="dash-empty">
          <div className="dash-empty-icon">
            <CalendarDays size={20} />
          </div>
          <p className="dash-empty-text">No attendance shifts logged in the past 7 days.</p>
        </div>
      ) : (
        <div className="dash-bars-stage" role="list" aria-label="7 day attendance bar chart">
          {days.map((day, idx) => {
            const pct = day.count > 0 ? Math.max(12, Math.round((day.count / maxCount) * 100)) : 6;
            const isToday = idx === days.length - 1;
            const showTip = hoveredIdx === idx;

            return (
              <div
                key={day.dateStr}
                role="listitem"
                tabIndex={0}
                className="dash-bar-col"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onFocus={() => setHoveredIdx(idx)}
                onBlur={() => setHoveredIdx(null)}
                aria-label={`${day.label} (${day.dateStr}): ${day.count} shifts`}
              >
                {showTip && (
                  <div className="dash-tooltip" role="tooltip">
                    {day.dateStr}: {day.count} shift{day.count === 1 ? '' : 's'}
                  </div>
                )}

                <span
                  className="dash-num"
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 700,
                    color: day.count > 0 ? 'var(--color-text)' : 'var(--color-text-dim)',
                  }}
                >
                  {day.count}
                </span>

                <div className="dash-bar-track">
                  <div
                    className="dash-bar-fill"
                    style={
                      {
                        height: `${pct}%`,
                        backgroundColor:
                          day.count > 0
                            ? isToday
                              ? 'var(--color-primary)'
                              : 'var(--color-info)'
                            : 'var(--color-border)',
                        '--bar-idx': idx,
                      } as React.CSSProperties
                    }
                  />
                </div>

                <span
                  style={{
                    fontSize: '11.5px',
                    fontWeight: isToday ? 700 : 600,
                    color: isToday ? 'var(--color-text)' : 'var(--color-text-muted)',
                  }}
                >
                  {day.label}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
});

AttendanceWeekChart.displayName = 'AttendanceWeekChart';

const PatrolCompletionChart: React.FC<{
  loading: boolean;
  stats: PatrolSummaryStats;
  onNavigate: (path: string) => void;
}> = React.memo(({ loading, stats, onNavigate }) => {
  const [hovered, setHovered] = useState(false);
  const animatedRate = useCountUp(stats.rate, !loading && stats.hasData, 600);
  const radius = 46;
  const circumference = Number((2 * Math.PI * radius).toFixed(2));
  const targetOffset = Number((circumference - (stats.rate / 100) * circumference).toFixed(2));

  return (
    <section
      className="dash-card dash-chart-card dash-enter"
      style={{ '--stagger': 9 } as React.CSSProperties}
      aria-label="Patrol Completion"
    >
      <div className="dash-panel-header">
        <div>
          <h2 className="dash-section-title">Patrol Completion</h2>
          <p className="dash-section-sub">QR checkpoint verification performance</p>
        </div>
        <button
          type="button"
          className="dash-link-btn"
          onClick={() => onNavigate('/patrol')}
        >
          <span>Patrols</span>
          <ArrowRight size={14} />
        </button>
      </div>

      {loading ? (
        <div className="dash-donut-wrap" aria-label="Loading patrol completion chart">
          <div
            className="dash-skel"
            style={{ width: '124px', height: '124px', borderRadius: '50%' }}
          />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', width: '160px' }}>
            <div className="dash-skel" style={{ width: '140px', height: '14px' }} />
            <div className="dash-skel" style={{ width: '130px', height: '14px' }} />
            <div className="dash-skel" style={{ width: '110px', height: '12px' }} />
          </div>
        </div>
      ) : !stats.hasData ? (
        <div className="dash-empty">
          <div className="dash-empty-icon">
            <QrCode size={20} />
          </div>
          <p className="dash-empty-text">No checkpoint scan activity recorded yet.</p>
        </div>
      ) : (
        <div className="dash-donut-wrap">
          <div
            className="dash-donut-svg-box"
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
          >
            {hovered && (
              <div className="dash-tooltip" role="tooltip">
                {stats.completed} / {stats.total} verified ({stats.rate}%)
              </div>
            )}
            <svg width="124" height="124" viewBox="0 0 124 124" aria-hidden="true">
              <circle
                cx="62"
                cy="62"
                r={radius}
                fill="transparent"
                stroke="var(--color-bg-darker)"
                strokeWidth="11"
              />
              <circle
                cx="62"
                cy="62"
                r={radius}
                fill="transparent"
                stroke={stats.rate >= 80 ? 'var(--color-success)' : 'var(--color-warning)'}
                strokeWidth="11"
                strokeDasharray={circumference}
                strokeDashoffset={targetOffset}
                strokeLinecap="round"
                transform="rotate(-90 62 62)"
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
              <span className="dash-donut-pct">{animatedRate}%</span>
              <span className="dash-micro-label" style={{ fontSize: '10px' }}>
                Rate
              </span>
            </div>
          </div>

          <div className="dash-donut-legend">
            <div className="dash-legend-item">
              <span className="dash-legend-left">
                <span
                  className="dash-legend-dot"
                  style={{ backgroundColor: 'var(--color-success)' }}
                />
                <span>Completed</span>
              </span>
              <strong style={{ color: 'var(--color-text)' }}>{stats.completed}</strong>
            </div>

            <div className="dash-legend-item">
              <span className="dash-legend-left">
                <span
                  className="dash-legend-dot"
                  style={{ backgroundColor: 'var(--color-warning)' }}
                />
                <span>Missed / Anomaly</span>
              </span>
              <strong style={{ color: 'var(--color-text)' }}>{stats.missed}</strong>
            </div>

            <div
              className="dash-legend-item"
              style={{
                paddingTop: '8px',
                borderTop: '1px solid var(--color-border)',
                fontSize: '12px',
              }}
            >
              <span>Total expected scans</span>
              <strong style={{ color: 'var(--color-text)' }}>{stats.total}</strong>
            </div>
          </div>
        </div>
      )}
    </section>
  );
});

PatrolCompletionChart.displayName = 'PatrolCompletionChart';

const DashboardCharts: React.FC<DashboardChartsProps> = React.memo(
  ({
    attendanceLoading,
    attendanceDays,
    attendanceMax,
    attendanceTotal,
    patrolLoading,
    patrolStats,
    onNavigate,
  }) => {
    return (
      <div className="dash-charts-grid">
        <AttendanceWeekChart
          loading={attendanceLoading}
          days={attendanceDays}
          maxCount={attendanceMax}
          totalCount={attendanceTotal}
        />
        <PatrolCompletionChart
          loading={patrolLoading}
          stats={patrolStats}
          onNavigate={onNavigate}
        />
      </div>
    );
  }
);

DashboardCharts.displayName = 'DashboardCharts';

export default DashboardCharts;
