import React, { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  Clock,
  QrCode,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useCountUp } from './useCountUp';

export interface StatCardItem {
  key: string;
  label: string;
  value: number;
  icon: React.ReactNode;
  accentColor: string;
  accentBg: string;
  trendText: string;
  trendDirection?: 'up' | 'down' | 'neutral';
  sparkline?: number[];
  path: string;
  highlightRed?: boolean;
}

const MiniSparkline: React.FC<{ points: number[]; color: string }> = React.memo(
  ({ points, color }) => {
    const pathD = useMemo(() => {
      if (points.length < 2) return '';
      const max = Math.max(...points, 1);
      const min = Math.min(...points, 0);
      const span = Math.max(max - min, 1);
      const w = 74;
      const h = 24;
      const step = w / (points.length - 1);
      return points
        .map((v, i) => {
          const x = Number((i * step).toFixed(1));
          const y = Number((h - ((v - min) / span) * (h - 4) - 2).toFixed(1));
          return `${i === 0 ? 'M' : 'L'}${x},${y}`;
        })
        .join(' ');
    }, [points]);

    if (!pathD) return null;

    return (
      <svg
        className="dash-sparkline"
        viewBox="0 0 74 28"
        fill="none"
        aria-hidden="true"
      >
        <path
          d={pathD}
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="dash-spark-path"
          style={{ '--dash-len': 140 } as React.CSSProperties}
        />
      </svg>
    );
  }
);

MiniSparkline.displayName = 'MiniSparkline';

const StatCardView: React.FC<{
  card: StatCardItem;
  index: number;
  ready: boolean;
  onNavigate: (path: string) => void;
}> = React.memo(({ card, index, ready, onNavigate }) => {
  const animatedVal = useCountUp(card.value, ready, 600);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onNavigate(card.path)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onNavigate(card.path);
        }
      }}
      aria-label={`${card.label}: ${card.value}. ${card.trendText}`}
      className={`dash-card dash-stat-card dash-interactive dash-enter${
        card.highlightRed ? ' dash-stat-card-alert' : ''
      }`}
      style={{ '--stagger': index + 1 } as React.CSSProperties}
    >
      <div className="dash-stat-top">
        <span className="dash-micro-label">{card.label}</span>
        <div
          className="dash-stat-icon"
          style={{
            backgroundColor: card.accentBg,
            color: card.accentColor,
          }}
        >
          {card.icon}
        </div>
      </div>

      <div className="dash-stat-mid">
        <span className="dash-stat-value">{animatedVal}</span>
        {card.sparkline && card.sparkline.length >= 2 && card.sparkline.some((n) => n > 0) && (
          <MiniSparkline points={card.sparkline} color={card.accentColor} />
        )}
      </div>

      <div className="dash-stat-footer">
        {card.trendDirection === 'up' ? (
          <TrendingUp size={13} style={{ color: card.accentColor, flexShrink: 0 }} />
        ) : card.trendDirection === 'down' ? (
          <TrendingDown size={13} style={{ color: card.accentColor, flexShrink: 0 }} />
        ) : (
          <Activity size={13} style={{ color: card.accentColor, flexShrink: 0 }} />
        )}
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {card.trendText}
        </span>
      </div>
    </div>
  );
});

StatCardView.displayName = 'StatCardView';

export interface StatCardsRowProps {
  isLoading: boolean;
  onDutyCount: number;
  lateCount: number;
  absentCount: number;
  missedPatrolsCount: number;
  openAlertsCount: number;
  attendanceDailySeries?: number[];
  lateDailySeries?: number[];
  absentDailySeries?: number[];
  onDutyDeltaText?: string;
  lateDeltaText?: string;
  absentDeltaText?: string;
  onNavigate: (path: string) => void;
}

export const StatCardsRow: React.FC<StatCardsRowProps> = React.memo(
  ({
    isLoading,
    onDutyCount,
    lateCount,
    absentCount,
    missedPatrolsCount,
    openAlertsCount,
    attendanceDailySeries,
    lateDailySeries,
    absentDailySeries,
    onDutyDeltaText,
    lateDeltaText,
    absentDeltaText,
    onNavigate,
  }) => {
    const cards: StatCardItem[] = useMemo(
      () => [
        {
          key: 'onDuty',
          label: 'On Duty Now',
          value: onDutyCount,
          icon: <Users size={20} />,
          accentColor: 'var(--color-success)',
          accentBg: 'var(--color-success-bg)',
          trendText: onDutyDeltaText || 'Verified at branch posts',
          trendDirection: 'up',
          sparkline: attendanceDailySeries,
          path: '/attendance',
        },
        {
          key: 'late',
          label: 'Late Today',
          value: lateCount,
          icon: <Clock size={20} />,
          accentColor: 'var(--color-warning)',
          accentBg: 'var(--color-warning-bg)',
          trendText: lateDeltaText || 'Past shift schedule',
          trendDirection: 'neutral',
          sparkline: lateDailySeries,
          path: '/attendance',
        },
        {
          key: 'absent',
          label: 'Absent Guards',
          value: absentCount,
          icon: <AlertTriangle size={20} />,
          accentColor: 'var(--color-danger)',
          accentBg: 'var(--color-danger-bg)',
          trendText: absentDeltaText || 'Auto-flagged absent',
          trendDirection: 'neutral',
          sparkline: absentDailySeries,
          path: '/attendance',
        },
        {
          key: 'missedPatrols',
          label: 'Missed Patrols',
          value: missedPatrolsCount,
          icon: <QrCode size={20} />,
          accentColor: 'var(--color-warning)',
          accentBg: 'var(--color-warning-bg)',
          trendText: 'Overdue checkpoints',
          trendDirection: 'neutral',
          path: '/patrol',
        },
        {
          key: 'openAlerts',
          label: 'Open Alerts',
          value: openAlertsCount,
          icon: <ShieldAlert size={20} />,
          accentColor: 'var(--color-primary)',
          accentBg: 'var(--color-primary-muted)',
          trendText: openAlertsCount > 0 ? 'Requires manager action' : 'Queue clear',
          trendDirection: 'neutral',
          path: '/alerts',
          highlightRed: openAlertsCount > 0,
        },
      ],
      [
        onDutyCount,
        lateCount,
        absentCount,
        missedPatrolsCount,
        openAlertsCount,
        attendanceDailySeries,
        lateDailySeries,
        absentDailySeries,
        onDutyDeltaText,
        lateDeltaText,
        absentDeltaText,
      ]
    );

    if (isLoading) {
      return (
        <section className="dash-stats-grid" aria-label="Loading operational statistics">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div key={idx} className="dash-card dash-stat-card">
              <div className="dash-stat-top">
                <div className="dash-skel" style={{ width: '92px', height: '12px' }} />
                <div
                  className="dash-skel"
                  style={{ width: '40px', height: '40px', borderRadius: '12px' }}
                />
              </div>
              <div className="dash-stat-mid">
                <div className="dash-skel" style={{ width: '64px', height: '34px' }} />
                <div className="dash-skel" style={{ width: '68px', height: '24px' }} />
              </div>
              <div className="dash-skel" style={{ width: '120px', height: '12px' }} />
            </div>
          ))}
        </section>
      );
    }

    return (
      <section className="dash-stats-grid" aria-label="Key operational metrics">
        {cards.map((card, idx) => (
          <StatCardView
            key={card.key}
            card={card}
            index={idx}
            ready={!isLoading}
            onNavigate={onNavigate}
          />
        ))}
      </section>
    );
  }
);

StatCardsRow.displayName = 'StatCardsRow';
