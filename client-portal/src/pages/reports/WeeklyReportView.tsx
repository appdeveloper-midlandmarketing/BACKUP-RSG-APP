import React from 'react';
import { ArrowUpRight, FileText, Loader2 } from 'lucide-react';
import type { ReportIncidentItem, WeeklyReportResponse } from '../../types';
import { formatDayShort } from './reportUtils';
import { SectionErrorBoundary } from '../../components/common/ErrorBoundary';
import {
  HoursPerGuardCard,
  LogEntriesByTypeCard,
  ReportExceptionsCard,
  ReportIncidentsCard,
  ReportSummaryChips,
  type LightboxImageItem,
} from './ReportShared';
import type { BranchTimeZoneMap } from '../../utils/timezone';

export interface WeeklyReportViewProps {
  report: WeeklyReportResponse;
  branchTzMap?: BranchTimeZoneMap;
  fallbackTz?: string;
  todayStr: string;
  sectionResetKey: string;
  onRetry: () => void;
  downloadingIncidentId: string | null;
  downloadingDayPdf: string | null;
  onSelectDay: (dateStr: string) => void;
  onDownloadDayPdf: (dateStr: string) => void;
  onDownloadIncidentPdf: (inc: ReportIncidentItem) => void;
  onOpenLightbox: (images: LightboxImageItem[], index: number) => void;
}

