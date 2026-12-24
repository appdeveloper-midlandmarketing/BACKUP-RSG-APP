import React, { useCallback, useState } from 'react';
import { ArrowRight, Clock, MapPin, RefreshCw, Users } from 'lucide-react';
import { useSecondTick } from './clockStore';
import { formatHms, getInitials } from './dashboardTypes';
import {
  extractBranchTimeZone,
  formatShiftRangeInZone,
  formatTimeInZone,
  formatUtcTooltip,
  isCheckInLateInBranchZone,
} from '../../utils/timezone';

const INITIAL_VISIBLE_ROWS = 5;
const VIRTUAL_THRESHOLD = 10;
const VIRTUAL_ROW_HEIGHT = 68;
const VIRTUAL_VIEWPORT_HEIGHT = 340;
const VIRTUAL_OVERSCAN = 4;

/**
 * Isolated memoized 1-second timer — ONLY this tiny text span updates each second
 * via the shared singleton Dashboard clock.
 */
const TickingDutyTimer: React.FC<{
  checkInAt?: string | null;
  priorWorkedSeconds?: number;
}> = React.memo(({ checkInAt, priorWorkedSeconds = 0 }) => {
  const nowMs = useSecondTick();
  if (!checkInAt && priorWorkedSeconds <= 0) {
    return <span className="dash-duration-cell dash-num">00:00:00</span>;
  }
  const inMs = checkInAt ? new Date(checkInAt).getTime() : NaN;
  const activeSec = Number.isNaN(inMs) ? 0 : Math.max(0, Math.floor((nowMs - inMs) / 1000));
  const elapsedSec = activeSec + Math.max(0, Math.round(priorWorkedSeconds));

  return (
    <span className="dash-duration-cell dash-num" aria-label={`Time on duty ${formatHms(elapsedSec)}`}>
      <Clock size={12} style={{ color: 'var(--color-success)', flexShrink: 0 }} />
      <span>{formatHms(elapsedSec)}</span>
    </span>
  );
});

TickingDutyTimer.displayName = 'TickingDutyTimer';

function computeShiftProgress(
  checkInAt?: string | null,
  startTime?: string | null,
  endTime?: string | null,
  priorWorkedSeconds = 0
): number {
  if (!startTime || !endTime) return 50;
  const parseHm = (hm: string): number | null => {
    const parts = hm.split(':').map(Number);
    if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return null;
    return parts[0] * 60 + parts[1];
  };
  const sMin = parseHm(startTime);
  const eMin = parseHm(endTime);
  if (sMin === null || eMin === null) return 50;

  let durationMin = eMin - sMin;
  if (durationMin <= 0) durationMin += 24 * 60;
  if (durationMin <= 0) return 50;

  const refDate = checkInAt ? new Date(checkInAt) : new Date();
  const inMs = Number.isNaN(refDate.getTime()) ? Date.now() : refDate.getTime();
  const elapsedMin = Math.max(0, (Date.now() - inMs) / 60000) + Math.max(0, priorWorkedSeconds) / 60;
  return Math.max(4, Math.min(100, Math.round((elapsedMin / durationMin) * 100)));
}

function isCheckInLate(
  status?: string,
  checkInAt?: string | null,
  startTime?: string | null,
  branchTimeZone?: string | null
): boolean {
  return isCheckInLateInBranchZone(status, checkInAt, startTime, branchTimeZone);
}

const OfficerAvatar: React.FC<{ name?: string; photoUrl?: string | null }> = React.memo(
  ({ name, photoUrl }) => {
    const [imgFailed, setImgFailed] = useState(false);

    if (photoUrl && !imgFailed) {
      return (
        <div className="dash-avatar">
          <img
            src={photoUrl}
            alt={name || 'Security Officer'}
            width={36}
            height={36}
            loading="lazy"
            decoding="async"
            onError={() => setImgFailed(true)}
          />
        </div>
      );
    }

    return (
      <div className="dash-avatar is-initials" aria-hidden="true">
        {getInitials(name, 'SO')}
      </div>
    );
  }
);

OfficerAvatar.displayName = 'OfficerAvatar';

export type WelfareDotStatus = 'answered' | 'pending' | 'missed' | 'none';

