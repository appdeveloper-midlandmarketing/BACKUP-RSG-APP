import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  HeartPulse,
  MapPin,
  MapPinOff,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserX,
} from 'lucide-react';
import { formatTimeAgo } from './dashboardTypes';
import type { DashboardAlertItem } from './dashboardTypes';
import {
  extractBranchTimeZone,
  formatTimeInZone,
  formatUtcTooltip,
} from '../../utils/timezone';

interface UrgentAlertsCardProps {
  isLoading: boolean;
  error?: string | null;
  onRetry: () => void;
  alerts: DashboardAlertItem[];
  highlightedBranchId?: string | null;
  onLocateBranch: (branchId: string) => void;
  onAcknowledge: (alert: DashboardAlertItem) => Promise<void>;
  onNavigate: (path: string) => void;
}

function getAlertTypeIcon(type?: string): React.ReactNode {
  const t = (type || '').toLowerCase();
  if (t === 'sos') return <ShieldAlert size={15} />;
  if (t.includes('welfare')) return <HeartPulse size={15} />;
  if (t.includes('patrol')) return <QrCode size={15} />;
  if (t.includes('geofence')) return <MapPinOff size={15} />;
  if (t.includes('no_show') || t.includes('absent') || t.includes('auto_checkout')) {
    return <UserX size={15} />;
  }
  return <AlertTriangle size={15} />;
}

