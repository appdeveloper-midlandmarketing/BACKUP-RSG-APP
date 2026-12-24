import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Camera,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  DoorClosed,
  FileText,
  Flame,
  KeyRound,
  Package,
  Search,
  Truck,
  UserCheck,
} from 'lucide-react';
import type {
  DailyReportResponse,
  GuardCoverageTimeline,
  ReportIncidentItem,
  SecurityLogEntry,
  WorkingTimeRow,
  WorkingTimeStatus,
} from '../../types';
import { getInitials } from './reportUtils';
import { SectionErrorBoundary } from '../../components/common/ErrorBoundary';
import {
  ReportExceptionsCard,
  ReportIncidentsCard,
  ReportSummaryChips,
  type LightboxImageItem,
} from './ReportShared';
import {
  FALLBACK_BRANCH_TIMEZONE,
  formatBranchZoneName,
  formatTimeInZone,
  formatViewerLocalTooltip,
  formatWallClockRangeWithZone,
  getBranchTimeZone,
  getLocalPartsInZone,
  getShortZoneLabel,
  resolveRecordTimeZone,
  type BranchTimeZoneMap,
} from '../../utils/timezone';

interface LogTypeMeta {
  label: string;
  tone: 'info' | 'success' | 'warn' | 'danger' | 'neutral';
  dotColor: string;
  Icon: React.FC<{ size?: number }>;
}

const LOG_TYPE_META: Record<string, LogTypeMeta> = {
  visitor: { label: 'Visitor', tone: 'info', dotColor: 'var(--color-info)', Icon: UserCheck },
  vehicle: { label: 'Vehicle', tone: 'neutral', dotColor: 'var(--dash-text-muted)', Icon: Truck },
  delivery: { label: 'Delivery', tone: 'success', dotColor: 'var(--color-success)', Icon: Package },
  cctv_check: { label: 'CCTV check', tone: 'info', dotColor: 'var(--color-info)', Icon: Camera },
  keys: { label: 'Keys', tone: 'warn', dotColor: 'var(--color-warning)', Icon: KeyRound },
  fire_alarm: { label: 'Fire alarm', tone: 'danger', dotColor: 'var(--color-danger)', Icon: Flame },
  gate: { label: 'Gate', tone: 'neutral', dotColor: 'var(--dash-text-muted)', Icon: DoorClosed },
  hazard: { label: 'Hazard', tone: 'warn', dotColor: 'var(--color-warning)', Icon: AlertTriangle },
  instruction: { label: 'Instruction', tone: 'info', dotColor: 'var(--color-info)', Icon: Bell },
  other: { label: 'Other', tone: 'neutral', dotColor: 'var(--dash-text-muted)', Icon: ClipboardList },
};

function getLogMeta(type: string, fallbackLabel?: string): LogTypeMeta {
  return (
    LOG_TYPE_META[type] || {
      label: fallbackLabel || type.replace(/_/g, ' '),
      tone: 'neutral',
      dotColor: 'var(--dash-text-muted)',
      Icon: ClipboardList,
    }
  );
}

function getWorkingStatusInfo(row: WorkingTimeRow): {
  label: string;
  cls: string;
  pulsing?: boolean;
} {
  switch (row.status) {
    case 'ON_TIME':
      return { label: 'On time', cls: 'is-on-time' };
    case 'LATE':
      return {
        label: row.late_minutes !== null ? `Late ${row.late_minutes} min` : 'Late',
        cls: 'is-late',
      };
    case 'LEFT_EARLY':
      return { label: 'Left early', cls: 'is-left-early' };
    case 'NOT_WORKED':
      return { label: 'Not worked', cls: 'is-not-worked' };
    case 'NO_CLOCK_OUT':
      return { label: 'No clock-out', cls: 'is-no-clock-out' };
    case 'ON_DUTY':
      return { label: 'On duty', cls: 'is-on-duty', pulsing: true };
  }
}

