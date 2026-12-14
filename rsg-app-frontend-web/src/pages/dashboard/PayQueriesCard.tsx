import React, { useMemo, useState } from 'react';
import { ArrowRight, CalendarCheck2, MessageSquareWarning, RefreshCw } from 'lucide-react';
import { useCountUp } from './useCountUp';

export interface PayQuerySummaryItem {
  id: string;
  ticket_number?: string | null;
  user_name?: string | null;
  category: string;
  status: 'OPEN' | 'IN_REVIEW' | 'ANSWERED' | 'REOPENED' | 'RESOLVED' | string;
  age_days?: number;
  created_at: string;
}

export interface PayQueriesStatusCounts {
  OPEN: number;
  IN_REVIEW: number;
  ANSWERED: number;
  REOPENED: number;
  RESOLVED: number;
}

export interface PayQueriesCardProps {
  isLoading: boolean;
  error?: string | null;
  onRetry: () => void;
  byStatus: PayQueriesStatusCounts;
  latestQueries: PayQuerySummaryItem[];
  weeksToApproveCount: number;
  rangeLabel: string;
  isFilteredBySite: boolean;
  onNavigate: (path: string) => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  MISSING_HOURS: 'Missing hours',
  OVERTIME: 'Overtime',
  RATE_MISMATCH: 'Rate mismatch',
  DEDUCTION: 'Deduction',
  BONUS: 'Bonus',
  OTHER: 'General',
};

function formatQueryCategory(cat?: string): string {
  if (!cat) return 'Query';
  const upper = cat.toUpperCase();
  return CATEGORY_LABELS[upper] || cat.replace(/_/g, ' ').toLowerCase();
}

function formatAgeDays(ageDays?: number, createdAt?: string): string {
  let days = ageDays;
  if (days === undefined && createdAt) {
    const ts = new Date(createdAt).getTime();
    if (!Number.isNaN(ts)) {
      days = Math.max(0, Math.floor((Date.now() - ts) / 86_400_000));
    }
  }
  if (!days || days === 0) return 'Today';
  return `${days}d`;
}

const STATUS_SEGMENTS: Array<{
  key: keyof PayQueriesStatusCounts;
  label: string;
  color: string;
}> = [
  { key: 'OPEN', label: 'Open', color: 'var(--dash-red-accent)' },
  { key: 'REOPENED', label: 'Reopened', color: 'var(--color-primary)' },
  { key: 'IN_REVIEW', label: 'In Review', color: 'var(--color-warning)' },
  { key: 'ANSWERED', label: 'Answered', color: 'var(--color-info)' },
  { key: 'RESOLVED', label: 'Resolved', color: 'var(--color-success)' },
];