function getAlertTypeLabel(type?: string): string {
  const t = (type || 'alert').toLowerCase();
  if (t === 'sos') return 'SOS';
  const spaced = t.replace(/_/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function getSeverityMeta(severity?: string, type?: string): {
  edgeColor: string;
  isCritical: boolean;
} {
  const s = (severity || '').toLowerCase();
  const isSos = (type || '').toLowerCase() === 'sos';
  if (s === 'critical' || isSos) {
    return { edgeColor: 'var(--color-primary)', isCritical: true };
  }
  if (s === 'high') {
    return { edgeColor: 'var(--dash-red-accent)', isCritical: false };
  }
  if (s === 'medium') {
    return { edgeColor: 'var(--color-warning)', isCritical: false };
  }
  return { edgeColor: 'var(--color-info)', isCritical: false };
}

export const UrgentAlertsCard: React.FC<UrgentAlertsCardProps> = React.memo(
  ({
    isLoading,
    error,
    onRetry,
    alerts,
    highlightedBranchId,
    onLocateBranch,
    onAcknowledge,
    onNavigate,
  }) => {
    const [ackingId, setAckingId] = useState<string | null>(null);
    const visibleAlerts = alerts.slice(0, 3);

    const handleAck = async (alert: DashboardAlertItem) => {
      if (ackingId) return;
      setAckingId(alert.id);
      try {
        await onAcknowledge(alert);
      } finally {
        setAckingId(null);
      }
    };

    return (
      <section
        className="dash-card dash-alerts-card dash-enter"
        style={{ '--stagger': 3 } as React.CSSProperties}
        aria-label="Urgent Alerts Queue"
      >
        <div className="dash-panel-header">
          <div className="dash-panel-heading-min">
            <div className="dash-panel-title-row">
              <h2 className="dash-section-title">Urgent alerts</h2>
              <span className="dash-live-chip-sm">
                <span
                  className="dash-dot-core"
                  style={{ backgroundColor: 'var(--color-success)' }}
                />
                <span>Live</span>
              </span>
              {!isLoading && !error && alerts.length > 0 && (
                <span className="dash-count-badge is-alert dash-num">{alerts.length}</span>
              )}
            </div>
            <p className="dash-section-sub" title="SOS, welfare & patrol breaches">
              SOS, welfare &amp; patrol breaches
            </p>
          </div>

          <button
            type="button"
            className="dash-link-btn"
            onClick={() => onNavigate('/alerts')}
          >
            <span>View all ({alerts.length})</span>
            <ArrowRight size={13} />
          </button>
        </div>

        {error ? (
          <div className="dash-state-box" role="alert">
            <p className="dash-state-text" title={error}>
              {error}
            </p>
            <button type="button" className="dash-retry-btn" onClick={onRetry}>
              <RefreshCw size={13} />
              <span>Retry</span>
            </button>
          </div>
        ) : isLoading ? (
          <div className="dash-alerts-list" aria-label="Loading urgent alerts">
            {[0, 1, 2].map((i) => (
              <div key={i} className="dash-alert-item is-skel">
                <div className="dash-skel" style={{ width: '28px', height: '28px', borderRadius: '8px', flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div className="dash-skel" style={{ width: '78%', height: '12px' }} />
                  <div className="dash-skel" style={{ width: '58%', height: '10px' }} />
                </div>
              </div>
            ))}
          </div>
        ) : visibleAlerts.length === 0 ? (
          <div className="dash-state-box">
            <div
              className="dash-empty-icon"
              style={{
                backgroundColor: 'var(--color-success-bg)',
                color: 'var(--color-success)',
              }}
            >
              <ShieldCheck size={18} />
            </div>
            <p className="dash-state-text" title="All clear — no open alerts.">
              All clear — no open alerts.
            </p>
          </div>
        ) : (
          <div className="dash-alerts-list">
            {visibleAlerts.map((alert) => {
              const sev = getSeverityMeta(alert.severity, alert.type);
              const branchId = alert.branch_id || alert.branch?.id;
              const isLocated = Boolean(branchId && highlightedBranchId === branchId);
              const typeLabel = getAlertTypeLabel(alert.type);
              const branchLabel = alert.branch?.name || 'Monitored Site';
              const clientSuffix = alert.clientName ? ` (${alert.clientName})` : '';
              const branchTz = extractBranchTimeZone(alert);
              const branchTimeStr = formatTimeInZone(alert.created_at, branchTz);
              const agoText = formatTimeAgo(alert.created_at);
              const titleText = alert.message?.trim()
                ? `${typeLabel}: ${alert.message.trim()}`
                : `${typeLabel} at ${branchLabel}`;
              const subText = `${branchLabel}${clientSuffix} • ${branchTimeStr} (${agoText})`;
              const subTitle = [subText, formatUtcTooltip(alert.created_at)].filter(Boolean).join(' • ');

              return (
                <article
                  key={alert.id}
                  className={`dash-alert-item${sev.isCritical ? ' is-critical' : ''}`}
                >
                  <span
                    className="dash-alert-edge"
                    style={{ backgroundColor: sev.edgeColor }}
                    aria-hidden="true"
                  />

                  <span
                    className="dash-alert-type-icon"
                    style={{
                      color: sev.isCritical ? 'var(--dash-red-accent)' : sev.edgeColor,
                      backgroundColor: sev.isCritical ? 'var(--dash-red-accent-bg)' : 'var(--dash-control-bg)',
                    }}
                    aria-hidden="true"
                  >
                    {getAlertTypeIcon(alert.type)}
                  </span>

                  <div className="dash-alert-body">
                    <div
                      className={`dash-alert-title${sev.isCritical ? ' is-critical' : ''}`}
                      title={titleText}
                    >
                      {titleText}
                    </div>
                    <div className="dash-alert-sub dash-num" title={subTitle}>
                      {subText}
                    </div>
                  </div>

                  <div className="dash-alert-actions">
                    <button
                      type="button"
                      className="dash-alert-icon-btn is-ack"
                      disabled={ackingId === alert.id}
                      onClick={() => handleAck(alert)}
                      title={ackingId === alert.id ? 'Acknowledging alert…' : 'Acknowledge alert'}
                      aria-label={`Acknowledge ${typeLabel} alert at ${branchLabel}`}
                    >
                      <Check size={14} />
                    </button>
                    {branchId && (
                      <button
                        type="button"
                        className={`dash-alert-icon-btn is-locate${isLocated ? ' is-active' : ''}`}
                        aria-pressed={isLocated}
                        onClick={() => onLocateBranch(branchId)}
                        title="Locate site on globe"
                        aria-label={`Locate ${branchLabel} on globe`}
                      >
                        <MapPin size={14} />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    );
  }
);

UrgentAlertsCard.displayName = 'UrgentAlertsCard';
