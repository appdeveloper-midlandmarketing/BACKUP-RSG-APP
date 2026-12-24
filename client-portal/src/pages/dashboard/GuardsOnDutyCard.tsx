import React, { useState } from 'react';
import { ArrowRight, Clock, MapPin, RefreshCw, Users } from 'lucide-react';
import { useSecondTick } from './clockStore';
import { formatHms, getInitials } from './dashboardTypes';
import { formatTimeInZone, formatViewerLocalTooltip } from '../../utils/timezone';

export interface LiveOnDutyRow {
  id: string;
  name: string;
  branchId: string;
  branchName: string;
  branchTimeZone?: string | null;
  branchTimeZoneLabel?: string | null;
  shift: string;
  clockInTime: string;
}

const INITIAL_VISIBLE = 5;

/**
 * Isolated 1-second timer so only this cell re-renders every second.
 */
const TickingDutyTimer: React.FC<{ clockInTime?: string | null }> = React.memo(({ clockInTime }) => {
  const nowMs = useSecondTick();
  if (!clockInTime) {
    return <span className="cp-duration-cell cp-num">00:00:00</span>;
  }
  const inMs = new Date(clockInTime).getTime();
  const elapsedSec = Number.isNaN(inMs) ? 0 : Math.max(0, Math.floor((nowMs - inMs) / 1000));

  return (
    <span className="cp-duration-cell cp-num" aria-label={`Time on duty ${formatHms(elapsedSec)}`}>
      <Clock size={12} style={{ color: 'var(--color-success)', flexShrink: 0 }} />
      <span>{formatHms(elapsedSec)}</span>
    </span>
  );
});

TickingDutyTimer.displayName = 'TickingDutyTimer';

/**
 * Estimates shift progress from shift label if it contains HH:MM-HH:MM,
 * otherwise uses an 8-hour shift baseline from clock-in time.
 */
function computeShiftProgress(clockInTime: string, shiftLabel: string): number {
  const match = shiftLabel.match(/(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})/);
  let durationMin = 8 * 60;
  if (match) {
    const sMin = Number(match[1]) * 60 + Number(match[2]);
    const eMin = Number(match[3]) * 60 + Number(match[4]);
    let diff = eMin - sMin;
    if (diff <= 0) diff += 24 * 60;
    if (diff > 0) durationMin = diff;
  } else if (shiftLabel.toLowerCase().includes('12')) {
    durationMin = 12 * 60;
  }

  const inMs = new Date(clockInTime).getTime();
  if (Number.isNaN(inMs)) return 25;
  const elapsedMin = Math.max(0, (Date.now() - inMs) / 60000);
  return Math.max(4, Math.min(100, Math.round((elapsedMin / durationMin) * 100)));
}