const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const WeeklyReportView: React.FC<WeeklyReportViewProps> = ({
  report,
  branchTzMap,
  fallbackTz,
  todayStr,
  sectionResetKey,
  onRetry,
  downloadingIncidentId,
  downloadingDayPdf,
  onSelectDay,
  onDownloadDayPdf,
  onDownloadIncidentPdf,
  onOpenLightbox,
}) => {
  const daysList = Array.isArray(report.days) ? report.days : [];
  const maxDayHours = Math.max(...daysList.map((d) => d.summary?.hours_on_site ?? 0), 1);

  const chartSummaryText = `Hours on site per day for week ${report.week_start} to ${report.week_end}: ${daysList
    .map((d) => `${formatDayShort(d.date)}: ${(d.summary?.hours_on_site ?? 0).toFixed(2)} hours`)
    .join(', ')}.`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <SectionErrorBoundary sectionName="Summary metrics" resetKey={sectionResetKey} onRetry={onRetry}>
        <ReportSummaryChips summary={report.summary} />
      </SectionErrorBoundary>

      {/* Two-Column Top: Daily Hours Bar Chart & Day-by-Day Table */}
      <div className="cp-rep-two-col">
        {/* Bar Chart: Hours on site per day */}
        <SectionErrorBoundary sectionName="Hours on site per day chart" resetKey={sectionResetKey} onRetry={onRetry}>
          <section
            className="cp-card cp-enter"
            style={{ '--stagger': 2 } as React.CSSProperties}
            aria-label="Hours on site per day"
          >
            <div className="cp-panel-header">
              <div className="cp-panel-heading-min">
                <div className="cp-panel-title-row">
                  <h2 className="cp-section-title">Hours on site per day</h2>
                  {report.isPartial && (
                    <span className="cp-chip-neutral is-warn">Partial week</span>
                  )}
                </div>
                <p className="cp-section-sub">Monday to Sunday • click a day bar to drill down</p>
              </div>
              <span className="cp-chip-neutral cp-num">{report.summary.hours_on_site.toFixed(2)}h total</span>
            </div>

            <p className="cp-sr-only">{chartSummaryText}</p>

            <div className="cp-rep-vchart" role="list" aria-label="Daily hours bar chart">
              {daysList.map((d, idx) => {
                const isToday = d.date === todayStr;
                const isFuture = d.date > todayStr;
                const pct =
                  d.summary.hours_on_site > 0
                    ? Math.max(6, Math.round((d.summary.hours_on_site / maxDayHours) * 100))
                    : 0;
                return (
                  <button
                    key={d.date}
                    type="button"
                    role="listitem"
                    disabled={isFuture}
                    className={`cp-rep-vchart-col${isToday ? ' is-today' : ''}${d.isPartial ? ' is-partial' : ''}`}
                    style={isFuture ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
                    onClick={() => !isFuture && onSelectDay(d.date)}
                    aria-label={`${formatDayShort(d.date)}: ${d.summary.hours_on_site.toFixed(2)} hours${isToday ? ' (Today)' : ''}. Open daily report`}
                  >
                    <span className="cp-num" style={{ fontSize: '11px', fontWeight: 700 }}>
                      {d.summary.hours_on_site.toFixed(1)}h
                    </span>
                    <div className="cp-rep-vchart-track">
                      {pct > 0 && (
                        <div
                          className="cp-rep-vchart-fill cp-rep-bar-col-fill"
                          style={{ height: `${pct}%` }}
                        />
                      )}
                    </div>
                    <span style={{ fontSize: '11px', fontWeight: isToday ? 800 : 600 }}>
                      {WEEKDAY_SHORT[idx] || d.date.slice(8)}
                    </span>
                    <span className="cp-num" style={{ fontSize: '10px', color: 'var(--dash-text-muted)' }}>
                      {d.date.slice(8)}/{d.date.slice(5, 7)}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </SectionErrorBoundary>

        {/* Day-by-Day Table */}
        <SectionErrorBoundary sectionName="Day-by-day summary" resetKey={sectionResetKey} onRetry={onRetry}>
          <section
            className="cp-card cp-enter"
            style={{ '--stagger': 3 } as React.CSSProperties}
            aria-label="Day by day breakdown"
          >
            <div className="cp-panel-header">
              <div className="cp-panel-heading-min">
                <h2 className="cp-section-title">Day-by-day summary</h2>
                <p className="cp-section-sub">Click any day to open its Daily report</p>
              </div>
            </div>

            <div className="cp-rep-table-wrap">
              <table className="cp-rep-table">
                <thead>
                  <tr>
                    <th>Day</th>
                    <th>Hours</th>
                    <th>Late</th>
                    <th>Not worked</th>
                    <th>Logs</th>
                    <th>Incidents</th>
                    <th aria-label="PDF export" />
                  </tr>
                </thead>
                <tbody>
                  {daysList.map((d) => {
                    const isFuture = d.date > todayStr;
                    const isToday = d.date === todayStr;
                    const pdfBusy = downloadingDayPdf === d.date;
                    return (
                      <tr
                        key={d.date}
                        className={isFuture ? undefined : 'is-clickable'}
                        onClick={() => !isFuture && onSelectDay(d.date)}
                        style={isFuture ? { opacity: 0.45 } : undefined}
                      >
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontWeight: isToday ? 800 : 600 }}>
                              {formatDayShort(d.date)}
                            </span>
                            {isToday && <span className="cp-live-chip">Today</span>}
                            {!isFuture && (
                              <ArrowUpRight size={13} style={{ color: 'var(--dash-text-muted)' }} aria-hidden="true" />
                            )}
                          </div>
                        </td>
                        <td className="cp-num" style={{ fontWeight: 700 }}>
                          {d.summary.hours_on_site.toFixed(2)}h
                        </td>
                        <td className="cp-num">{d.summary.late_count}</td>
                        <td className="cp-num">{d.summary.absent_count}</td>
                        <td className="cp-num">{d.summary.log_entries}</td>
                        <td className="cp-num">{d.summary.incidents}</td>
                        <td style={{ textAlign: 'right' }}>
                          {!isFuture && (
                            <button
                              type="button"
                              className="cp-link-btn"
                              disabled={pdfBusy}
                              aria-label={`Download PDF for ${formatDayShort(d.date)}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                onDownloadDayPdf(d.date);
                              }}
                            >
                              {pdfBusy ? (
                                <Loader2 size={12} className="cp-spin" aria-hidden="true" />
                              ) : (
                                <FileText size={12} aria-hidden="true" />
                              )}
                              <span>PDF</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card Fallback */}
            <div className="cp-rep-mobile-cards">
              {daysList.map((d) => {
                const isFuture = d.date > todayStr;
                const isToday = d.date === todayStr;
                const pdfBusy = downloadingDayPdf === d.date;
                return (
                  <div
                    key={`m-${d.date}`}
                    className={`cp-rep-mobile-card${isFuture ? '' : ' is-clickable'}`}
                    style={isFuture ? { opacity: 0.45 } : undefined}
                    onClick={() => !isFuture && onSelectDay(d.date)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontWeight: 700 }}>
                        {formatDayShort(d.date)} {isToday ? '• Today' : ''}
                      </span>
                      {!isFuture && (
                        <button
                          type="button"
                          className="cp-link-btn"
                          disabled={pdfBusy}
                          onClick={(e) => {
                            e.stopPropagation();
                            onDownloadDayPdf(d.date);
                          }}
                        >
                          <FileText size={12} aria-hidden="true" />
                          <span>PDF</span>
                        </button>
                      )}
                    </div>
                    <div className="cp-rep-mobile-card-grid cp-num">
                      <div>Hours: <strong>{d.summary.hours_on_site.toFixed(2)}h</strong></div>
                      <div>Late: <strong>{d.summary.late_count}</strong></div>
                      <div>Not worked: <strong>{d.summary.absent_count}</strong></div>
                      <div>Logs / Inc: <strong>{d.summary.log_entries} / {d.summary.incidents}</strong></div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </SectionErrorBoundary>
      </div>

      {/* Hours Per Guard & Log Entries by Type */}
      <div className="cp-rep-two-col-equal">
        <SectionErrorBoundary sectionName="Hours per guard" resetKey={sectionResetKey} onRetry={onRetry}>
          <HoursPerGuardCard items={report.hours_per_guard} periodLabel={`${report.week_start} to ${report.week_end}`} />
        </SectionErrorBoundary>
        <SectionErrorBoundary sectionName="Log entries by type chart" resetKey={sectionResetKey} onRetry={onRetry}>
          <LogEntriesByTypeCard data={report.log_entries_by_type} periodLabel={`${report.week_start} to ${report.week_end}`} />
        </SectionErrorBoundary>
      </div>

      {/* Incidents & Exceptions */}
      <div className="cp-rep-two-col-equal">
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
        <SectionErrorBoundary sectionName="Exceptions" resetKey={sectionResetKey} onRetry={onRetry}>
          <ReportExceptionsCard
            exceptions={report.exceptions}
            branchTzMap={branchTzMap}
            fallbackTz={fallbackTz}
            showDate
          />
        </SectionErrorBoundary>
      </div>
    </div>
  );
};