function getCoverageBarClass(status: WorkingTimeStatus): string {
  if (status === 'ON_DUTY') return 'is-duty';
  if (status === 'LATE') return 'is-late';
  if (status === 'LEFT_EARLY') return 'is-early';
  if (status === 'NO_CLOCK_OUT' || status === 'NOT_WORKED') return 'is-missing';
  return '';
}

const HOUR_TICKS = [0, 3, 6, 9, 12, 15, 18, 21, 24];

const CoverageTimeline: React.FC<{
  coverage: GuardCoverageTimeline[];
  isPartial: boolean;
  timeZone: string;
  reportDate: string;
}> = ({ coverage, isPartial, timeZone, reportDate }) => {
  const nowParts = getLocalPartsInZone(new Date(), timeZone);
  const nowMin = nowParts.minutesSinceMidnight;
  const nowPct = Math.min(100, Math.max(0, (nowMin / 1440) * 100));
  const zoneLabel = getShortZoneLabel(timeZone);

  if (coverage.length === 0) return null;

  const summaryText = `24 hour guard coverage timeline (${zoneLabel}) for ${coverage.length} guards: ${coverage
    .map(
      (g) =>
        `${g.guard_name} (${g.ranges
          .map((r) => {
            const s = formatTimeInZone(r.start || r.local_start, timeZone, { refDate: reportDate });
            const e = r.end || r.local_end
              ? formatTimeInZone(r.end || r.local_end, timeZone, { refDate: reportDate })
              : r.is_ongoing
              ? 'now'
              : 'missing';
            return `${s} to ${e}`;
          })
          .join(', ')})`
    )
    .join('; ')}.`;

  const currentBranchTimeStr = `${String(nowParts.hour).padStart(2, '0')}:${String(nowParts.minute).padStart(2, '0')} ${zoneLabel}`;

  return (
    <div className="cp-rep-timeline-box" role="region" aria-label={`24 hour coverage timeline (${zoneLabel})`}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <span className="cp-micro-label">24-hour coverage timeline ({zoneLabel})</span>
        {isPartial && (
          <span
            className="cp-section-sub cp-num"
            style={{ margin: 0 }}
            title={formatViewerLocalTooltip(new Date())}
          >
            Red line indicates branch time ({currentBranchTimeStr})
          </span>
        )}
      </div>
      <p className="cp-sr-only">{summaryText}</p>

      <div className="cp-rep-timeline-axis" aria-hidden="true">
        <div />
        <div className="cp-rep-timeline-ticks">
          {HOUR_TICKS.map((h) => (
            <span
              key={h}
              className="cp-rep-timeline-tick cp-num"
              style={{ left: `${(h / 24) * 100}%` }}
            >
              {String(h).padStart(2, '0')}
            </span>
          ))}
        </div>
      </div>

      {coverage.map((guard) => (
        <div key={guard.guard_name} className="cp-rep-timeline-row">
          <span className="cp-rep-timeline-guard" title={guard.guard_name}>
            {guard.guard_name}
          </span>
          <div className="cp-rep-timeline-track">
            {isPartial && (
              <div
                className="cp-rep-timeline-now"
                style={{ left: `${nowPct}%` }}
                title={`Current branch time: ${currentBranchTimeStr}`}
              />
            )}
            {guard.ranges.map((r, idx) => {
              const startClamped = Math.max(0, Math.min(1440, r.start_minute));
              const endRaw = r.end_minute !== null ? r.end_minute : Math.min(1440, startClamped + 30);
              const endClamped = Math.max(startClamped + 15, Math.min(1440, endRaw));
              const leftPct = (startClamped / 1440) * 100;
              const widthPct = Math.max(1.5, ((endClamped - startClamped) / 1440) * 100);
              const startLbl = formatTimeInZone(r.start || r.local_start, timeZone, { refDate: reportDate });
              const endLbl =
                r.end || r.local_end
                  ? formatTimeInZone(r.end || r.local_end, timeZone, { refDate: reportDate })
                  : r.is_ongoing
                  ? 'On duty'
                  : 'No clock-out';
              const viewerStart = formatViewerLocalTooltip(r.start);
              const barTitle = viewerStart
                ? `${r.shift_name}: ${startLbl} – ${endLbl} (${viewerStart})`
                : `${r.shift_name}: ${startLbl} – ${endLbl}`;
              return (
                <div
                  key={`${guard.guard_name}-${idx}`}
                  className={`cp-rep-timeline-bar ${getCoverageBarClass(r.status)}`}
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  title={barTitle}
                />
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
};

const WorkingTimeRowsView: React.FC<{
  rows: WorkingTimeRow[];
  tzMap: BranchTimeZoneMap;
  fallbackTz: string;
}> = ({ rows, tzMap, fallbackTz }) => {
  if (rows.length === 0) {
    return <p className="cp-section-sub">No shifts planned or worked for this site on this day.</p>;
  }

  const formatRowActual = (r: WorkingTimeRow, rowTz: string): { text: string; tooltip?: string } => {
    const inSource = r.actual_clock_in || r.local_clock_in;
    if (!inSource) return { text: '—' };
    const inStr = formatTimeInZone(inSource, rowTz, { refDate: r.date });
    const outSource = r.actual_clock_out || r.local_clock_out;
    const outStr = outSource
      ? formatTimeInZone(outSource, rowTz, { refDate: r.date })
      : r.status === 'ON_DUTY'
      ? 'Now'
      : '—';

    const tipParts: string[] = [];
    const inTip = formatViewerLocalTooltip(r.actual_clock_in, { prefix: 'Clock in (your local)' });
    const outTip = formatViewerLocalTooltip(r.actual_clock_out, { prefix: 'Clock out (your local)' });
    if (inTip) tipParts.push(inTip);
    if (outTip) tipParts.push(outTip);

    return {
      text: `${inStr} – ${outStr}`,
      tooltip: tipParts.length > 0 ? tipParts.join(' • ') : undefined,
    };
  };

  return (
    <>
      <div className="cp-rep-table-wrap">
        <table className="cp-rep-table">
          <thead>
            <tr>
              <th>Guard</th>
              <th>Shift</th>
              <th>Scheduled</th>
              <th>Actual In / Out</th>
              <th>Hours</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, idx) => {
              const st = getWorkingStatusInfo(r);
              const rowTz = resolveRecordTimeZone(r, tzMap, fallbackTz);
              const actual = formatRowActual(r, rowTz);
              return (
                <tr key={`${r.branch_id}-${r.guard_name}-${r.shift_name}-${idx}`}>
                  <td>
                    <div className="cp-rep-guard-cell">
                      <span className="cp-rep-avatar" aria-hidden="true">
                        {getInitials(r.guard_name)}
                      </span>
                      <span style={{ fontWeight: 600 }}>{r.guard_name}</span>
                    </div>
                  </td>
                  <td>{r.shift_name}</td>
                  <td className="cp-num">
                    {r.scheduled_start && r.scheduled_end
                      ? formatWallClockRangeWithZone(r.scheduled_start, r.scheduled_end, rowTz, r.date)
                      : 'Unscheduled'}
                  </td>
                  <td className="cp-num" title={actual.tooltip}>
                    {actual.text}
                  </td>
                  <td className="cp-num" style={{ fontWeight: 700 }}>
                    {r.hours_on_site.toFixed(2)}h
                  </td>
                  <td>
                    <span className={`cp-rep-status-chip cp-num ${st.cls}`}>
                      {st.pulsing && <span className="pulse-dot" aria-hidden="true" />}
                      <span>{st.label}</span>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="cp-rep-mobile-cards">
        {rows.map((r, idx) => {
          const st = getWorkingStatusInfo(r);
          const rowTz = resolveRecordTimeZone(r, tzMap, fallbackTz);
          const actual = formatRowActual(r, rowTz);
          return (
            <div key={`m-${r.branch_id}-${r.guard_name}-${idx}`} className="cp-rep-mobile-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <div className="cp-rep-guard-cell">
                  <span className="cp-rep-avatar" aria-hidden="true">
                    {getInitials(r.guard_name)}
                  </span>
                  <span style={{ fontWeight: 700, fontSize: '13px' }}>{r.guard_name}</span>
                </div>
                <span className={`cp-rep-status-chip cp-num ${st.cls}`}>
                  {st.pulsing && <span className="pulse-dot" aria-hidden="true" />}
                  <span>{st.label}</span>
                </span>
              </div>
              <div className="cp-rep-mobile-card-grid">
                <div>
                  <span className="cp-micro-label">Shift</span>
                  <div>{r.shift_name}</div>
                </div>
                <div>
                  <span className="cp-micro-label">Hours</span>
                  <div className="cp-num" style={{ fontWeight: 700 }}>
                    {r.hours_on_site.toFixed(2)}h
                  </div>
                </div>
                <div>
                  <span className="cp-micro-label">Scheduled</span>
                  <div className="cp-num">
                    {r.scheduled_start && r.scheduled_end
                      ? formatWallClockRangeWithZone(r.scheduled_start, r.scheduled_end, rowTz, r.date)
                      : 'Unscheduled'}
                  </div>
                </div>
                <div>
                  <span className="cp-micro-label">Actual</span>
                  <div className="cp-num" title={actual.tooltip}>
                    {actual.text}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
};

export interface DailyReportViewProps {
  report: DailyReportResponse;
  branchTzMap?: BranchTimeZoneMap;
  fallbackTz?: string;
  isAllBranches: boolean;
  sectionResetKey: string;
  onRetry: () => void;
  downloadingIncidentId: string | null;
  onDownloadIncidentPdf: (inc: ReportIncidentItem) => void;
  onOpenLightbox: (images: LightboxImageItem[], index: number) => void;
}

const LOG_PAGE_SIZE = 12;

export const DailyReportView: React.FC<DailyReportViewProps> = ({
  report,
  branchTzMap,
  fallbackTz = FALLBACK_BRANCH_TIMEZONE,
  isAllBranches,
  sectionResetKey,
  onRetry,
  downloadingIncidentId,
  onDownloadIncidentPdf,
  onOpenLightbox,
}) => {
  const [collapsedBranches, setCollapsedBranches] = useState<Record<string, boolean>>({});
  const [selectedLogType, setSelectedLogType] = useState<string>('all');
  const [logSearch, setLogSearch] = useState('');
  const [visibleLogCount, setVisibleLogCount] = useState(LOG_PAGE_SIZE);

  const toggleBranch = (branchId: string) => {
    setCollapsedBranches((prev) => ({ ...prev, [branchId]: !prev[branchId] }));
  };

  const logEntries = Array.isArray(report.security_log?.entries) ? report.security_log.entries : [];
  const workingRows = Array.isArray(report.working_time) ? report.working_time : [];
  const coverageList = Array.isArray(report.coverage) ? report.coverage : [];
  const branchGroups = Array.isArray(report.branches) ? report.branches : [];
  const incidentsList = Array.isArray(report.incidents) ? report.incidents : [];
  const exceptionsList = Array.isArray(report.exceptions) ? report.exceptions : [];

  // Combine branch timezone map from GET /client/branches + report.branches
  const effectiveTzMap = useMemo<BranchTimeZoneMap>(() => {
    const map: BranchTimeZoneMap = new Map(branchTzMap ? Array.from(branchTzMap.entries()) : []);
    for (const b of branchGroups) {
      if (b.branch_id) {
        map.set(b.branch_id, {
          timeZone: getBranchTimeZone(b, fallbackTz),
          timeZoneLabel: b.timeZoneLabel,
        });
      }
    }
    return map;
  }, [branchTzMap, branchGroups, fallbackTz]);

  const distinctGroupZones = useMemo(() => {
    const zones = new Set<string>();
    for (const b of branchGroups) {
      zones.add(getBranchTimeZone(b, fallbackTz));
    }
    return Array.from(zones);
  }, [branchGroups, fallbackTz]);

  const hasMixedZones = isAllBranches && distinctGroupZones.length > 1;
  const primaryTz = distinctGroupZones[0] || fallbackTz;
  const primaryBranchLabel =
    distinctGroupZones.length === 1
      ? formatBranchZoneName(primaryTz, new Date(), branchGroups[0]?.timeZoneLabel)
      : null;

  // Security log counts & filtered entries (always plain text)
  const logTypeCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const entry of logEntries) {
      counts[entry.type] = (counts[entry.type] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [logEntries]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logEntries.filter((e: SecurityLogEntry) => {
      if (selectedLogType !== 'all' && e.type !== selectedLogType) return false;
      if (!q) return true;
      return (
        (e.narrative || '').toLowerCase().includes(q) ||
        (e.guard_name || '').toLowerCase().includes(q) ||
        (e.branch_name || '').toLowerCase().includes(q) ||
        (e.type_label || '').toLowerCase().includes(q)
      );
    });
  }, [logEntries, selectedLogType, logSearch]);

  const displayedLogs = filteredLogs.slice(0, visibleLogCount);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <SectionErrorBoundary sectionName="Summary metrics" resetKey={sectionResetKey} onRetry={onRetry}>
        <ReportSummaryChips summary={report.summary} />
      </SectionErrorBoundary>

      {/* Working Time & 24h Coverage Timeline */}
      <SectionErrorBoundary sectionName="Working time & coverage" resetKey={sectionResetKey} onRetry={onRetry}>
        <section
          className="cp-card cp-enter"
          style={{ '--stagger': 2 } as React.CSSProperties}
          aria-label="Working time"
        >
          <div className="cp-panel-header">
            <div className="cp-panel-heading-min">
              <h2 className="cp-section-title">Working time &amp; 24-hour coverage</h2>
              <p className="cp-section-sub">
                {hasMixedZones
                  ? 'Each branch is shown in its own local time zone (hover timestamps for your local time)'
                  : `Times in ${primaryBranchLabel || formatBranchZoneName(primaryTz)} (hover timestamps for your local time)`}
              </p>
            </div>
            <span className="cp-chip-neutral cp-num">{workingRows.length} shift rows</span>
          </div>

          {!hasMixedZones && (
            <CoverageTimeline
              coverage={coverageList}
              isPartial={report.isPartial}
              timeZone={primaryTz}
              reportDate={report.date}
            />
          )}

          {isAllBranches && branchGroups.length > 1 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {branchGroups.map((b) => {
                const isCollapsed = Boolean(collapsedBranches[b.branch_id]);
                const bRows = Array.isArray(b.working_time) ? b.working_time : [];
                const bCov = Array.isArray(b.coverage) ? b.coverage : [];
                const bTz = getBranchTimeZone(b, primaryTz);
                const bZoneDisplay = formatBranchZoneName(bTz, new Date(), b.timeZoneLabel);
                return (
                  <div key={b.branch_id} className="cp-rep-branch-group">
                    <button
                      type="button"
                      className="cp-rep-branch-toggle"
                      aria-expanded={!isCollapsed}
                      onClick={() => toggleBranch(b.branch_id)}
                    >
                      <span>
                        {b.branch_name}{' '}
                        <span className="cp-num" style={{ color: 'var(--dash-text-muted)', fontWeight: 500 }}>
                          ({b.summary.shifts_delivered}/{b.summary.shifts_planned} shifts •{' '}
                          {b.summary.hours_on_site.toFixed(2)}h • {bZoneDisplay})
                        </span>
                      </span>
                      {isCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
                    </button>
                    {!isCollapsed && (
                      <div style={{ padding: '0 12px 12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        {hasMixedZones && bCov.length > 0 && (
                          <CoverageTimeline
                            coverage={bCov}
                            isPartial={b.is_partial}
                            timeZone={bTz}
                            reportDate={report.date}
                          />
                        )}
                        <WorkingTimeRowsView
                          rows={bRows}
                          tzMap={effectiveTzMap}
                          fallbackTz={bTz}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <WorkingTimeRowsView
              rows={workingRows}
              tzMap={effectiveTzMap}
              fallbackTz={primaryTz}
            />
          )}
        </section>
      </SectionErrorBoundary>

      {/* Two-Column Detail Area at 1366/1440px: Security Log | Incidents & Exceptions */}
      <div className="cp-rep-two-col">
        {/* Security Log */}
        <SectionErrorBoundary sectionName="Security log" resetKey={sectionResetKey} onRetry={onRetry}>
          {!report.security_log?.available ? (
            <section
              className="cp-card cp-enter"
              style={{ '--stagger': 3 } as React.CSSProperties}
              aria-label="Security log unavailable"
            >
              <div className="cp-panel-header">
                <div className="cp-panel-heading-min">
                  <h2 className="cp-section-title">Security log</h2>
                </div>
                <span className="cp-chip-neutral">Unavailable</span>
              </div>
              <p className="cp-section-sub" style={{ fontSize: '13px' }}>
                {report.security_log?.unavailable_reason ||
                  'The security log is not currently enabled for this report.'}
              </p>
            </section>
          ) : (
            <section
              className="cp-card cp-enter"
              style={{ '--stagger': 3 } as React.CSSProperties}
              aria-label="Security log"
            >
              <div className="cp-panel-header">
                <div className="cp-panel-heading-min">
                  <h2 className="cp-section-title">Security log</h2>
                  <p className="cp-section-sub">Chronological occurrence entries for this day</p>
                </div>
                <span className="cp-chip-neutral cp-num">{filteredLogs.length} entries</span>
              </div>

              {logEntries.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ position: 'relative', maxWidth: '280px' }}>
                    <Search
                      size={14}
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        left: '11px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        color: 'var(--dash-text-muted)',
                      }}
                    />
                    <input
                      type="search"
                      className="cp-rep-search-input"
                      placeholder="Search log text or guard..."
                      aria-label="Search security log entries"
                      value={logSearch}
                      onChange={(e) => {
                        setLogSearch(e.target.value);
                        setVisibleLogCount(LOG_PAGE_SIZE);
                      }}
                    />
                  </div>

                  <div className="cp-rep-filter-chips" role="group" aria-label="Filter security log by type">
                    <button
                      type="button"
                      className={`cp-rep-filter-chip${selectedLogType === 'all' ? ' is-active' : ''}`}
                      aria-pressed={selectedLogType === 'all'}
                      onClick={() => {
                        setSelectedLogType('all');
                        setVisibleLogCount(LOG_PAGE_SIZE);
                      }}
                    >
                      All ({logEntries.length})
                    </button>
                    {logTypeCounts.map(([typeKey, count]) => {
                      const meta = getLogMeta(typeKey);
                      const active = selectedLogType === typeKey;
                      return (
                        <button
                          key={typeKey}
                          type="button"
                          className={`cp-rep-filter-chip${active ? ' is-active' : ''}`}
                          aria-pressed={active}
                          onClick={() => {
                            setSelectedLogType(typeKey);
                            setVisibleLogCount(LOG_PAGE_SIZE);
                          }}
                        >
                          <meta.Icon size={12} />
                          <span>
                            {meta.label} ({count})
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {filteredLogs.length === 0 ? (
                <p className="cp-section-sub">
                  {logEntries.length === 0
                    ? 'No security log entries recorded on this day.'
                    : 'No security log entries match the current filter.'}
                </p>
              ) : (
                <>
                  <div className="cp-rep-log-timeline">
                    {displayedLogs.map((entry) => {
                      const meta = getLogMeta(entry.type, entry.type_label);
                      const atts = Array.isArray(entry.attachments) ? entry.attachments : [];
                      const imageAtts = atts.filter(
                        (a) =>
                          (a.file_type || '').toLowerCase().startsWith('image/') ||
                          /\.(jpe?g|png|webp)$/i.test(a.file_name || '')
                      );
                      const pdfAtts = atts.filter(
                        (a) =>
                          (a.file_type || '').toLowerCase() === 'application/pdf' ||
                          /\.pdf$/i.test(a.file_name || '')
                      );
                      const entryTz = resolveRecordTimeZone(entry, effectiveTzMap, primaryTz);
                      const formattedLogTime = formatTimeInZone(
                        entry.time || entry.local_time,
                        entryTz,
                        { refDate: report.date }
                      );
                      const lightboxImgs: LightboxImageItem[] = imageAtts.map((a) => ({
                        url: a.download_url,
                        title: `${formattedLogTime} • ${meta.label} • ${a.file_name}`,
                      }));

                      return (
                        <article key={entry.id} className="cp-rep-log-item">
                          <span
                            className="cp-rep-log-dot"
                            style={{ backgroundColor: meta.dotColor }}
                            aria-hidden="true"
                          />

                          <div className="cp-rep-log-head">
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <span
                                className="cp-num"
                                style={{ fontWeight: 800, fontSize: '12.5px' }}
                                title={formatViewerLocalTooltip(entry.time)}
                              >
                                <Clock size={12} style={{ verticalAlign: '-2px', marginRight: '4px' }} aria-hidden="true" />
                                {formattedLogTime}
                              </span>
                              <span className={`cp-rep-log-type-badge tone-${meta.tone}`}>
                                <meta.Icon size={12} />
                                <span>{entry.type_label || meta.label}</span>
                              </span>
                            </div>
                            <span style={{ fontSize: '11.5px', color: 'var(--dash-text-muted)' }}>
                              {entry.guard_name} • {entry.branch_name}
                            </span>
                          </div>

                          {/* Rendered strictly as plain text */}
                          <p style={{ margin: 0, fontSize: '13px', lineHeight: 1.5, color: 'var(--dash-text)', whiteSpace: 'pre-wrap' }}>
                            {entry.narrative}
                          </p>

                          {(imageAtts.length > 0 || pdfAtts.length > 0) && (
                            <div className="cp-rep-thumbs">
                              {imageAtts.map((att, idx) => (
                                <button
                                  key={att.id}
                                  type="button"
                                  className="cp-rep-thumb-btn"
                                  onClick={() => onOpenLightbox(lightboxImgs, idx)}
                                  aria-label={`Open attachment ${att.file_name}`}
                                >
                                  <img src={att.download_url} alt={att.file_name} loading="lazy" />
                                </button>
                              ))}
                              {pdfAtts.map((att) => (
                                <a
                                  key={att.id}
                                  href={att.download_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="cp-rep-pdf-att-link"
                                >
                                  <FileText size={13} aria-hidden="true" />
                                  <span>{att.file_name}</span>
                                </a>
                              ))}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>

                  {filteredLogs.length > visibleLogCount && (
                    <div>
                      <button
                        type="button"
                        className="cp-action-btn"
                        onClick={() => setVisibleLogCount((c) => c + LOG_PAGE_SIZE)}
                      >
                        Show more ({filteredLogs.length - visibleLogCount} remaining)
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          )}
        </SectionErrorBoundary>

        {/* Right Column: Incidents & Exceptions */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <SectionErrorBoundary sectionName="Incidents" resetKey={sectionResetKey} onRetry={onRetry}>
            <ReportIncidentsCard
              incidents={incidentsList}
              branchTzMap={effectiveTzMap}
              fallbackTz={primaryTz}
              downloadingIncidentId={downloadingIncidentId}
              onDownloadIncidentPdf={onDownloadIncidentPdf}
              onOpenLightbox={onOpenLightbox}
            />
          </SectionErrorBoundary>
          <SectionErrorBoundary sectionName="Exceptions" resetKey={sectionResetKey} onRetry={onRetry}>
            <ReportExceptionsCard
              exceptions={exceptionsList}
              branchTzMap={effectiveTzMap}
              fallbackTz={primaryTz}
            />
          </SectionErrorBoundary>
        </div>
      </div>
    </div>
  );
};
