import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useCountUp } from './useCountUp';
import type { DashboardFilters } from './dashboardTypes';

interface StatRowItem {
  key: string;
  label: string;
  value: number;
  icon: React.ReactNode;
  accentColor: string;
  accentBg: string;
  vsYesterdayChip: string;
  sparkline?: number[];
  path: string;
  pulseCritical?: boolean;
  isRedMetric?: boolean;
  tagLabel: string;
  isLiveTag?: boolean;
  isHistoryRow?: boolean;
}

const MiniSparkline: React.FC<{ points: number[]; color: string }> = React.memo(
  ({ points, color }) => {
    const { lineD, areaD } = useMemo(() => {
      if (points.length < 2) return { lineD: '', areaD: '' };
      const max = Math.max(...points, 1);
      const min = Math.min(...points, 0);
      const span = Math.max(max - min, 1);
      const w = 64;
      const h = 22;
      const step = w / (points.length - 1);
      const coords = points.map((v, i) => ({
        x: Number((i * step).toFixed(1)),
        y: Number((h - ((v - min) / span) * (h - 4) - 2).toFixed(1)),
      }));
      const line = coords.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
      const area = `${line} L${w},${h} L0,${h} Z`;
      return { lineD: line, areaD: area };
    }, [points]);

    if (!lineD) return null;

    return (
      <svg className="dash-sparkline-sm" viewBox="0 0 64 22" fill="none" aria-hidden="true">
        <path d={areaD} fill={color} opacity="0.14" />
        <path
          d={lineD}
          stroke={color}
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="dash-spark-path"
          style={{ '--dash-len': 130 } as React.CSSProperties}
        />
      </svg>
    );
  }
);

MiniSparkline.displayName = 'MiniSparkline';

const StatRowView: React.FC<{
  item: StatRowItem;
  ready: boolean;
  onNavigate: (path: string) => void;
}> = React.memo(({ item, ready, onNavigate }) => {
  const animatedVal = useCountUp(item.value, ready, 600);

  return (
    <button
      type="button"
      onClick={() => onNavigate(item.path)}
      className={`dash-stat-row${item.pulseCritical ? ' is-critical-pulse' : ''}`}
      aria-label={`${item.label}: ${item.value}. ${item.vsYesterdayChip}. Open details.`}
    >
      <div className="dash-stat-row-left">
        <span
          className="dash-stat-row-icon"
          style={{ backgroundColor: item.accentBg, color: item.accentColor }}
          aria-hidden="true"
        >
          {item.icon}
        </span>

        <div className="dash-stat-row-text">
          <span className="dash-stat-row-label-wrap">
            <span className="dash-stat-row-label">{item.label}</span>
            <span className={`dash-row-tag${item.isLiveTag ? ' is-live' : ''}`}>
              {item.tagLabel}
            </span>
          </span>
          <span className="dash-vs-chip" title={item.vsYesterdayChip}>
            {item.vsYesterdayChip}
          </span>
        </div>
      </div>

      <div className="dash-stat-row-right">
        {item.sparkline && item.sparkline.length >= 2 && item.sparkline.some((n) => n > 0) && (
          <MiniSparkline points={item.sparkline} color={item.accentColor} />
        )}
        <span
          className={`dash-stat-row-val dash-num${item.isRedMetric && item.value > 0 ? ' is-red' : ''}`}
        >
          {animatedVal}
        </span>
      </div>
    </button>
  );
});

StatRowView.displayName = 'StatRowView';

export interface TodayStatsCardProps {
  isLoading: boolean;
  isHistoryLoading?: boolean;
  error?: string | null;
  onRetry: () => void;
  filters: DashboardFilters;
  rangeLabel: string;
  isUnfilterableFallback?: boolean;
  onDutyCount: number;
  lateCount: number;
  absentCount: number;
  missedPatrolsCount: number;
  openAlertsCount: number;
  hasCriticalAlert: boolean;
  attendanceDailySeries?: number[];
  lateDailySeries?: number[];
  absentDailySeries?: number[];
  onDutyDeltaText?: string;
  lateDeltaText?: string;
  absentDeltaText?: string;
  missedPatrolsDeltaText?: string;
  onNavigate: (path: string) => void;
}

