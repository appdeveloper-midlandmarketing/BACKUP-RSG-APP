import React, { useCallback, useState } from 'react';
import { ArrowRight, Clock, MapPin, Users } from 'lucide-react';
import { useMinuteTick } from './clockStore';

const INITIAL_VISIBLE_ROWS = 6;
const VIRTUAL_THRESHOLD = 12;
const VIRTUAL_ROW_HEIGHT = 66;
const VIRTUAL_VIEWPORT_HEIGHT = 372;
const VIRTUAL_OVERSCAN = 4;

function getInitials(name?: string): string {
  if (!name) return 'SO';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function formatOnDutyDuration(checkInAt?: string | null): string {
  if (!checkInAt) return 'On duty just now';
  const ts = new Date(checkInAt).getTime();
  if (Number.isNaN(ts)) return 'On duty';
  const totalMins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours === 0) return `On duty for ${mins}m`;
  return `On duty for ${hours}h ${mins}m`;
}

/**
 * Isolated memoized timer — subscribes to the shared minute ticker so only
 * this tiny text node updates once per minute.
 */
const OnDutyDuration: React.FC<{ checkInAt?: string | null }> = React.memo(({ checkInAt }) => {
  useMinuteTick();
  return (
    <span className="dash-duration-cell">
      <Clock size={13} style={{ color: 'var(--color-success)', flexShrink: 0 }} />
      <span>{formatOnDutyDuration(checkInAt)}</span>
    </span>
  );
});

OnDutyDuration.displayName = 'OnDutyDuration';

const OfficerAvatar: React.FC<{ name?: string; photoUrl?: string | null }> = React.memo(
  ({ name, photoUrl }) => {
    const [imgFailed, setImgFailed] = useState(false);

    if (photoUrl && !imgFailed) {
      return (
        <div className="dash-avatar">
          <img
            src={photoUrl}
            alt={name || 'Security Officer'}
            width={38}
            height={38}
            loading="lazy"
            decoding="async"
            onError={() => setImgFailed(true)}
          />
        </div>
      );
    }

    return (
      <div className="dash-avatar" aria-hidden="true">
        {getInitials(name)}
      </div>
    );
  }
);

OfficerAvatar.displayName = 'OfficerAvatar';

const RosterRow: React.FC<{ row: any; style?: React.CSSProperties }> = React.memo(
  ({ row, style }) => {
    const officerName = row.user?.name || 'Security Officer';
    const branchName = row.shift?.branch?.name || 'Main Branch';
    const shiftLabel = row.shift?.name || 'Standard Shift';

    return (
      <div className="dash-roster-row" style={style}>
        <div className="dash-officer-cell">
          <OfficerAvatar name={officerName} photoUrl={row.user?.photo_url} />
          <div style={{ minWidth: 0 }}>
            <div className="dash-officer-name">{officerName}</div>
            <div className="dash-officer-meta">{shiftLabel}</div>
          </div>
        </div>

        <div className="dash-branch-cell" title={branchName}>
          <MapPin size={13} style={{ flexShrink: 0 }} />
          <span className="dash-branch-text">{branchName}</span>
        </div>

        <OnDutyDuration checkInAt={row.check_in_at} />

        <span className="badge badge-success" style={{ justifySelf: 'end' }}>
          On Duty
        </span>
      </div>
    );
  }
);

RosterRow.displayName = 'RosterRow';

interface RosterCardProps {
  isLoading: boolean;
  employees: any[];
  onNavigate: (path: string) => void;
}

export const RosterCard: React.FC<RosterCardProps> = React.memo(
  ({ isLoading, employees, onNavigate }) => {
    const [expanded, setExpanded] = useState(false);
    const [scrollTop, setScrollTop] = useState(0);

    const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
      setScrollTop(e.currentTarget.scrollTop);
    }, []);

    const total = employees.length;
    const hasMore = total > INITIAL_VISIBLE_ROWS;
    const useVirtual = expanded && total > VIRTUAL_THRESHOLD;
    const visibleSlice = expanded ? employees : employees.slice(0, INITIAL_VISIBLE_ROWS);

    // Lightweight virtualizer calculations (only active when > 12 rows expanded)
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
        className="dash-card dash-panel dash-enter"
        style={{ '--stagger': 6 } as React.CSSProperties}
        aria-label="On-Duty Guard Roster"
      >
        <div className="dash-panel-header">
          <div>
            <div className="dash-panel-title-row">
              <h2 className="dash-section-title">On-Duty Roster</h2>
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
                <span>Live</span>
                {!isLoading && <span>&bull; {total}</span>}
              </span>
            </div>
            <p className="dash-section-sub">
              Real-time verified guard attendance at client sites
            </p>
          </div>

          <button
            type="button"
            className="dash-link-btn"
            onClick={() => onNavigate('/attendance')}
          >
            <span>View all</span>
            <ArrowRight size={14} />
          </button>
        </div>

        {isLoading ? (
          <div className="dash-roster-list" aria-label="Loading on-duty roster">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="dash-roster-row">
                <div className="dash-officer-cell">
                  <div
                    className="dash-skel"
                    style={{ width: '38px', height: '38px', borderRadius: '50%' }}
                  />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
                    <div className="dash-skel" style={{ width: '130px', height: '13px' }} />
                    <div className="dash-skel" style={{ width: '90px', height: '11px' }} />
                  </div>
                </div>
                <div className="dash-skel" style={{ width: '100px', height: '13px' }} />
                <div className="dash-skel" style={{ width: '96px', height: '13px' }} />
                <div
                  className="dash-skel"
                  style={{ width: '64px', height: '22px', borderRadius: '999px' }}
                />
              </div>
            ))}
          </div>
        ) : total === 0 ? (
          <div className="dash-empty">
            <div className="dash-empty-icon">
              <Users size={20} />
            </div>
            <p className="dash-empty-text">
              No security officers are currently clocked into an active shift.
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
                    return (
                      <RosterRow
                        key={row.id}
                        row={row}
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
                {visibleSlice.map((row) => (
                  <RosterRow key={row.id} row={row} />
                ))}
              </div>
            )}

            {hasMore && (
              <div className="dash-roster-footer">
                <span className="dash-num">
                  Showing {expanded ? total : INITIAL_VISIBLE_ROWS} of {total} on-duty officers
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
