import React from 'react';
import { FileText, Loader2 } from 'lucide-react';
import type { MonthlyReportResponse, ReportIncidentItem } from '../../types';
import {
  formatDayShort,
  formatLongMonthLabel,
  formatWeekBreadcrumbLabel,
  getDayOfWeekPlain,
  getMondayOfWeek,
  isValidPlainDate,
} from './reportUtils';
import { SectionErrorBoundary } from '../../components/common/ErrorBoundary';
import {
  HoursPerGuardCard,
  LogEntriesByTypeCard,
  ReportIncidentsCard,
  ReportSummaryChips,
  type LightboxImageItem,
} from './ReportShared';
import type { BranchTimeZoneMap } from '../../utils/timezone';

export interface MonthlyReportViewProps {
  report: MonthlyReportResponse;
  branchTzMap?: BranchTimeZoneMap;
  fallbackTz?: string;
  todayStr: string;
  minWeekStart: string;
  sectionResetKey: string;
  onRetry: () => void;
  downloadingIncidentId: string | null;
  downloadingWeekPdf: string | null;
  onSelectWeek: (weekStart: string) => void;
  onSelectDay: (dateStr: string) => void;
  onDownloadWeekPdf: (weekStart: string) => void;
  onDownloadIncidentPdf: (inc: ReportIncidentItem) => void;
  onOpenLightbox: (images: LightboxImageItem[], index: number) => void;
}