const GuardRow: React.FC<{ guard: LiveOnDutyRow }> = React.memo(({ guard }) => {
  const progressPct = computeShiftProgress(guard.clockInTime, guard.shift);
  const clockInLabel = guard.clockInTime
    ? formatTimeInZone(guard.clockInTime, guard.branchTimeZone)
    : null;
  const clockInTooltip = formatViewerLocalTooltip(guard.clockInTime);

  return (
    <div className="cp-roster-row">
      <div className="cp-officer-cell">
        <div className="cp-avatar is-initials" aria-hidden="true">
          {getInitials(guard.name, 'SO')}
        </div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="cp-officer-name" title={guard.name}>
            {guard.name}
          </div>
          <div className="cp-officer-meta" title={clockInTooltip || guard.branchName}>
            <MapPin size={11} style={{ flexShrink: 0 }} />
            <span className="cp-ellipsis">
              {guard.branchName}
              {clockInLabel ? ` • In ${clockInLabel}` : ''}
            </span>
          </div>
        </div>
      </div>

      <div className="cp-roster-progress-col" title={`${guard.shift} • ${progressPct}%`}>
        <div className="cp-roster-progress-meta">
          <span title={guard.shift}>{guard.shift}</span>
          <span className="cp-num">{progressPct}%</span>
        </div>
        <div
          className="cp-progress-track"
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Shift progress for ${guard.name}`}
        >
          <div className="cp-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      <TickingDutyTimer clockInTime={guard.clockInTime} />

      <span className="badge badge-success" style={{ justifySelf: 'end' }}>
        On duty
      </span>
    </div>
  );
});

GuardRow.displayName = 'GuardRow';

interface GuardsOnDutyCardProps {
  isLoading: boolean;
  error?: string | null;
  onRetry: () => void;
  guards: LiveOnDutyRow[];
  onNavigate: (path: string) => void;
}

export const GuardsOnDutyCard: React.FC<GuardsOnDutyCardProps> = React.memo(
  ({ isLoading, error, onRetry, guards, onNavigate }) => {
    const [expanded, setExpanded] = useState(false);
    const total = guards.length;
    const hasMore = total > INITIAL_VISIBLE;
    const visibleGuards = expanded ? guards : guards.slice(0, INITIAL_VISIBLE);

    return (
      <section
        className="cp-card cp-roster-card cp-enter"
        style={{ '--stagger': 5 } as React.CSSProperties}
        aria-label="Guards on Duty"
      >
        <div className="cp-panel-header">
          <div className="cp-panel-heading-min">
            <div className="cp-panel-title-row">
              <h2 className="cp-section-title">Guards on duty</h2>
              <span
                className="cp-live-chip"
                title="Live only — shows currently clocked-in guards regardless of time range"
              >
                <span className="cp-dot-wrap" aria-hidden="true">
                  <span className="cp-dot-ping" style={{ backgroundColor: 'var(--color-success)' }} />
                  <span className="cp-dot-core" style={{ backgroundColor: 'var(--color-success)' }} />
                </span>
                <span className="cp-num">Live only{!isLoading ? ` • ${total}` : ''}</span>
              </span>
            </div>
            <p className="cp-section-sub">Active officers, assigned shift &amp; time on duty</p>
          </div>

          <button
            type="button"
            className="cp-link-btn"
            onClick={() => onNavigate('/branches')}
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
          <div className="cp-roster-list" aria-label="Loading guards on duty">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="cp-roster-row">
                <div className="cp-officer-cell">
                  <div className="cp-skel" style={{ width: '36px', height: '36px', borderRadius: '50%' }} />
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '5px' }}>
                    <div className="cp-skel" style={{ width: '120px', height: '12px' }} />
                    <div className="cp-skel" style={{ width: '90px', height: '10px' }} />
                  </div>
                </div>
                <div className="cp-skel" style={{ width: '100%', height: '12px' }} />
                <div className="cp-skel" style={{ width: '64px', height: '14px' }} />
                <div className="cp-skel" style={{ width: '58px', height: '20px', borderRadius: '999px' }} />
              </div>
            ))}
          </div>
        ) : total === 0 ? (
          <div className="cp-state-box">
            <div className="cp-empty-icon">
              <Users size={18} />
            </div>
            <p className="cp-state-text">No security personnel currently clocked in.</p>
          </div>
        ) : (
          <>
            <div className={`cp-roster-list${expanded ? ' is-scrollable' : ''}`}>
              {visibleGuards.map((g) => (
                <GuardRow key={g.id} guard={g} />
              ))}
            </div>

            {hasMore && (
              <div className="cp-roster-footer">
                <span className="cp-num">
                  Showing {visibleGuards.length} of {total} on duty
                </span>
                <button
                  type="button"
                  className="cp-link-btn"
                  onClick={() => setExpanded((prev) => !prev)}
                >
                  {expanded ? 'Show top 5' : `Show all (${total})`}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    );
  }
);

GuardsOnDutyCard.displayName = 'GuardsOnDutyCard';