export const TodayStatsCard: React.FC<TodayStatsCardProps> = React.memo(
  ({
    isLoading,
    isHistoryLoading = false,
    error,
    onRetry,
    filters,
    rangeLabel,
    isUnfilterableFallback = false,
    onDutyCount,
    lateCount,
    absentCount,
    missedPatrolsCount,
    openAlertsCount,
    hasCriticalAlert,
    attendanceDailySeries,
    lateDailySeries,
    absentDailySeries,
    onDutyDeltaText,
    lateDeltaText,
    absentDeltaText,
    missedPatrolsDeltaText,
    onNavigate,
  }) => {
    const branchQuery = filters.branchId
      ? `?branch_id=${encodeURIComponent(filters.branchId)}`
      : '';

    const rows: StatRowItem[] = useMemo(
      () => [
        {
          key: 'onDuty',
          label: 'On duty now',
          value: onDutyCount,
          icon: <Users size={16} />,
          accentColor: 'var(--color-success)',
          accentBg: 'var(--color-success-bg)',
          vsYesterdayChip: onDutyDeltaText || 'Active right now',
          sparkline: attendanceDailySeries,
          path: `/attendance${branchQuery}`,
          tagLabel: 'Live',
          isLiveTag: true,
        },
        {
          key: 'late',
          label: 'Late',
          value: lateCount,
          icon: <Clock size={16} />,
          accentColor: 'var(--color-warning)',
          accentBg: 'var(--color-warning-bg)',
          vsYesterdayChip: lateDeltaText || 'vs previous period: —',
          sparkline: lateDailySeries,
          path: `/attendance${branchQuery}`,
          tagLabel: rangeLabel,
          isHistoryRow: true,
        },
        {
          key: 'absent',
          label: 'Absent',
          value: absentCount,
          icon: <AlertTriangle size={16} />,
          accentColor: 'var(--dash-red-accent)',
          accentBg: 'var(--dash-red-accent-bg)',
          vsYesterdayChip: absentDeltaText || 'vs previous period: —',
          sparkline: absentDailySeries,
          path: `/attendance${branchQuery}`,
          isRedMetric: true,
          tagLabel: rangeLabel,
          isHistoryRow: true,
        },
        {
          key: 'missedPatrols',
          label: 'Missed patrols',
          value: missedPatrolsCount,
          icon: <QrCode size={16} />,
          accentColor: 'var(--color-warning)',
          accentBg: 'var(--color-warning-bg)',
          vsYesterdayChip: missedPatrolsDeltaText || 'vs previous period: —',
          path: `/patrol${branchQuery}`,
          tagLabel: rangeLabel,
          isHistoryRow: true,
        },
        {
          key: 'openAlerts',
          label: 'Open alerts',
          value: openAlertsCount,
          icon: <ShieldAlert size={16} />,
          accentColor: 'var(--dash-red-accent)',
          accentBg: 'var(--dash-red-accent-bg)',
          vsYesterdayChip: hasCriticalAlert
            ? 'Critical active'
            : openAlertsCount > 0
            ? 'Requires action'
            : 'Queue clear',
          path: `/alerts${branchQuery}`,
          pulseCritical: hasCriticalAlert && openAlertsCount > 0,
          isRedMetric: true,
          tagLabel: 'Live',
          isLiveTag: true,
        },
      ],
      [
        onDutyCount,
        lateCount,
        absentCount,
        missedPatrolsCount,
        openAlertsCount,
        hasCriticalAlert,
        attendanceDailySeries,
        lateDailySeries,
        absentDailySeries,
        onDutyDeltaText,
        lateDeltaText,
        absentDeltaText,
        missedPatrolsDeltaText,
        rangeLabel,
        branchQuery,
      ]
    );

    return (
      <section
        className="dash-card dash-today-card dash-enter"
        style={{ '--stagger': 1 } as React.CSSProperties}
        aria-label="Today operational statistics"
      >
        <div className="dash-panel-header">
          <div className="dash-panel-heading-min">
            <div className="dash-panel-title-row">
              <h2 className="dash-section-title">Today stats</h2>
              {isUnfilterableFallback && (filters.clientId || filters.branchId) && (
                <span className="dash-all-clients-tag">All clients</span>
              )}
            </div>
            <p className="dash-section-sub">Live operational pulse</p>
          </div>

          <button
            type="button"
            className="dash-link-btn"
            onClick={() => onNavigate(`/attendance${branchQuery}`)}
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
          <div className="dash-stats-col" aria-label="Loading today stats">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div key={idx} className="dash-stat-row is-skel">
                <div className="dash-stat-row-left">
                  <div
                    className="dash-skel"
                    style={{ width: '34px', height: '34px', borderRadius: '10px' }}
                  />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                    <div className="dash-skel" style={{ width: '84px', height: '12px' }} />
                    <div className="dash-skel" style={{ width: '64px', height: '10px' }} />
                  </div>
                </div>
                <div className="dash-skel" style={{ width: '34px', height: '24px' }} />
              </div>
            ))}
          </div>
        ) : (
          <div className="dash-stats-col">
            {rows.map((item) =>
              item.isHistoryRow && isHistoryLoading ? (
                <div key={item.key} className="dash-stat-row is-skel" aria-hidden="true">
                  <div className="dash-stat-row-left">
                    <div
                      className="dash-skel"
                      style={{ width: '30px', height: '30px', borderRadius: '9px' }}
                    />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                      <div className="dash-skel" style={{ width: '92px', height: '12px' }} />
                      <div className="dash-skel" style={{ width: '74px', height: '10px' }} />
                    </div>
                  </div>
                  <div className="dash-skel" style={{ width: '32px', height: '22px' }} />
                </div>
              ) : (
                <StatRowView
                  key={item.key}
                  item={item}
                  ready={!isLoading}
                  onNavigate={onNavigate}
                />
              )
            )}
          </div>
        )}
      </section>
    );
  }
);

TodayStatsCard.displayName = 'TodayStatsCard';
