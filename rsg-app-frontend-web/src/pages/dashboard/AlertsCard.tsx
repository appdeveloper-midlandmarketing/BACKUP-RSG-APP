import React, { useState } from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';

interface AlertsCardProps {
  isLoading: boolean;
  alerts: any[];
  onAcknowledge: (alertId: string) => Promise<void>;
  onNavigate: (path: string) => void;
}

function getSeverityStyle(severity?: string): {
  edgeColor: string;
  badgeClass: string;
  isCritical: boolean;
} {
  const s = (severity || '').toLowerCase();
  if (s === 'critical') {
    return { edgeColor: 'var(--color-danger)', badgeClass: 'badge-danger', isCritical: true };
  }
  if (s === 'high') {
    return { edgeColor: 'var(--color-danger)', badgeClass: 'badge-danger', isCritical: false };
  }
  if (s === 'medium') {
    return { edgeColor: 'var(--color-warning)', badgeClass: 'badge-warning', isCritical: false };
  }
  return { edgeColor: 'var(--color-info)', badgeClass: 'badge-info', isCritical: false };
}

export const AlertsCard: React.FC<AlertsCardProps> = React.memo(
  ({ isLoading, alerts, onAcknowledge, onNavigate }) => {
    const [ackingId, setAckingId] = useState<string | null>(null);
    const visibleAlerts = alerts.slice(0, 6);

    const handleAck = async (id: string) => {
      if (ackingId) return;
      setAckingId(id);
      try {
        await onAcknowledge(id);
      } finally {
        setAckingId(null);
      }
    };

    return (
      <section
        className="dash-card dash-panel dash-enter"
        style={{ '--stagger': 7 } as React.CSSProperties}
        aria-label="Urgent Alerts Queue"
      >
        <div className="dash-panel-header">
          <div>
            <div className="dash-panel-title-row">
              <h2 className="dash-section-title">Urgent Alerts</h2>
              {!isLoading && alerts.length > 0 && (
                <span className="badge badge-danger dash-num">{alerts.length} open</span>
              )}
            </div>
            <p className="dash-section-sub">
              Operational anomalies, panic SOS and geofence breaches
            </p>
          </div>

          <button
            type="button"
            className="dash-link-btn"
            onClick={() => onNavigate('/alerts')}
          >
            <span>All Alerts</span>
            <ArrowRight size={14} />
          </button>
        </div>

        {isLoading ? (
          <div className="dash-alerts-list" aria-label="Loading urgent alerts">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="dash-alert-item"
                style={{ flexDirection: 'column', gap: '8px' }}
              >
                <div className="dash-skel" style={{ width: '150px', height: '14px' }} />
                <div className="dash-skel" style={{ width: '100%', height: '16px' }} />
              </div>
            ))}
          </div>
        ) : visibleAlerts.length === 0 ? (
          <div className="dash-empty">
            <div
              className="dash-empty-icon"
              style={{
                backgroundColor: 'var(--color-success-bg)',
                borderColor: 'var(--color-border)',
                color: 'var(--color-success)',
              }}
            >
              <ShieldCheck size={22} />
            </div>
            <p className="dash-empty-text">
              All systems normal — no active operational alerts detected.
            </p>
          </div>
        ) : (
          <div className="dash-alerts-list">
            {visibleAlerts.map((alert: any) => {
              const sev = getSeverityStyle(alert.severity);
              return (
                <div key={alert.id} className="dash-alert-item">
                  <span
                    className="dash-alert-edge"
                    style={{ backgroundColor: sev.edgeColor }}
                    aria-hidden="true"
                  />

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="dash-alert-head">
                      {sev.isCritical && (
                        <span
                          className="dash-dot-wrap"
                          aria-label="Critical alert"
                          title="Critical severity"
                        >
                          <span
                            className="dash-dot-ping"
                            style={{ backgroundColor: 'var(--color-primary)' }}
                          />
                          <span
                            className="dash-dot-core"
                            style={{ backgroundColor: 'var(--color-primary)' }}
                          />
                        </span>
                      )}
                      <span className={`badge ${sev.badgeClass}`}>{alert.severity || 'open'}</span>
                      <span className="dash-alert-type">
                        {(alert.type || 'alert').replace(/_/g, ' ').toUpperCase()}
                      </span>
                      <span className="dash-alert-branch">
                        &bull; {alert.branch?.name || 'Branch Hub'}
                      </span>
                    </div>

                    <div className="dash-alert-msg">{alert.message}</div>
                  </div>

                  <button
                    type="button"
                    className="dash-ack-btn"
                    disabled={ackingId === alert.id}
                    onClick={() => handleAck(alert.id)}
                  >
                    {ackingId === alert.id ? '...' : 'Ack'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  }
);

AlertsCard.displayName = 'AlertsCard';
