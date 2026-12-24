import React from 'react';
import { ArrowRight, MessageSquare, MessageSquarePlus, RefreshCw } from 'lucide-react';
import type { ClientRequestItem } from '../../types';
import { getInitials } from './dashboardTypes';
import {
  formatCompactBranchTime,
  formatViewerLocalTooltip,
  getViewerTimeZone,
  resolveRecordTimeZone,
  type BranchTimeZoneMap,
} from '../../utils/timezone';

interface MyRequestsCardProps {
  isLoading: boolean;
  error?: string | null;
  onRetry: () => void;
  requests: ClientRequestItem[];
  branchTzMap?: BranchTimeZoneMap;
  rangeLabel: string;
  onNavigate: (path: string) => void;
  onOpenNewRequest: () => void;
}

function getStatusChip(req: ClientRequestItem): {
  label: string;
  badgeClass: string;
  hasUnreadReply: boolean;
} {
  if (req.status === 'done') {
    return { label: 'Done', badgeClass: 'badge-success', hasUnreadReply: false };
  }
  if (req.status === 'in_progress' || Boolean(req.reply)) {
    return { label: 'Replied', badgeClass: 'badge-info', hasUnreadReply: Boolean(req.reply) };
  }
  return { label: 'New', badgeClass: 'badge-danger', hasUnreadReply: false };
}

export const MyRequestsCard: React.FC<MyRequestsCardProps> = React.memo(
  ({ isLoading, error, onRetry, requests, branchTzMap, rangeLabel, onNavigate, onOpenNewRequest }) => {
    const visible = requests.slice(0, 2);

    return (
      <section
        className="cp-card cp-requests-card cp-enter"
        style={{ '--stagger': 4 } as React.CSSProperties}
        aria-label="My Requests"
      >
        <div className="cp-panel-header">
          <div className="cp-panel-heading-min">
            <div className="cp-panel-title-row">
              <h2 className="cp-section-title">My requests</h2>
              <span className="cp-chip-neutral">{rangeLabel}</span>
            </div>
            <p className="cp-section-sub">Support threads &amp; replies</p>
          </div>

          <button
            type="button"
            className="cp-link-btn"
            onClick={() => onNavigate('/requests')}
          >
            <span>View details</span>
            <ArrowRight size={13} />
          </button>
        </div>

        {error ? (
          <div className="cp-state-box is-compact" role="alert">
            <p className="cp-state-text" title={error}>
              {error}
            </p>
            <button type="button" className="cp-retry-btn" onClick={onRetry}>
              <RefreshCw size={13} />
              <span>Retry</span>
            </button>
          </div>
        ) : isLoading ? (
          <div className="cp-req-list" aria-label="Loading my requests">
            {[0, 1].map((i) => (
              <div key={i} className="cp-req-row">
                <div className="cp-skel" style={{ width: '32px', height: '32px', borderRadius: '50%' }} />
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  <div className="cp-skel" style={{ width: '110px', height: '12px' }} />
                  <div className="cp-skel" style={{ width: '85%', height: '11px' }} />
                </div>
              </div>
            ))}
          </div>
        ) : visible.length === 0 ? (
          <div className="cp-state-box is-compact">
            <div className="cp-empty-icon">
              <MessageSquare size={17} />
            </div>
            <p className="cp-state-text" title="No requests in this period.">
              No requests in this period.
            </p>
          </div>
        ) : (
          <div className="cp-req-list">
            {visible.map((req) => {
              const chip = getStatusChip(req);
              const branchLabel = req.branch_name || 'General';
              const previewText = req.reply
                ? `Reply: ${req.reply}`
                : req.title
                ? `${req.title}: ${req.message}`
                : req.message;
              const timeIso = req.replied_at || req.updated_at || req.created_at;
              const reqTz = req.branch_id
                ? resolveRecordTimeZone(req, branchTzMap)
                : getViewerTimeZone();
              const formattedTime = formatCompactBranchTime(timeIso, reqTz);
              const viewerTooltip = formatViewerLocalTooltip(timeIso);

              return (
                <button
                  key={req.id}
                  type="button"
                  className="cp-req-row"
                  onClick={() => onNavigate('/requests')}
                >
                  <div className="cp-avatar-wrap">
                    <div className="cp-avatar is-sm is-initials" aria-hidden="true">
                      {getInitials(branchLabel, 'RQ')}
                    </div>
                    {chip.hasUnreadReply && (
                      <span
                        className="cp-unread-dot"
                        title="New reply"
                        aria-label="New reply"
                      />
                    )}
                  </div>

                  <div className="cp-req-body">
                    <div className="cp-req-top">
                      <span className="cp-req-title" title={branchLabel}>
                        {branchLabel}
                      </span>
                      <span className="cp-req-time cp-num" title={viewerTooltip}>
                        {formattedTime}
                      </span>
                    </div>
                    <div className="cp-req-preview" title={previewText}>
                      {previewText}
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

        <div className="cp-req-footer">
          <button
            type="button"
            className="cp-new-req-link"
            onClick={onOpenNewRequest}
          >
            <MessageSquarePlus size={14} />
            <span>New request</span>
          </button>
        </div>
      </section>
    );
  }
);

MyRequestsCard.displayName = 'MyRequestsCard';