const HEATMAP_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const MonthlyReportView: React.FC<MonthlyReportViewProps> = ({
  report,
  branchTzMap,
  fallbackTz,
  todayStr,
  minWeekStart,
  sectionResetKey,
  onRetry,
  downloadingIncidentId,
  downloadingWeekPdf,
  onSelectWeek,
  onSelectDay,
  onDownloadWeekPdf,
  onDownloadIncidentPdf,
  onOpenLightbox,
}) => {
  const weeksList = Array.isArray(report.weeks) ? report.weeks : [];
  const daysList = Array.isArray(report.days) ? report.days : [];
  const maxWeekHours = Math.max(...weeksList.map((w) => w.summary?.hours_on_site ?? 0), 1);
  const firstDayDow = isValidPlainDate(report.start_date) ? getDayOfWeekPlain(report.start_date) : 1; // 0=Sun..6=Sat
  const leadingEmptySlots = firstDayDow === 0 ? 6 : firstDayDow - 1;

  const weekChartSummary = `Weekly hours on site for ${formatLongMonthLabel(report.month)}: ${weeksList
    .map(
      (w) =>
        `Week ${w.week_number} (${w.start_date} to ${w.end_date}${w.isPartial ? ', partial' : ''}): ${w.summary.hours_on_site.toFixed(2)} hours`
    )
    .join(', ')}.`;

  const heatmapSummary = `Daily activity calendar for ${formatLongMonthLabel(report.month)}: ${daysList.length} days total, ${report.summary.incidents} incidents, ${report.summary.absent_count} unworked shifts.`;

  const resolveDrillWeekMonday = (startDate: string): string => {
    const mon = isValidPlainDate(startDate) ? getMondayOfWeek(startDate) : minWeekStart;
    if (mon < minWeekStart) return minWeekStart;
    return mon;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <SectionErrorBoundary sectionName="Summary metrics" resetKey={sectionResetKey} onRetry={onRetry}>
        <ReportSummaryChips summary={report.summary} comparison={report.previous_month_comparison} />
      </SectionErrorBoundary>

      {/* Two-Column Top: Week-by-Week Bar Chart & Calendar Heatmap */}
      <div className="cp-rep-two-col-equal">
        {/* Week-by-Week Bar Chart */}
        <SectionErrorBoundary sectionName="Week-by-week chart" resetKey={sectionResetKey} onRetry={onRetry}>
          <section
            className="cp-card cp-enter"
            style={{ '--stagger': 2 } as React.CSSProperties}
            aria-label="Week by week hours"
          >
            <div className="cp-panel-header">
              <div className="cp-panel-heading-min">
                <h2 className="cp-section-title">Week-by-week breakdown</h2>
                <p className="cp-section-sub">Weeks clipped to month • click a week to open Weekly report</p>
              </div>
              <span className="cp-chip-neutral cp-num">{weeksList.length} weeks</span>
            </div>

            <p className="cp-sr-only">{weekChartSummary}</p>

            <div
              className="cp-rep-vchart"
              style={{ gridTemplateColumns: `repeat(${Math.max(1, weeksList.length)}, minmax(0, 1fr))` }}
              role="list"
              aria-label="Weekly hours bar chart"
            >
              {weeksList.map((w) => {
                const targetMonday = resolveDrillWeekMonday(w.start_date);
                const isFutureWeek = targetMonday > todayStr;
                const pct =
                  w.summary.hours_on_site > 0
                    ? Math.max(6, Math.round((w.summary.hours_on_site / maxWeekHours) * 100))
                    : 0;

                return (
                  <button
                    key={w.week_number}
                    type="button"
                    role="listitem"
                    disabled={isFutureWeek}
                    className={`cp-rep-vchart-col${w.isPartial ? ' is-partial' : ''}`}
                    style={isFutureWeek ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
                    onClick={() => !isFutureWeek && onSelectWeek(targetMonday)}
                    aria-label={`${formatWeekBreadcrumbLabel(w.start_date, w.end_date)}: ${w.summary.hours_on_site.toFixed(2)} hours${w.isPartial ? ' (Partial)' : ''}. Open weekly report`}
                  >
                    <span className="cp-num" style={{ fontSize: '11px', fontWeight: 700 }}>
                      {w.summary.hours_on_site.toFixed(1)}h
                    </span>
                    <div className="cp-rep-vchart-track">
                      {pct > 0 && (
                        <div
                          className="cp-rep-vchart-fill cp-rep-bar-col-fill"
                          style={{ height: `${pct}%` }}
                        />
                      )}
                    </div>
                    <span style={{ fontSize: '11px', fontWeight: 700 }}>
                      W{w.week_number}
                    </span>
                    <span style={{ fontSize: '10px', color: 'var(--dash-text-muted)' }}>
                      {w.start_date.slice(8)}–{w.end_date.slice(8)}
                      {w.isPartial ? ' (P)' : ''}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Compact Week Rows with PDF Quick Action for full Mon–Sun weeks */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
              {weeksList.map((w) => {
                const targetMonday = resolveDrillWeekMonday(w.start_date);
                const isFutureWeek = targetMonday > todayStr;
                const canExportExactWeek = !w.is_clipped && !isFutureWeek;
                const pdfBusy = downloadingWeekPdf === targetMonday;

                return (
                  <div
                    key={`row-${w.week_number}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      padding: '7px 10px',
                      borderRadius: '10px',
                      background: 'var(--dash-inner-bg)',
                      border: '1px solid var(--dash-inner-border)',
                      fontSize: '12px',
                    }}
                  >
                    <button
                      type="button"
                      disabled={isFutureWeek}
                      onClick={() => !isFutureWeek && onSelectWeek(targetMonday)}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--dash-text)',
                        padding: 0,
                        cursor: isFutureWeek ? 'not-allowed' : 'pointer',
                        textAlign: 'left',
                        fontWeight: 600,
                      }}
                    >
                      W{w.week_number}: {formatWeekBreadcrumbLabel(w.start_date, w.end_date)}{' '}
                      {w.isPartial && (
                        <span className="cp-chip-neutral is-warn" style={{ marginLeft: '4px' }}>
                          Partial
                        </span>
                      )}
                    </button>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                      <span className="cp-num" style={{ fontWeight: 700 }}>
                        {w.summary.hours_on_site.toFixed(1)}h
                      </span>
                      {canExportExactWeek && (
                        <button
                          type="button"
                          className="cp-link-btn"
                          disabled={pdfBusy}
                          aria-label={`Download PDF for Week ${w.week_number}`}
                          onClick={() => onDownloadWeekPdf(targetMonday)}
                        >
                          {pdfBusy ? (
                            <Loader2 size={12} className="cp-spin" aria-hidden="true" />
                          ) : (
                            <FileText size={12} aria-hidden="true" />
                          )}
                          <span>PDF</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </SectionErrorBoundary>

        {/* Month Calendar Heatmap */}
        <SectionErrorBoundary sectionName="Activity calendar" resetKey={sectionResetKey} onRetry={onRetry}>
          <section
            className="cp-card cp-enter"
            style={{ '--stagger': 3 } as React.CSSProperties}
            aria-label="Month activity calendar"
          >
            <div className="cp-panel-header">
              <div className="cp-panel-heading-min">
                <h2 className="cp-section-title">Daily activity calendar</h2>
                <p className="cp-section-sub">
                  Colored by hours &amp; logs • red dot marks incident or absence • click a day
                </p>
              </div>
              <span className="cp-chip-neutral cp-num">{daysList.length} days</span>
            </div>

            <p className="cp-sr-only">{heatmapSummary}</p>

            <div className="cp-rep-heatmap-head" aria-hidden="true">
              {HEATMAP_HEADERS.map((h) => (
                <div key={h}>{h}</div>
              ))}
            </div>

            <div className="cp-rep-heatmap-grid" role="grid" aria-label="Monthly calendar heatmap">
              {Array.from({ length: leadingEmptySlots }).map((_, idx) => (
                <div key={`empty-${idx}`} aria-hidden="true" />
              ))}
              {daysList.map((d) => {
                const isFuture = d.date > todayStr;
                const isToday = d.date === todayStr;
                const hasAlertDot = d.summary.incidents > 0 || d.summary.absent_count > 0;
                const activityScore = d.summary.hours_on_site + d.summary.log_entries * 0.5;
                const levelCls =
                  activityScore >= 8 ? 'is-l2' : activityScore > 0 ? 'is-l1' : '';

                return (
                  <button
                    key={d.date}
                    type="button"
                    disabled={isFuture}
                    className={`cp-rep-heatmap-cell ${levelCls}${isToday ? ' is-today' : ''}`}
                    style={isFuture ? { opacity: 0.35, cursor: 'not-allowed' } : undefined}
                    onClick={() => !isFuture && onSelectDay(d.date)}
                    title={`${formatDayShort(d.date)}: ${d.summary.hours_on_site.toFixed(1)}h, ${d.summary.log_entries} logs, ${d.summary.incidents} incidents, ${d.summary.absent_count} absent`}
                    aria-label={`${formatDayShort(d.date)}: ${d.summary.hours_on_site.toFixed(1)} hours, ${d.summary.log_entries} logs${hasAlertDot ? ', has incident or absence' : ''}. Open daily report`}
                  >
                    <span className="cp-num" style={{ fontSize: '12px', fontWeight: isToday ? 800 : 700 }}>
                      {Number(d.date.slice(8, 10)) || ''}
                    </span>
                    {hasAlertDot && <span className="cp-rep-heatmap-dot" aria-hidden="true" />}
                    <span className="cp-num" style={{ fontSize: '10px', color: 'var(--dash-text-muted)' }}>
                      {d.summary.hours_on_site > 0 ? `${d.summary.hours_on_site.toFixed(0)}h` : '—'}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </SectionErrorBoundary>
      </div>

      {/* Hours Per Guard & Log Entries by Type */}
      <div className="cp-rep-two-col-equal">
        <SectionErrorBoundary sectionName="Hours per guard" resetKey={sectionResetKey} onRetry={onRetry}>
          <HoursPerGuardCard items={report.hours_per_guard} periodLabel={formatLongMonthLabel(report.month)} />
        </SectionErrorBoundary>
        <SectionErrorBoundary sectionName="Log entries by type chart" resetKey={sectionResetKey} onRetry={onRetry}>
          <LogEntriesByTypeCard data={report.log_entries_by_type} periodLabel={formatLongMonthLabel(report.month)} />
        </SectionErrorBoundary>
      </div>

      {/* Incidents List */}
      <SectionErrorBoundary sectionName="Incidents" resetKey={sectionResetKey} onRetry={onRetry}>
        <ReportIncidentsCard
          incidents={report.incidents}
          branchTzMap={branchTzMap}
          fallbackTz={fallbackTz}
          downloadingIncidentId={downloadingIncidentId}
          onDownloadIncidentPdf={onDownloadIncidentPdf}
          onOpenLightbox={onOpenLightbox}
          showDate
        />
      </SectionErrorBoundary>
    </div>
  );
};
