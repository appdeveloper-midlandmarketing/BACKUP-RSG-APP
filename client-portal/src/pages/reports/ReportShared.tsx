import React, { useEffect } from 'react';
import {
  AlertTriangle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Loader2,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  GuardHoursItem,
  LogEntriesByType,
  MonthComparisonMetric,
  PreviousMonthComparison,
  ReportExceptionItem,
  ReportIncidentItem,
  ReportSummary,
} from '../../types';
import {
  formatDateTimeInZone,
  formatPlainDate,
  formatTimeInZone,
  formatViewerLocalTooltip,
  formatWallClockRangeWithZone,
  resolveRecordTimeZone,
  type BranchTimeZoneMap,
} from '../../utils/timezone';

export interface LightboxImageItem {
  url: string;
  title: string;
}

// ── Summary Chips Row ──────────────────────────────────────────────────────
interface DeltaBadgeProps {
  metric: MonthComparisonMetric;
  higherIsBetter: boolean;
}

const DeltaChip: React.FC<DeltaBadgeProps> = ({ metric, higherIsBetter }) => {
  const { delta, percent_change } = metric;
  let tone = 'is-flat';
  if (delta !== 0) {
    const isPositiveGood = higherIsBetter ? delta > 0 : delta < 0;
    tone = isPositiveGood ? 'is-good' : 'is-bad';
  }
  const sign = delta > 0 ? '+' : '';
  const pctText =
    percent_change === null ? 'new' : `${percent_change > 0 ? '+' : ''}${percent_change.toFixed(1)}%`;

  return (
    <span
      className={`cp-rep-delta-pill cp-num ${tone}`}
      title={`Previous month: ${metric.previous}`}
    >
      {delta > 0 ? (
        <TrendingUp size={11} aria-hidden="true" />
      ) : delta < 0 ? (
        <TrendingDown size={11} aria-hidden="true" />
      ) : null}
      <span>
        {sign}
        {delta} ({pctText}) vs prev mo
      </span>
    </span>
  );
};

export const ReportSummaryChips: React.FC<{
  summary: ReportSummary;
  comparison?: PreviousMonthComparison;
}> = ({ summary, comparison }) => {
  const items: Array<{
    label: string;
    value: string;
    sub?: string;
    deltaNode?: React.ReactNode;
  }> = [
    {
      label: 'Shifts delivered',
      value: `${summary.shifts_delivered} of ${summary.shifts_planned}`,
      sub:
        summary.shifts_planned > 0
          ? `${Math.round((summary.shifts_delivered / summary.shifts_planned) * 100)}% fulfilled`
          : 'No planned shifts',
    },
    {
      label: 'Hours on site',
      value: `${summary.hours_on_site.toFixed(2)}h`,
      deltaNode: comparison ? (
        <DeltaChip metric={comparison.hours_on_site} higherIsBetter />
      ) : undefined,
    },
    {
      label: 'Guards on duty',
      value: String(summary.guards_on_duty),
    },
    {
      label: 'Late',
      value: String(summary.late_count),
      deltaNode: comparison ? (
        <DeltaChip metric={comparison.late} higherIsBetter={false} />
      ) : undefined,
    },
    {
      label: 'Not worked',
      value: String(summary.absent_count),
      deltaNode: comparison ? (
        <DeltaChip metric={comparison.absent} higherIsBetter={false} />
      ) : undefined,
    },
    {
      label: 'Log entries',
      value: String(summary.log_entries),
    },
    {
      label: 'Incidents',
      value: String(summary.incidents),
      deltaNode: comparison ? (
        <DeltaChip metric={comparison.incidents} higherIsBetter={false} />
      ) : undefined,
    },
  ];

  return (
    <section
      className="cp-rep-summary-grid cp-enter"
      style={{ '--stagger': 1 } as React.CSSProperties}
      aria-label="Report summary metrics"
    >
      {items.map((item) => (
        <div key={item.label} className="cp-rep-stat-chip">
          <div className="cp-rep-stat-label">
            <span>{item.label}</span>
          </div>
          <div className="cp-rep-stat-value cp-num">{item.value}</div>
          {item.sub && <div className="cp-rep-stat-sub cp-num">{item.sub}</div>}
          {item.deltaNode}
        </div>
      ))}
    </section>
  );
};

