import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  RefreshCw,
  ShieldCheck,
  UserX,
} from 'lucide-react';
import type { ClientOpenExceptionItem } from '../../types';
import {
  formatCompactBranchTime,
  formatViewerLocalTooltip,
  resolveRecordTimeZone,
  type BranchTimeZoneMap,
} from '../../utils/timezone';

interface OpenExceptionsCardProps {
  isLoading: boolean;
  error?: string | null;
  onRetry: () => void;
  exceptions: ClientOpenExceptionItem[];
  branchTzMap?: BranchTimeZoneMap;
  onViewAll: () => void;
  onNavigate: (path: string) => void;
}

function getExceptionIcon(type?: string): React.ReactNode {
  const t = (type || '').toLowerCase();
  if (t.includes('late')) return <Clock size={15} />;
  if (t.includes('absent') || t.includes('no_show') || t.includes('auto_checkout')) {
    return <UserX size={15} />;
  }
  return <AlertTriangle size={15} />;
}

function getExceptionLabel(type?: string): string {
  const t = (type || 'exception').toLowerCase().replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function getSeverityStyle(severity?: string): { isSerious: boolean; edgeColor: string } {
  const s = (severity || '').toLowerCase();
  if (s === 'critical' || s === 'high') {
    return { isSerious: true, edgeColor: 'var(--color-primary)' };
  }
  if (s === 'medium') {
    return { isSerious: false, edgeColor: 'var(--color-warning)' };
  }
  return { isSerious: false, edgeColor: 'var(--color-info)' };
}

export const OpenExceptionsCard: React.FC<OpenExceptionsCardProps> = React.memo(
  ({ isLoading, error, onRetry, exceptions, branchTzMap, onViewAll, onNavigate }) => {
    const visible = exceptions.slice(0, 3);

    return (
      <section
        className="cp-card cp-exceptions-card cp-enter"
        style={{ '--stagger': 3 } as React.CSSProperties}
        aria-label="Open Exceptions"
      >
        <div className="cp-panel-header">
          <div className="cp-panel-heading-min">
            <div className="cp-panel-title-row">
              <h2 className="cp-section-title">Open exceptions</h2>
              <span
                className="cp-live-chip"
                title="Live only — reflects current open exceptions regardless of time range"
              >
                <span className="cp-dot-wrap" aria-hidden="true">
                  <span className="cp-dot-ping" style={{ backgroundColor: 'var(--color-success)' }} />
                  <span className="cp-dot-core" style={{ backgroundColor: 'var(--color-success)' }} />
                </span>
                <span>Live only</span>
              </span>
            </div>
            <p className="cp-section-sub" title="Late & absent alerts">
              Late &amp; absent
            </p>
          </div>

          <button
            type="button"
            className="cp-link-btn"
            onClick={() => onNavigate('/attendance')}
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
          <div className="cp-exceptions-list" aria-label="Loading open exceptions">
            {[0, 1, 2].map((i) => (
              <div key={i} className="cp-exception-item is-skel">
                <div className="cp-skel" style={{ width: '28px', height: '28px', borderRadius: '8px', flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div className="cp-skel" style={{ width: '78%', height: '12px' }} />
                  <div className="cp-skel" style={{ width: '56%', height: '10px' }} />
                </div>
              </div>
            ))}
          </div>
        ) : visible.length === 0 ? (
          <div className="cp-state-box is-compact">
            <div
              className="cp-empty-icon"
              style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)' }}
            >
              <ShieldCheck size={18} />
            </div>
            <p className="cp-state-text" title="No open operational exceptions.">
              All clear — no open exceptions.
            </p>
          </div>
        ) : (
          <>
            <div className="cp-exceptions-list">
              {visible.map((ex) => {
                const sev = getSeverityStyle(ex.severity);
                const label = getExceptionLabel(ex.type);
                const titleText = ex.message?.trim() ? `${label}: ${ex.message.trim()}` : label;
                const branchLabel = ex.branch_name || 'Assigned Site';
                const exTz = resolveRecordTimeZone(ex, branchTzMap);
                const formattedTime = formatCompactBranchTime(ex.created_at, exTz);
                const subText = `${branchLabel} • ${formattedTime}`;
                const viewerTooltip = formatViewerLocalTooltip(ex.created_at);

                return (
                  <article
                    key={ex.id}
                    className={`cp-exception-item${sev.isSerious ? ' is-serious' : ''}`}
                  >
                    <span
                      className="cp-exception-edge"
                      style={{ backgroundColor: sev.edgeColor }}
                      aria-hidden="true"
                    />
                    <span
                      className="cp-exception-icon"
                      style={{
                        color: sev.isSerious ? 'var(--dash-red-accent)' : sev.edgeColor,
                        backgroundColor: sev.isSerious
                          ? 'var(--dash-red-accent-bg)'
                          : 'var(--dash-control-bg)',
                      }}
                      aria-hidden="true"
                    >
                      {getExceptionIcon(ex.type)}
                    </span>
                    <div className="cp-exception-body">
                      <div
                        className={`cp-exception-title${sev.isSerious ? ' is-serious' : ''}`}
                        title={titleText}
                      >
                        {titleText}
                      </div>
                      <div className="cp-exception-sub cp-num" title={viewerTooltip || subText}>
                        {subText}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            <div className="cp-exceptions-footer">
              <button
                type="button"
                className="cp-link-btn"
                onClick={onViewAll}
              >
                <span className="cp-num">View all ({exceptions.length})</span>
                <ArrowRight size={13} />
              </button>
            </div>
          </>
        )}
      </section>
    );
  }
);

OpenExceptionsCard.displayName = 'OpenExceptionsCard';
