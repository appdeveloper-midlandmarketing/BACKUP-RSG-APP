import React, { useState } from 'react';
import { ArrowRight, FileDown, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { clientApi } from '../../api/client';
import type { ClientApprovedIncidentItem } from '../../types';
import { normalizeMediaUrl } from './dashboardTypes';
import {
  formatDateTimeInZone,
  formatViewerLocalTooltip,
  resolveRecordTimeZone,
  type BranchTimeZoneMap,
} from '../../utils/timezone';

export interface RecentIncidentsCardProps {
  isLoading: boolean;
  error?: string | null;
  onRetry: () => void;
  incidents: ClientApprovedIncidentItem[];
  branchTzMap?: BranchTimeZoneMap;
  rangeLabel: string;
  branchId?: string;
  onNavigate: (path: string) => void;
}

function getSeverityBadgeClass(severity?: string | null): string {
  const s = (severity || '').toLowerCase();
  if (s === 'critical' || s === 'high') return 'badge-danger';
  if (s === 'medium') return 'badge-warning';
  return 'badge-info';
}

const IncidentThumb: React.FC<{ photoUrl?: string; title: string }> = React.memo(
  ({ photoUrl, title }) => {
    const [failed, setFailed] = useState(false);

    if (photoUrl && !failed) {
      return (
        <div className="cp-inc-thumb">
          <img
            src={photoUrl}
            alt={title}
            width={40}
            height={40}
            loading="lazy"
            decoding="async"
            onError={() => setFailed(true)}
          />
        </div>
      );
    }

    return (
      <div className="cp-inc-thumb is-fallback" aria-hidden="true">
        <ShieldAlert size={16} />
      </div>
    );
  }
);

IncidentThumb.displayName = 'IncidentThumb';

const RecentIncidentsCard: React.FC<RecentIncidentsCardProps> = React.memo(
  ({ isLoading, error, onRetry, incidents, branchTzMap, rangeLabel, branchId, onNavigate }) => {
    const [downloadingId, setDownloadingId] = useState<string | null>(null);
    const [pdfError, setPdfError] = useState<string | null>(null);
    const visible = incidents.slice(0, 3);
    const branchQuery = branchId ? `?branch_id=${encodeURIComponent(branchId)}` : '';

    const handleDownloadPdf = async (inc: ClientApprovedIncidentItem) => {
      if (downloadingId) return;
      setDownloadingId(inc.id);
      setPdfError(null);
      try {
        const blob = await clientApi.downloadIncidentPdf(inc.id);
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Incident-${inc.incident_number || inc.id}.pdf`;
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        document.body.removeChild(a);
      } catch (err: any) {
        setPdfError(err?.message || 'Unable to download PDF.');
      } finally {
        setDownloadingId(null);
      }
    };

    return (
      <section
        className="cp-card cp-bottom-card cp-enter"
        style={{ '--stagger': 8 } as React.CSSProperties}
        aria-label="Recent Approved Incidents"
      >
        <div className="cp-panel-header">
          <div className="cp-panel-heading-min">
            <div className="cp-panel-title-row">
              <h2 className="cp-section-title">Recent incidents</h2>
              <span className="cp-chip-neutral">{rangeLabel}</span>
            </div>
            <p className="cp-section-sub">Manager-approved reports only</p>
          </div>

          <button
            type="button"
            className="cp-link-btn"
            onClick={() => onNavigate(`/incidents${branchQuery}`)}
          >
            <span>View details</span>
            <ArrowRight size={13} />
          </button>
        </div>

        {pdfError && (
          <div className="cp-inline-warn" role="alert">
            <span className="cp-ellipsis" title={pdfError}>
              {pdfError}
            </span>
          </div>
        )}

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
          <div className="cp-inc-list" aria-label="Loading recent incidents">
            {[0, 1, 2].map((i) => (
              <div key={i} className="cp-inc-row">
                <div className="cp-skel" style={{ width: '40px', height: '40px', borderRadius: '10px', flexShrink: 0 }} />
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  <div className="cp-skel" style={{ width: '78%', height: '12px' }} />
                  <div className="cp-skel" style={{ width: '58%', height: '10px' }} />
                </div>
                <div className="cp-skel" style={{ width: '32px', height: '32px', borderRadius: '8px' }} />
              </div>
            ))}
          </div>
        ) : visible.length === 0 ? (
          <div className="cp-state-box">
            <div
              className="cp-empty-icon"
              style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)' }}
            >
              <ShieldCheck size={18} />
            </div>
            <p className="cp-state-text">No approved incidents in this period.</p>
          </div>
        ) : (
          <div className="cp-inc-list">
            {visible.map((inc) => {
              const firstPhoto = inc.photos?.[0]?.file_url
                ? normalizeMediaUrl(inc.photos[0].file_url)
                : '';
              const incTz = resolveRecordTimeZone(inc, branchTzMap);
              const metaText = `${inc.branch_name} • ${formatDateTimeInZone(inc.time_of_event, incTz)}`;
              const viewerTooltip = formatViewerLocalTooltip(inc.time_of_event);

              return (
                <article key={inc.id} className="cp-inc-row">
                  <IncidentThumb photoUrl={firstPhoto} title={inc.title} />

                  <div className="cp-inc-body">
                    <div className="cp-inc-top">
                      <button
                        type="button"
                        className="cp-inc-title"
                        title={inc.title}
                        onClick={() => onNavigate(`/incidents${branchQuery}`)}
                      >
                        {inc.title}
                      </button>
                      <span
                        className={`badge ${getSeverityBadgeClass(inc.severity)}`}
                        style={{ flexShrink: 0 }}
                      >
                        {inc.severity}
                      </span>
                    </div>

                    <div className="cp-inc-meta cp-num" title={viewerTooltip || metaText}>
                      {metaText}
                    </div>
                  </div>

                  <button
                    type="button"
                    className="cp-pdf-btn"
                    onClick={() => handleDownloadPdf(inc)}
                    disabled={downloadingId === inc.id}
                    aria-label={`Download PDF report for ${inc.title}`}
                    title="Download PDF report"
                  >
                    <FileDown size={14} className={downloadingId === inc.id ? 'cp-spin' : undefined} />
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>
    );
  }
);

RecentIncidentsCard.displayName = 'RecentIncidentsCard';

export default RecentIncidentsCard;