// ── Hours Per Guard (Horizontal Bars) ──────────────────────────────────────
export const HoursPerGuardCard: React.FC<{ items?: GuardHoursItem[]; periodLabel: string }> = ({
  items = [],
  periodLabel,
}) => {
  const safeItems = Array.isArray(items) ? items : [];
  const maxHours = Math.max(...safeItems.map((g) => g.hours_on_site ?? 0), 1);
  const summaryText =
    safeItems.length === 0
      ? `No guard hours recorded for ${periodLabel}.`
      : `Hours per guard for ${periodLabel}: ${safeItems
          .slice(0, 6)
          .map((g) => `${g.guard_name} ${(g.hours_on_site ?? 0).toFixed(2)} hours`)
          .join(', ')}.`;

  return (
    <section className="cp-card cp-enter" style={{ '--stagger': 4 } as React.CSSProperties} aria-label="Hours per guard">
      <div className="cp-panel-header">
        <div className="cp-panel-heading-min">
          <h2 className="cp-section-title">Hours per guard</h2>
          <p className="cp-section-sub">Total on-site hours recorded in this period</p>
        </div>
        <span className="cp-chip-neutral cp-num">{safeItems.length} guards</span>
      </div>

      <p className="cp-sr-only">{summaryText}</p>

      {safeItems.length === 0 ? (
        <p className="cp-section-sub">No guard attendance hours recorded for this period.</p>
      ) : (
        <div className="cp-rep-hbar-list">
          {safeItems.map((g) => {
            const hrs = g.hours_on_site ?? 0;
            const pct = Math.max(4, Math.min(100, Math.round((hrs / maxHours) * 100)));
            return (
              <div key={g.guard_name} className="cp-rep-hbar-row">
                <div className="cp-rep-hbar-head">
                  <span>{g.guard_name}</span>
                  <span className="cp-num">{hrs.toFixed(2)} hrs</span>
                </div>
                <div className="cp-rep-hbar-track" aria-hidden="true">
                  <div className="cp-rep-hbar-fill" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

// ── Log Entries by Type (SVG Donut + Legend) ───────────────────────────────
const DONUT_COLORS = [
  'var(--color-primary)',
  'var(--color-info)',
  'var(--color-success)',
  'var(--color-warning)',
  'var(--dash-text-muted)',
];

export const LogEntriesByTypeCard: React.FC<{ data: LogEntriesByType; periodLabel: string }> = ({
  data,
  periodLabel,
}) => {
  const entries = Object.entries(data.counts || {}).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((sum, [, v]) => sum + v, 0);

  const summaryText = !data.available
    ? data.unavailable_reason || 'Security log unavailable.'
    : total === 0
    ? `No security log entries recorded for ${periodLabel}.`
    : `Security log entries by type for ${periodLabel}: ${entries
        .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`)
        .join(', ')}.`;

  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  let runningOffset = 0;

  return (
    <section
      className="cp-card cp-enter"
      style={{ '--stagger': 5 } as React.CSSProperties}
      aria-label="Log entries by type"
    >
      <div className="cp-panel-header">
        <div className="cp-panel-heading-min">
          <h2 className="cp-section-title">Log entries by type</h2>
          <p className="cp-section-sub">Occurrence book activity breakdown</p>
        </div>
        <span className="cp-chip-neutral cp-num">{total} total</span>
      </div>

      <p className="cp-sr-only">{summaryText}</p>

      {!data.available ? (
        <div
          style={{
            padding: '12px 14px',
            borderRadius: '12px',
            background: 'var(--dash-inner-bg)',
            border: '1px solid var(--dash-inner-border)',
            fontSize: '12.5px',
            color: 'var(--dash-text-muted)',
          }}
        >
          {data.unavailable_reason || 'Security log data is currently unavailable.'}
        </div>
      ) : total === 0 ? (
        <p className="cp-section-sub">No security log entries recorded in this period.</p>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: '20px', flexWrap: 'wrap' }}>
          <svg
            width="120"
            height="120"
            viewBox="0 0 120 120"
            role="img"
            aria-label={summaryText}
            style={{ flexShrink: 0 }}
          >
            <circle
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke="var(--dash-track)"
              strokeWidth="14"
            />
            {entries.map(([key, count], idx) => {
              const frac = count / total;
              const dashLen = frac * circumference;
              const strokeDasharray = `${dashLen} ${circumference - dashLen}`;
              const strokeDashoffset = -runningOffset;
              runningOffset += dashLen;
              return (
                <circle
                  key={key}
                  cx="60"
                  cy="60"
                  r={radius}
                  fill="none"
                  stroke={DONUT_COLORS[idx % DONUT_COLORS.length]}
                  strokeWidth="14"
                  strokeDasharray={strokeDasharray}
                  strokeDashoffset={strokeDashoffset}
                  transform="rotate(-90 60 60)"
                />
              );
            })}
            <text
              x="60"
              y="58"
              textAnchor="middle"
              fill="var(--dash-text)"
              fontSize="18"
              fontWeight="800"
            >
              {total}
            </text>
            <text
              x="60"
              y="74"
              textAnchor="middle"
              fill="var(--dash-text-muted)"
              fontSize="10"
              fontWeight="600"
            >
              entries
            </text>
          </svg>

          <div style={{ flex: 1, minWidth: '170px', display: 'flex', flexDirection: 'column', gap: '7px' }}>
            {entries.map(([key, count], idx) => {
              const pct = Math.round((count / total) * 100);
              return (
                <div
                  key={key}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    fontSize: '12.5px',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                    <span
                      aria-hidden="true"
                      style={{
                        width: '9px',
                        height: '9px',
                        borderRadius: '999px',
                        backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length],
                      }}
                    />
                    <span style={{ textTransform: 'capitalize' }}>{key.replace(/_/g, ' ')}</span>
                  </span>
                  <span className="cp-num" style={{ fontWeight: 700 }}>
                    {count} <span style={{ color: 'var(--dash-text-muted)', fontWeight: 500 }}>({pct}%)</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};

// ── Incidents List Card ────────────────────────────────────────────────────
function getSeverityClass(severity: string): string {
  const s = (severity || '').toLowerCase();
  if (s === 'critical' || s === 'high') return 'badge-danger';
  if (s === 'medium') return 'badge-warning';
  return 'badge-info';
}

export const ReportIncidentsCard: React.FC<{
  incidents: ReportIncidentItem[];
  branchTzMap?: BranchTimeZoneMap;
  fallbackTz?: string;
  downloadingIncidentId: string | null;
  onDownloadIncidentPdf: (inc: ReportIncidentItem) => void;
  onOpenLightbox: (images: LightboxImageItem[], index: number) => void;
  showDate?: boolean;
}> = ({
  incidents,
  branchTzMap,
  fallbackTz,
  downloadingIncidentId,
  onDownloadIncidentPdf,
  onOpenLightbox,
  showDate = false,
}) => {
  return (
    <section className="cp-card cp-enter" style={{ '--stagger': 6 } as React.CSSProperties} aria-label="Incidents">
      <div className="cp-panel-header">
        <div className="cp-panel-heading-min">
          <div className="cp-panel-title-row">
            <ShieldAlert size={16} style={{ color: 'var(--color-primary)' }} aria-hidden="true" />
            <h2 className="cp-section-title">Approved &amp; closed incidents</h2>
          </div>
          <p className="cp-section-sub">Client-visible incident summaries and official PDFs</p>
        </div>
        <span className="cp-chip-neutral cp-num">{incidents.length}</span>
      </div>

      {incidents.length === 0 ? (
        <p className="cp-section-sub">No approved or closed incidents recorded for this period.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {incidents.map((inc) => {
            const isBusy = downloadingIncidentId === inc.id;
            const lightboxImages: LightboxImageItem[] = inc.photos.map((p) => ({
              url: p.download_url,
              title: `${inc.incident_number} • ${p.file_name}`,
            }));

            return (
              <article
                key={inc.id}
                style={{
                  padding: '12px 14px',
                  borderRadius: '14px',
                  background: 'var(--dash-inner-bg)',
                  border: '1px solid var(--dash-inner-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span className={`badge ${getSeverityClass(inc.severity)}`}>
                      {inc.severity}
                    </span>
                    <span style={{ fontWeight: 700, fontSize: '13px' }}>
                      {inc.category}
                    </span>
                    <span className="cp-chip-neutral cp-num">{inc.incident_number}</span>
                  </div>

                  <button
                    type="button"
                    className="cp-link-btn"
                    onClick={() => onDownloadIncidentPdf(inc)}
                    disabled={isBusy}
                    aria-label={`Download PDF for incident ${inc.incident_number}`}
                    style={{ borderColor: 'var(--dash-inner-border)' }}
                  >
                    {isBusy ? (
                      <Loader2 size={13} className="cp-spin" aria-hidden="true" />
                    ) : (
                      <FileText size={13} aria-hidden="true" />
                    )}
                    <span>PDF</span>
                  </button>
                </div>

                <div style={{ fontSize: '11.5px', color: 'var(--dash-text-muted)', display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  {(() => {
                    const incTz = resolveRecordTimeZone(inc, branchTzMap, fallbackTz);
                    const timeText = showDate
                      ? inc.time
                        ? formatDateTimeInZone(inc.time, incTz, { includeYear: true })
                        : `${formatPlainDate(inc.date, { includeYear: true })}, ${formatTimeInZone(inc.local_time, incTz, { refDate: inc.date })}`
                      : formatTimeInZone(inc.time || inc.local_time, incTz, { refDate: inc.date });
                    return (
                      <span className="cp-num" title={formatViewerLocalTooltip(inc.time)}>
                        <Clock size={11} style={{ verticalAlign: '-1px', marginRight: '4px' }} aria-hidden="true" />
                        {timeText}
                      </span>
                    );
                  })()}
                  <span>{inc.branch_name}</span>
                  <span style={{ textTransform: 'capitalize' }}>Status: {inc.status}</span>
                </div>

                <p style={{ margin: 0, fontSize: '12.5px', lineHeight: 1.45, color: 'var(--dash-text)' }}>
                  {inc.short_description}
                </p>

                {inc.photos.length > 0 && (
                  <div className="cp-rep-thumbs">
                    {inc.photos.map((photo, idx) => (
                      <button
                        key={photo.id}
                        type="button"
                        className="cp-rep-thumb-btn"
                        onClick={() => onOpenLightbox(lightboxImages, idx)}
                        aria-label={`Preview incident photo ${photo.file_name}`}
                      >
                        <img src={photo.download_url} alt={photo.file_name} loading="lazy" />
                      </button>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};

// ── Exceptions List Card (Late & Not Worked Only) ──────────────────────────
export const ReportExceptionsCard: React.FC<{
  exceptions: ReportExceptionItem[];
  branchTzMap?: BranchTimeZoneMap;
  fallbackTz?: string;
  showDate?: boolean;
}> = ({ exceptions, branchTzMap, fallbackTz, showDate = false }) => {
  return (
    <section className="cp-card cp-enter" style={{ '--stagger': 7 } as React.CSSProperties} aria-label="Exceptions">
      <div className="cp-panel-header">
        <div className="cp-panel-heading-min">
          <div className="cp-panel-title-row">
            <AlertTriangle size={16} style={{ color: 'var(--color-warning)' }} aria-hidden="true" />
            <h2 className="cp-section-title">Exceptions</h2>
          </div>
          <p className="cp-section-sub">Late arrivals and shifts not worked</p>
        </div>
        <span className="cp-chip-neutral cp-num">{exceptions.length}</span>
      </div>

      {exceptions.length === 0 ? (
        <p className="cp-section-sub">No late arrivals or unworked shifts in this period.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {exceptions.map((ex, idx) => {
            const isLate = ex.type === 'LATE';
            const exTz = resolveRecordTimeZone(ex, branchTzMap, fallbackTz);
            const schedLabel =
              ex.scheduled_start && ex.scheduled_end
                ? ` (${formatWallClockRangeWithZone(ex.scheduled_start, ex.scheduled_end, exTz, ex.date)})`
                : '';
            const actualInLabel = ex.actual_clock_in
              ? ` • In ${formatTimeInZone(ex.actual_clock_in, exTz)}`
              : '';
            return (
              <div
                key={`${ex.date}-${ex.branch_id}-${ex.guard_name}-${ex.type}-${idx}`}
                style={{
                  padding: '10px 12px',
                  borderRadius: '12px',
                  background: 'var(--dash-inner-bg)',
                  border: '1px solid var(--dash-inner-border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--dash-text)' }}>
                    {ex.guard_name}
                  </div>
                  <div
                    style={{ fontSize: '11.5px', color: 'var(--dash-text-muted)' }}
                    title={formatViewerLocalTooltip(ex.actual_clock_in)}
                  >
                    {showDate ? `${formatPlainDate(ex.date)} • ` : ''}
                    {ex.branch_name} • {ex.shift_name}
                    {schedLabel}
                    {actualInLabel}
                  </div>
                </div>

                <span
                  className={`cp-rep-status-chip cp-num ${isLate ? 'is-late' : 'is-not-worked'}`}
                >
                  {isLate
                    ? ex.late_minutes !== null
                      ? `Late ${ex.late_minutes} min`
                      : 'Late'
                    : 'Not worked'}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

// ── Keyboard Accessible Photo Lightbox ─────────────────────────────────────
export const ReportLightbox: React.FC<{
  images: LightboxImageItem[];
  index: number;
  onClose: () => void;
  onChangeIndex: (nextIndex: number) => void;
}> = ({ images, index, onClose, onChangeIndex }) => {
  const current = images[index];

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft' && images.length > 1) {
        e.preventDefault();
        onChangeIndex((index - 1 + images.length) % images.length);
      } else if (e.key === 'ArrowRight' && images.length > 1) {
        e.preventDefault();
        onChangeIndex((index + 1) % images.length);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [images.length, index, onChangeIndex, onClose]);

  if (!current) return null;

  return (
    <div
      className="cp-rep-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={`Image preview: ${current.title}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cp-rep-lightbox-panel">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
          <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--dash-text)' }}>
            {current.title} ({index + 1} / {images.length})
          </span>
          <button
            type="button"
            className="cp-icon-refresh"
            onClick={onClose}
            aria-label="Close image preview"
            autoFocus
          >
            <X size={16} />
          </button>
        </div>

        <img className="cp-rep-lightbox-img" src={current.url} alt={current.title} />

        {images.length > 1 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px' }}>
            <button
              type="button"
              className="cp-action-btn"
              onClick={() => onChangeIndex((index - 1 + images.length) % images.length)}
              aria-label="Previous image"
            >
              <ChevronLeft size={15} />
              <span>Previous</span>
            </button>
            <button
              type="button"
              className="cp-action-btn"
              onClick={() => onChangeIndex((index + 1) % images.length)}
              aria-label="Next image"
            >
              <span>Next</span>
              <ChevronRight size={15} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

// ── Calm Empty State + Nearby-Day Suggestions ──────────────────────────────
export const ReportEmptyState: React.FC<{
  title: string;
  description: string;
  suggestions: Array<{ label: string; onClick: () => void }>;
}> = ({ title, description, suggestions }) => (
  <section className="cp-card cp-enter" style={{ alignItems: 'center', textAlign: 'center', padding: '32px 20px' }}>
    <svg
      width="72"
      height="72"
      viewBox="0 0 72 72"
      fill="none"
      aria-hidden="true"
      style={{ opacity: 0.85 }}
    >
      <circle cx="36" cy="36" r="32" stroke="var(--dash-inner-border)" strokeWidth="2" />
      <rect x="21" y="23" width="30" height="26" rx="5" stroke="var(--dash-text-muted)" strokeWidth="1.8" />
      <path d="M21 31H51" stroke="var(--dash-inner-border)" strokeWidth="1.8" />
      <circle cx="36" cy="40" r="3" fill="var(--color-primary)" />
    </svg>

    <div style={{ maxWidth: '460px' }}>
      <h2 className="cp-section-title">{title}</h2>
      <p className="cp-section-sub" style={{ marginTop: '6px', fontSize: '13px' }}>
        {description}
      </p>
    </div>

    {suggestions.length > 0 && (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
        {suggestions.map((s) => (
          <button key={s.label} type="button" className="cp-action-btn" onClick={s.onClick}>
            <Calendar size={14} aria-hidden="true" />
            <span>{s.label}</span>
          </button>
        ))}
      </div>
    )}
  </section>
);

// ── Error State ────────────────────────────────────────────────────────────
const isDevBuild = Boolean(import.meta.env?.DEV);

export const ReportErrorState: React.FC<{
  title?: string;
  message: string;
  failingPath?: string;
  onRetry?: () => void;
}> = ({ title = 'This report is not available right now', message, failingPath, onRetry }) => (
  <section
    className="cp-card"
    role="alert"
    style={{
      borderColor: 'var(--color-danger)',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: '12px',
    }}
  >
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
      <AlertTriangle size={18} style={{ color: 'var(--color-danger)', flexShrink: 0 }} aria-hidden="true" />
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--dash-text)' }}>
          {title}
        </div>
        <div style={{ fontSize: '12.5px', color: 'var(--dash-text-muted)', wordBreak: 'break-word' }}>
          {message}
        </div>
        {isDevBuild && failingPath && (
          <div
            className="cp-num"
            style={{
              marginTop: '4px',
              fontSize: '11.5px',
              fontFamily: 'monospace',
              color: 'var(--dash-text-muted)',
              wordBreak: 'break-all',
            }}
          >
            Failing path (dev): {failingPath}
          </div>
        )}
      </div>
    </div>

    {onRetry && (
      <button type="button" className="cp-retry-btn" onClick={onRetry}>
        <RefreshCw size={13} style={{ marginRight: '6px', verticalAlign: '-2px' }} aria-hidden="true" />
        Retry
      </button>
    )}
  </section>
);

// ── Layout-Matched Loading Skeletons ───────────────────────────────────────
export const ReportLoadingSkeleton: React.FC<{ mode: 'daily' | 'weekly' | 'monthly' }> = ({
  mode,
}) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }} aria-label="Loading report">
    <div className="cp-rep-summary-grid">
      {Array.from({ length: 7 }).map((_, i) => (
        <div key={i} className="cp-rep-stat-chip">
          <div className="cp-skel" style={{ width: '65%', height: '12px' }} />
          <div className="cp-skel" style={{ width: '52%', height: '24px', marginTop: '4px' }} />
        </div>
      ))}
    </div>

    {mode === 'daily' ? (
      <>
        <div className="cp-card">
          <div className="cp-skel" style={{ width: '180px', height: '18px' }} />
          <div className="cp-skel" style={{ width: '100%', height: '84px' }} />
          <div className="cp-skel" style={{ width: '100%', height: '140px' }} />
        </div>
        <div className="cp-rep-two-col">
          <div className="cp-card">
            <div className="cp-skel" style={{ width: '160px', height: '18px' }} />
            <div className="cp-skel" style={{ width: '100%', height: '220px' }} />
          </div>
          <div className="cp-card">
            <div className="cp-skel" style={{ width: '140px', height: '18px' }} />
            <div className="cp-skel" style={{ width: '100%', height: '220px' }} />
          </div>
        </div>
      </>
    ) : (
      <>
        <div className="cp-card">
          <div className="cp-skel" style={{ width: '210px', height: '18px' }} />
          <div className="cp-skel" style={{ width: '100%', height: '170px' }} />
        </div>
        <div className="cp-rep-two-col-equal">
          <div className="cp-card">
            <div className="cp-skel" style={{ width: '150px', height: '18px' }} />
            <div className="cp-skel" style={{ width: '100%', height: '180px' }} />
          </div>
          <div className="cp-card">
            <div className="cp-skel" style={{ width: '170px', height: '18px' }} />
            <div className="cp-skel" style={{ width: '100%', height: '180px' }} />
          </div>
        </div>
      </>
    )}
  </div>
);