const RosterRow: React.FC<{
  row: any;
  clientName?: string | null;
  showWelfareDot: boolean;
  welfareStatus?: WelfareDotStatus;
  style?: React.CSSProperties;
}> = React.memo(({ row, clientName, showWelfareDot, welfareStatus = 'none', style }) => {
  const officerName = row.user?.name || 'Security Officer';
  const branchName = row.shift?.branch?.name || 'Main Branch';
  const branchTz = extractBranchTimeZone(row);
  const clockInDisplay = row.check_in_at ? formatTimeInZone(row.check_in_at, branchTz) : null;
  const clockInUtcTooltip = formatUtcTooltip(row.check_in_at);
  const shiftWindowDisplay =
    row.shift?.start_time && row.shift?.end_time
      ? formatShiftRangeInZone(row.shift.start_time, row.shift.end_time, branchTz, row.check_in_at)
      : null;
  const locationLabel = clientName ? `${clientName} • ${branchName}` : branchName;
  const priorWorkedSeconds = Number(row.prior_worked_seconds ?? 0);
  const isLate = isCheckInLate(
    row.status,
    row.first_check_in_at || row.check_in_at,
    row.shift?.start_time,
    branchTz
  );
  const progressPct = computeShiftProgress(
    row.check_in_at,
    row.shift?.start_time,
    row.shift?.end_time,
    priorWorkedSeconds
  );

  const welfareColor =
    welfareStatus === 'answered'
      ? 'var(--color-success)'
      : welfareStatus === 'pending'
      ? 'var(--color-warning)'
      : welfareStatus === 'missed'
      ? 'var(--color-primary)'
      : 'var(--dash-text-muted)';

  const welfareTitle =
    welfareStatus === 'answered'
      ? 'Welfare check: Safe'
      : welfareStatus === 'pending'
      ? 'Welfare check: Pending response'
      : welfareStatus === 'missed'
      ? 'Welfare check: Missed'
      : 'Welfare check: Not scheduled yet';

  return (
    <div className="dash-roster-row" style={style}>
      <div className="dash-officer-cell">
        <div className="dash-avatar-wrap">
          <OfficerAvatar name={officerName} photoUrl={row.user?.photo_url} />
          {showWelfareDot && (
            <span
              className="dash-welfare-dot"
              style={{ backgroundColor: welfareColor }}
              title={welfareTitle}
              aria-label={welfareTitle}
            />
          )}
        </div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="dash-officer-name" title={officerName}>
            {officerName}
          </div>
          <div className="dash-officer-meta" title={locationLabel}>
            <MapPin size={11} style={{ flexShrink: 0 }} />
            <span className="dash-ellipsis">{locationLabel}</span>
          </div>
        </div>
      </div>

      <div
        className="dash-roster-progress-col"
        title={
          [
            `Shift progress: ${progressPct}%`,
            shiftWindowDisplay ? `Shift: ${shiftWindowDisplay}` : null,
            clockInDisplay ? `Clock in (branch time): ${clockInDisplay}` : null,
            clockInUtcTooltip,
          ]
            .filter(Boolean)
            .join(' • ')
        }
      >
        <div className="dash-roster-progress-meta">
          <span>
            {row.shift?.name || 'Shift'}
            {clockInDisplay ? ` • In ${clockInDisplay}` : ''}
          </span>
          <span className="dash-num">{progressPct}%</span>
        </div>
        <div
          className="dash-progress-track"
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Shift progress for ${officerName}`}
        >
          <div
            className="dash-progress-fill"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      <TickingDutyTimer checkInAt={row.check_in_at} priorWorkedSeconds={priorWorkedSeconds} />

      <span
        className={`badge ${isLate ? 'badge-warning' : 'badge-success'}`}
        style={{ justifySelf: 'end' }}
      >
        {isLate ? 'Late' : 'On duty'}
      </span>
    </div>
  );
});

RosterRow.displayName = 'RosterRow';

interface RosterCardProps {
  isLoading: boolean;
  error?: string | null;
  onRetry: () => void;
  employees: any[];
  branchClientMap: Map<string, string>;
  showWelfareDot: boolean;
  welfareStatusByAttendance?: Map<string, WelfareDotStatus>;
  onNavigate: (path: string) => void;
}

export const RosterCard: React.FC<RosterCardProps> = React.memo(
  ({
    isLoading,
    error,
    onRetry,
    employees,
    branchClientMap,
    showWelfareDot,
    welfareStatusByAttendance,
    onNavigate,
  }) => {
    const [expanded, setExpanded] = useState(false);
    const [scrollTop, setScrollTop] = useState(0);

    const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
      setScrollTop(e.currentTarget.scrollTop);
    }, []);

    const total = employees.length;
    const hasMore = total > INITIAL_VISIBLE_ROWS;
    const useVirtual = expanded && total > VIRTUAL_THRESHOLD;
    const visibleSlice = expanded ? employees : employees.slice(0, INITIAL_VISIBLE_ROWS);

    const startIdx = useVirtual
      ? Math.max(0, Math.floor(scrollTop / VIRTUAL_ROW_HEIGHT) - VIRTUAL_OVERSCAN)
      : 0;
    const endIdx = useVirtual
      ? Math.min(
          total,
          Math.ceil((scrollTop + VIRTUAL_VIEWPORT_HEIGHT) / VIRTUAL_ROW_HEIGHT) +
            VIRTUAL_OVERSCAN
        )
      : visibleSlice.length;

    return (
      <section
        className="dash-card dash-roster-card dash-enter"
        style={{ '--stagger': 5 } as React.CSSProperties}
        aria-label="On-Duty Guard Roster"
      >
        <div className="dash-panel-header">
          <div className="dash-panel-heading-min">
            <div className="dash-panel-title-row">
              <h2 className="dash-section-title">On-duty roster</h2>
              <span className="dash-live-chip">
                <span className="dash-dot-wrap" aria-hidden="true">
                  <span
                    className="dash-dot-ping"
                    style={{ backgroundColor: 'var(--color-success)' }}
                  />
                  <span
                    className="dash-dot-core"
                    style={{ backgroundColor: 'var(--color-success)' }}
                  />
                </span>
                <span className="dash-num">Live{!isLoading ? ` • ${total}` : ''}</span>
              </span>
            </div>
            <p className="dash-section-sub">
              Active officers, shift progress{showWelfareDot ? ', and welfare status' : ''}
            </p>
          </div>

          <button
            type="button"
            className="dash-link-btn"
            onClick={() => onNavigate('/attendance')}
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
          <div className="dash-roster-list" aria-label="Loading on-duty roster">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="dash-roster-row">
                <div className="dash-officer-cell">
                  <div
                    className="dash-skel"
                    style={{ width: '36px', height: '36px', borderRadius: '50%' }}
                  />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', flex: 1 }}>
                    <div className="dash-skel" style={{ width: '120px', height: '13px' }} />
                    <div className="dash-skel" style={{ width: '140px', height: '10px' }} />
                  </div>
                </div>
                <div className="dash-skel" style={{ width: '96px', height: '16px' }} />
                <div className="dash-skel" style={{ width: '68px', height: '13px' }} />
                <div
                  className="dash-skel"
                  style={{ width: '62px', height: '22px', borderRadius: '999px' }}
                />
              </div>
            ))}
          </div>
        ) : total === 0 ? (
          <div className="dash-state-box">
            <div className="dash-empty-icon">
              <Users size={18} />
            </div>
            <p className="dash-state-text" title="No officers on an active shift.">
              No officers on an active shift.
            </p>
          </div>
        ) : (
          <>
            {useVirtual ? (
              <div className="dash-roster-virtual" onScroll={handleScroll}>
                <div
                  style={{
                    height: `${total * VIRTUAL_ROW_HEIGHT}px`,
                    position: 'relative',
                  }}
                >
                  {employees.slice(startIdx, endIdx).map((row, offset) => {
                    const actualIdx = startIdx + offset;
                    const branchId = row.shift?.branch?.id || '';
                    return (
                      <RosterRow
                        key={row.id}
                        row={row}
                        clientName={branchClientMap.get(branchId) || null}
                        showWelfareDot={showWelfareDot}
                        welfareStatus={welfareStatusByAttendance?.get(row.id)}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          right: 0,
                          transform: `translateY(${actualIdx * VIRTUAL_ROW_HEIGHT}px)`,
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="dash-roster-list">
                {visibleSlice.map((row) => {
                  const branchId = row.shift?.branch?.id || '';
                  return (
                    <RosterRow
                      key={row.id}
                      row={row}
                      clientName={branchClientMap.get(branchId) || null}
                      showWelfareDot={showWelfareDot}
                      welfareStatus={welfareStatusByAttendance?.get(row.id)}
                    />
                  );
                })}
              </div>
            )}

            {hasMore && (
              <div className="dash-roster-footer">
                <span className="dash-num">
                  Showing {expanded ? total : INITIAL_VISIBLE_ROWS} of {total} on-duty guards
                </span>
                <button
                  type="button"
                  className="dash-link-btn"
                  onClick={() => {
                    setExpanded((prev) => !prev);
                    setScrollTop(0);
                  }}
                >
                  {expanded ? 'Show fewer' : `Expand all (${total})`}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    );
  }
);

RosterCard.displayName = 'RosterCard';
