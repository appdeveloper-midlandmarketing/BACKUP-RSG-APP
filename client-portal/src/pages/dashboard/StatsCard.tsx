import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  QrCode,
  RefreshCw,
  Users,
} from 'lucide-react';
import { useCountUp } from './useCountUp';

interface StatRowItem {
  key: string;
  label: string;
  value: number;
  decimals?: number;
  suffix?: string;
  icon: React.ReactNode;
  accentColor: string;
  accentBg: string;
  vsChip: string;
  sparkline?: number[];
  path: string;
  tagLabel: string;
  isLiveTag?: boolean;
  isRedMetric?: boolean;
}

const MiniSparkline: React.FC<{ points: number[]; color: string }> = React.memo(
  ({ points, color }) => {
    const { lineD, areaD } = useMemo(() => {
      if (points.length < 2) return { lineD: '', areaD: '' };
      const max = Math.max(...points, 1);
      const min = Math.min(...points, 0);
      const span = Math.max(max - min, 1);
      const w = 52;
      const h = 20;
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
      <svg className="cp-sparkline-sm" viewBox="0 0 52 20" fill="none" aria-hidden="true">
        <path d={areaD} fill={color} opacity="0.14" />
        <path
          d={lineD}
          stroke={color}
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="cp-spark-path"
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
  const animatedVal = useCountUp(item.value, ready, 600, item.decimals ?? 0);

  return (
    <button
      type="button"
      onClick={() => onNavigate(item.path)}
      className="cp-stat-row"
      aria-label={`${item.label}: ${animatedVal}${item.suffix || ''}. ${item.vsChip}. View details.`}
    >
      <div className="cp-stat-row-left">
        <span
          className="cp-stat-row-icon"
          style={{ backgroundColor: item.accentBg, color: item.accentColor }}
          aria-hidden="true"
        >
          {item.icon}
        </span>

        <div className="cp-stat-row-text">
          <span className="cp-stat-row-label-wrap">
            <span className="cp-stat-row-label">{item.label}</span>
            <span className={`cp-row-tag${item.isLiveTag ? ' is-live' : ''}`}>
              {item.tagLabel}
            </span>
          </span>
          <span className="cp-vs-chip" title={item.vsChip}>
            {item.vsChip}
          </span>
        </div>
      </div>

      <div className="cp-stat-row-right">
        {item.sparkline && item.sparkline.length >= 2 && item.sparkline.some((n) => n > 0) && (
          <MiniSparkline points={item.sparkline} color={item.accentColor} />
        )}
        <span
          className={`cp-stat-row-val cp-num${item.isRedMetric && item.value > 0 ? ' is-red' : ''}`}
        >
          {animatedVal}
          {item.suffix || ''}
        </span>
      </div>
    </button>
  );
});

StatRowView.displayName = 'StatRowView';

export interface StatsCardProps {
  isLoading: boolean;
  error?: string | null;
  onRetry: () => void;
  rangeLabel: string;
  branchId: string;
  guardsOnDutyCount: number;
  activeBranchCount: number;
  hoursDelivered: number;
  hoursDeltaText: string;
  hoursSparkline?: number[];
  patrolCompletionPct: number;
  patrolDeltaText: string;
  patrolSparkline?: number[];
  openExceptionsCount: number;
  hasCriticalException: boolean;
  onNavigate: (path: string) => void;
}

export const StatsCard: React.FC<StatsCardProps> = React.memo(
  ({
    isLoading,
    error,
    onRetry,
    rangeLabel,
    branchId,
    guardsOnDutyCount,
    activeBranchCount,
    hoursDelivered,
    hoursDeltaText,
    hoursSparkline,
    patrolCompletionPct,
    patrolDeltaText,
    patrolSparkline,
    openExceptionsCount,
    hasCriticalException,
    onNavigate,
  }) => {
    const branchQuery = branchId ? `?branch_id=${encodeURIComponent(branchId)}` : '';

    const rows: StatRowItem[] = useMemo(
      () => [
        {
          key: 'guardsOnDuty',
          label: 'Guards on duty now',
          value: guardsOnDutyCount,
          icon: <Users size={15} />,
          accentColor: 'var(--color-success)',
          accentBg: 'var(--color-success-bg)',
          vsChip:
            activeBranchCount > 0
              ? `Active across ${activeBranchCount} ${activeBranchCount === 1 ? 'site' : 'sites'}`
              : 'Live deployment',
          path: `/branches`,
          tagLabel: 'Live only',
          isLiveTag: true,
        },
        {
          key: 'hoursDelivered',
          label: 'Hours delivered',
          value: hoursDelivered,
          decimals: hoursDelivered % 1 !== 0 ? 1 : 0,
          suffix: 'h',
          icon: <Clock size={15} />,
          accentColor: 'var(--color-info)',
          accentBg: 'var(--color-info-bg)',
          vsChip: hoursDeltaText,
          sparkline: hoursSparkline,
          path: `/attendance${branchQuery}`,
          tagLabel: rangeLabel,
        },
        {
          key: 'patrolCompletion',
          label: 'Patrol completion',
          value: patrolCompletionPct,
          suffix: '%',
          icon: <QrCode size={15} />,
          accentColor: 'var(--color-success)',
          accentBg: 'var(--color-success-bg)',
          vsChip: patrolDeltaText,
          sparkline: patrolSparkline,
          path: `/patrols${branchQuery}`,
          tagLabel: rangeLabel,
        },
        {
          key: 'openExceptions',
          label: 'Open exceptions',
          value: openExceptionsCount,
          icon: <AlertTriangle size={15} />,
          accentColor: 'var(--dash-red-accent)',
          accentBg: 'var(--dash-red-accent-bg)',
          vsChip: hasCriticalException
            ? 'Serious exception open'
            : openExceptionsCount > 0
            ? 'Needs attention'
            : 'All sites clear',
          path: `/attendance${branchQuery}`,
          tagLabel: 'Live only',
          isLiveTag: true,
          isRedMetric: true,
        },
      ],
      [
        guardsOnDutyCount,
        activeBranchCount,
        hoursDelivered,
        hoursDeltaText,
        hoursSparkline,
        patrolCompletionPct,
        patrolDeltaText,
        patrolSparkline,
        openExceptionsCount,
        hasCriticalException,
        rangeLabel,
        branchQuery,
      ]
    );

    return (
      <section
        className="cp-card cp-today-card cp-enter"
        style={{ '--stagger': 1 } as React.CSSProperties}
        aria-label="Operational Statistics"
      >
        <div className="cp-panel-header">
          <div className="cp-panel-heading-min">
            <div className="cp-panel-title-row">
              <h2 className="cp-section-title">Site overview</h2>
            </div>
            <p className="cp-section-sub">Approved hours &amp; live pulse</p>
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
          <div className="cp-stats-col" aria-label="Loading site overview stats">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="cp-stat-row is-skel">
                <div className="cp-stat-row-left">
                  <div className="cp-skel" style={{ width: '30px', height: '30px', borderRadius: '9px' }} />
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div className="cp-skel" style={{ width: '105px', height: '12px' }} />
                    <div className="cp-skel" style={{ width: '82px', height: '10px' }} />
                  </div>
                </div>
                <div className="cp-skel" style={{ width: '38px', height: '22px' }} />
              </div>
            ))}
          </div>
        ) : (
          <div className="cp-stats-col">
            {rows.map((row) => (
              <StatRowView
                key={row.key}
                item={row}
                ready={!isLoading && !error}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        )}
      </section>
    );
  }
);

StatsCard.displayName = 'StatsCard';