const PayQueriesCard: React.FC<PayQueriesCardProps> = React.memo(
  ({
    isLoading,
    error,
    onRetry,
    byStatus,
    latestQueries,
    weeksToApproveCount,
    rangeLabel,
    isFilteredBySite,
    onNavigate,
  }) => {
    const [hoveredSeg, setHoveredSeg] = useState<string | null>(null);

    const totalQueries = useMemo(
      () =>
        (byStatus.OPEN || 0) +
        (byStatus.REOPENED || 0) +
        (byStatus.IN_REVIEW || 0) +
        (byStatus.ANSWERED || 0) +
        (byStatus.RESOLVED || 0),
      [byStatus]
    );

    const animatedTotal = useCountUp(totalQueries, !isLoading && !error, 550);

    const radius = 38;
    const circumference = Number((2 * Math.PI * radius).toFixed(2));

    const arcSegments = useMemo(() => {
      if (totalQueries <= 0) return [];
      let cumulativeLen = 0;
      return STATUS_SEGMENTS.filter((s) => (byStatus[s.key] || 0) > 0).map((s) => {
        const count = byStatus[s.key] || 0;
        const len = Number(((count / totalQueries) * circumference).toFixed(2));
        const offset = Number((-cumulativeLen).toFixed(2));
        cumulativeLen += len;
        return {
          ...s,
          count,
          len,
          offset,
        };
      });
    }, [byStatus, totalQueries, circumference]);

    const hoveredInfo = arcSegments.find((s) => s.key === hoveredSeg) || null;
    const chartSummary = STATUS_SEGMENTS.map(
      (s) => `${s.label}: ${byStatus[s.key] || 0}`
    ).join(', ');

    return (
      <section
        className="dash-card dash-bottom-card dash-enter"
        style={{ '--stagger': 9 } as React.CSSProperties}
        aria-label="Pay Queries"
      >
        <div className="dash-panel-header">
          <div className="dash-panel-heading-min">
            <div className="dash-panel-title-row">
              <h2 className="dash-section-title">Pay queries</h2>
              <span className="dash-chip-neutral">{rangeLabel}</span>
              {isFilteredBySite && <span className="dash-all-clients-tag">All clients</span>}
            </div>
            <p className="dash-section-sub">Guard ticket status &amp; period sign-off</p>
          </div>

          <button
            type="button"
            className="dash-link-btn"
            onClick={() => onNavigate('/payroll/queries')}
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
          <div className="dash-patrol-skel" aria-label="Loading pay queries">
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <div
                className="dash-skel"
                style={{ width: '98px', height: '98px', borderRadius: '50%' }}
              />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div className="dash-skel" style={{ width: '95%', height: '14px' }} />
                <div className="dash-skel" style={{ width: '80%', height: '14px' }} />
                <div className="dash-skel" style={{ width: '65%', height: '14px' }} />
              </div>
            </div>
          </div>
        ) : totalQueries === 0 && latestQueries.length === 0 && weeksToApproveCount === 0 ? (
          <div className="dash-state-box">
            <div className="dash-empty-icon">
              <MessageSquareWarning size={18} />
            </div>
            <p className="dash-state-text" title="No open pay queries.">
              No open pay queries.
            </p>
          </div>
        ) : (
          <div className="dash-payq-body">
            <div className="dash-payq-top">
              <div
                className="dash-ring-box is-sm"
                tabIndex={0}
                role="img"
                aria-label={`Pay queries donut chart. Total ${totalQueries}. ${chartSummary}`}
              >
                {hoveredInfo && (
                  <div className="dash-tooltip" role="tooltip">
                    {hoveredInfo.label}: {hoveredInfo.count}
                  </div>
                )}

                <svg width="98" height="98" viewBox="0 0 98 98" aria-hidden="true">
                  <circle
                    cx="49"
                    cy="49"
                    r={radius}
                    fill="transparent"
                    stroke="var(--dash-track)"
                    strokeWidth="9"
                  />
                  {arcSegments.map((seg) => (
                    <circle
                      key={seg.key}
                      cx="49"
                      cy="49"
                      r={radius}
                      fill="transparent"
                      stroke={seg.color}
                      strokeWidth="9"
                      strokeDasharray={`${seg.len} ${circumference}`}
                      strokeDashoffset={seg.offset}
                      transform="rotate(-90 49 49)"
                      style={{ cursor: 'pointer', transition: 'opacity 120ms ease' }}
                      onMouseEnter={() => setHoveredSeg(seg.key)}
                      onMouseLeave={() => setHoveredSeg(null)}
                    />
                  ))}
                </svg>

                <div className="dash-donut-center">
                  <span className="dash-donut-pct is-sm dash-num">{animatedTotal}</span>
                  <span className="dash-micro-label" style={{ fontSize: '9px' }}>
                    Total
                  </span>
                </div>
              </div>

              <div className="dash-payq-meta">
                <div className="dash-payq-legend">
                  {STATUS_SEGMENTS.map((s) => {
                    const cnt = byStatus[s.key] || 0;
                    if (cnt === 0 && totalQueries > 0 && s.key === 'REOPENED') return null;
                    return (
                      <div key={s.key} className="dash-payq-legend-row">
                        <span className="dash-legend-left">
                          <span className="dash-legend-dot" style={{ backgroundColor: s.color }} />
                          <span>{s.label}</span>
                        </span>
                        <strong className="dash-num">{cnt}</strong>
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  className="dash-weeks-chip"
                  title="Current pending pay periods awaiting approval (Live only)"
                  onClick={() => onNavigate('/payroll/periods')}
                >
                  <CalendarCheck2 size={13} />
                  <span className="dash-num">
                    {weeksToApproveCount}{' '}
                    {weeksToApproveCount === 1 ? 'week' : 'weeks'} to approve
                  </span>
                  <span className="dash-row-tag is-live">Live only</span>
                </button>
              </div>
            </div>

            {latestQueries.length === 0 ? (
              <div className="dash-missed-clear" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <MessageSquareWarning size={14} style={{ color: 'var(--dash-text-muted)' }} />
                <span>No guard pay queries submitted yet.</span>
              </div>
            ) : totalQueries === 0 && latestQueries.length === 0 && weeksToApproveCount === 0 ? (
          <div className="dash-state-box">
            <div className="dash-empty-icon">
              <MessageSquareWarning size={18} />
            </div>
            <p className="dash-state-text" title="No open pay queries.">
              No open pay queries.
            </p>
          </div>
        ) : (
              <div className="dash-missed-list">
                {latestQueries.slice(0, 2).map((q) => {
                  const guard = q.user_name || 'Guard';
                  const cat = formatQueryCategory(q.category);
                  return (
                    <button
                      key={q.id}
                      type="button"
                      className="dash-query-row"
                      onClick={() => onNavigate(`/payroll/queries?ticket=${encodeURIComponent(q.id)}`)}
                    >
                      <span className="dash-query-guard" title={guard}>
                        {guard}
                      </span>
                      <span className="dash-query-cat" title={cat}>
                        {cat}
                      </span>
                      <span className="dash-query-age dash-num">
                        {formatAgeDays(q.age_days, q.created_at)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>
    );
  }
);

PayQueriesCard.displayName = 'PayQueriesCard';

export default PayQueriesCard;
