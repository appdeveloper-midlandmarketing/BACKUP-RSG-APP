import React, { useState } from 'react';
import { ArrowRight, MessageSquare, RefreshCw } from 'lucide-react';
import { formatTimeAgo, getInitials } from './dashboardTypes';

export interface DashboardClientRequestItem {
  id: string;
  client_id: string;
  client_name: string;
  client_photo?: string | null;
  branch_id?: string | null;
  branch_name?: string | null;
  title: string;
  message: string;
  status: 'open' | 'in_progress' | 'done' | string;
  created_at: string;
  updated_at?: string;
}

interface ClientRequestsCardProps {
  isLoading: boolean;
  error?: string | null;
  onRetry: () => void;
  requests: DashboardClientRequestItem[];
  rangeLabel: string;
  onNavigate: (path: string) => void;
}

const ClientLogoAvatar: React.FC<{ name: string; photoUrl?: string | null }> = React.memo(
  ({ name, photoUrl }) => {
    const [failed, setFailed] = useState(false);

    if (photoUrl && !failed) {
      return (
        <div className="dash-avatar is-sm">
          <img
            src={photoUrl}
            alt={name}
            width={34}
            height={34}
            loading="lazy"
            decoding="async"
            onError={() => setFailed(true)}
          />
        </div>
      );
    }

    return (
      <div className="dash-avatar is-sm is-initials" aria-hidden="true">
        {getInitials(name, 'CL')}
      </div>
    );
  }
);

ClientLogoAvatar.displayName = 'ClientLogoAvatar';

function getRequestStatusChip(status?: string): {
  label: string;
  badgeClass: string;
  unread: boolean;
} {
  if (status === 'done') {
    return { label: 'Done', badgeClass: 'badge-success', unread: false };
  }
  if (status === 'in_progress') {
    return { label: 'Replied', badgeClass: 'badge-info', unread: false };
  }
  return { label: 'New', badgeClass: 'badge-danger', unread: true };
}

export const ClientRequestsCard: React.FC<ClientRequestsCardProps> = React.memo(
  ({ isLoading, error, onRetry, requests, rangeLabel, onNavigate }) => {
    const unreadCount = requests.filter((r) => r.status === 'open').length;
    const visibleRequests = requests.slice(0, 3);

    return (
      <section
        className="dash-card dash-bottom-card dash-enter"
        style={{ '--stagger': 8 } as React.CSSProperties}
        aria-label="Client Requests"
      >
        <div className="dash-panel-header">
          <div className="dash-panel-heading-min">
            <div className="dash-panel-title-row">
              <h2 className="dash-section-title">Client requests</h2>
              <span className="dash-chip-neutral">{rangeLabel}</span>
              {!isLoading && !error && unreadCount > 0 && (
                <span className="dash-count-badge is-alert dash-num">{unreadCount} new</span>
              )}
            </div>
            <p className="dash-section-sub">Messages &amp; action threads from client sites</p>
          </div>

          <button
            type="button"
            className="dash-link-btn"
            onClick={() => onNavigate('/clients')}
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
          <div className="dash-req-list" aria-label="Loading client requests">
            {[0, 1, 2].map((i) => (
              <div key={i} className="dash-req-row">
                <div
                  className="dash-skel"
                  style={{ width: '34px', height: '34px', borderRadius: '50%' }}
                />
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  <div className="dash-skel" style={{ width: '130px', height: '12px' }} />
                  <div className="dash-skel" style={{ width: '90%', height: '11px' }} />
                </div>
              </div>
            ))}
          </div>
        ) : visibleRequests.length === 0 ? (
          <div className="dash-state-box">
            <div className="dash-empty-icon">
              <MessageSquare size={18} />
            </div>
            <p className="dash-state-text" title="No client requests yet.">
              No client requests yet.
            </p>
          </div>
        ) : (
          <div className="dash-req-list">
            {visibleRequests.map((req) => {
              const chip = getRequestStatusChip(req.status);
              return (
                <button
                  key={req.id}
                  type="button"
                  className="dash-req-row"
                  onClick={() => onNavigate(`/clients/${req.client_id}`)}
                >
                  <div className="dash-avatar-wrap">
                    <ClientLogoAvatar name={req.client_name} photoUrl={req.client_photo} />
                    {chip.unread && (
                      <span
                        className="dash-unread-dot"
                        title="Unread new request"
                        aria-label="Unread"
                      />
                    )}
                  </div>

                  <div className="dash-req-body">
                    <div className="dash-req-top">
                      <span
                        className="dash-req-title"
                        title={req.branch_name || req.client_name}
                      >
                        {req.branch_name || req.client_name}
                      </span>
                      <span className="dash-req-time dash-num">
                        {formatTimeAgo(req.created_at)}
                      </span>
                    </div>

                    <div
                      className="dash-req-preview"
                      title={req.title ? `${req.title}: ${req.message}` : req.message}
                    >
                      {req.title ? `${req.title}: ${req.message}` : req.message}
                    </div>
                  </div>

                  <span className={`badge ${chip.badgeClass}`} style={{ flexShrink: 0 }}>
                    {chip.label}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>
    );
  }
);

ClientRequestsCard.displayName = 'ClientRequestsCard';
