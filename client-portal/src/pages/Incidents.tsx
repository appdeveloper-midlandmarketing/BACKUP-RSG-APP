import React, { useEffect, useState } from 'react';
import {
  ShieldAlert,
  FileDown,
  Image as ImageIcon,
  ExternalLink,
  Calendar,
  MapPin,
  CheckCircle,
} from 'lucide-react';
import { clientApi } from '../api/client';
import { ClientApprovedIncidentItem, ClientIncidentPhoto } from '../types';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Modal } from '../components/common/Modal';
import { Skeleton } from '../components/common/Skeleton';
import { ErrorBanner } from '../components/common/ErrorBanner';
import { EmptyState } from '../components/common/EmptyState';

export const Incidents: React.FC = () => {
  const [incidents, setIncidents] = useState<ClientApprovedIncidentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Photo viewer modal state
  const [viewingPhotos, setViewingPhotos] = useState<ClientIncidentPhoto[] | null>(null);
  const [activePhotoTitle, setActivePhotoTitle] = useState('');

  const loadIncidents = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await clientApi.getIncidents();
      setIncidents(res || []);
    } catch (err: any) {
      setError(err.message || 'Failed to retrieve approved incidents.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadIncidents();
  }, []);

  const handleDownloadPdf = async (incident: ClientApprovedIncidentItem) => {
    setDownloadingId(incident.id);
    try {
      const blob = await clientApi.downloadIncidentPdf(incident.id);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Incident-${incident.incident_number || incident.id}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (err: any) {
      alert(`Could not download PDF report: ${err.message || 'Network error'}`);
    } finally {
      setDownloadingId(null);
    }
  };

  const getSeverityBadge = (severity: string) => {
    const s = severity.toLowerCase();
    let bg = 'var(--color-bg-darker)';
    let color = 'var(--color-text-muted)';

    if (s === 'critical' || s === 'high') {
      bg = 'var(--color-danger-bg)';
      color = 'var(--color-danger)';
    } else if (s === 'medium') {
      bg = 'var(--color-warning-bg)';
      color = 'var(--color-warning)';
    } else if (s === 'low') {
      bg = 'var(--color-info-bg)';
      color = 'var(--color-info)';
    }

    return (
      <span
        style={{
          padding: '0.2rem 0.6rem',
          borderRadius: 'var(--radius-sm)',
          fontSize: '0.75rem',
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: '0.04em',
          backgroundColor: bg,
          color,
          border: '1px solid var(--color-border)',
        }}
      >
        {severity}
      </span>
    );
  };

  return (
    <div>
      <div style={{ marginBottom: '1.5rem' }}>
        <h1
          style={{
            fontSize: '1.625rem',
            fontWeight: 800,
            color: 'var(--color-text)',
            margin: '0 0 0.25rem 0',
          }}
        >
          Security Incidents
        </h1>
        <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          Manager-approved incident reports, verified details, and downloadable documentation.
        </p>
      </div>

      {error && <ErrorBanner message={error} type="error" onDismiss={() => setError(null)} />}

      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <Skeleton height="140px" />
          <Skeleton height="140px" />
        </div>
      ) : incidents.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ShieldAlert size={40} />}
            title="No approved incidents"
            description="All sites are currently operating securely with no recorded reportable incidents."
          />
        </Card>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {incidents.map((inc) => (
            <Card key={inc.id}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '1rem',
                  marginBottom: '1rem',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.375rem' }}>
                    <span
                      style={{
                        fontSize: '0.8125rem',
                        fontWeight: 700,
                        color: 'var(--color-primary)',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      #{inc.incident_number}
                    </span>
                    {getSeverityBadge(inc.severity)}
                    <span
                      style={{
                        padding: '0.2rem 0.5rem',
                        backgroundColor: 'var(--color-bg-darker)',
                        border: '1px solid var(--color-border)',
                        borderRadius: 'var(--radius-sm)',
                        fontSize: '0.75rem',
                        color: 'var(--color-text-muted)',
                      }}
                    >
                      {inc.category_name}
                    </span>
                  </div>

                  <h3
                    style={{
                      margin: 0,
                      fontSize: '1.125rem',
                      fontWeight: 700,
                      color: 'var(--color-text)',
                    }}
                  >
                    {inc.title}
                  </h3>
                </div>

                {/* PDF Download Button */}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleDownloadPdf(inc)}
                  loading={downloadingId === inc.id}
                  icon={<FileDown size={16} />}
                >
                  Download PDF Report
                </Button>
              </div>

              {/* Location & Time meta */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '1.5rem',
                  fontSize: '0.8125rem',
                  color: 'var(--color-text-muted)',
                  marginBottom: '1rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                  <MapPin size={14} />
                  <span>{inc.branch_name} {inc.location_name ? `• ${inc.location_name}` : ''}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                  <Calendar size={14} />
                  <span>
                    Event: {new Date(inc.time_of_event).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                  </span>
                </div>
                {inc.approved_at && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', color: 'var(--color-success)' }}>
                    <CheckCircle size={14} />
                    <span>Approved by {inc.approved_by_name || 'Management'}</span>
                  </div>
                )}
              </div>

              {/* Description & Action */}
              <div
                style={{
                  backgroundColor: 'var(--color-bg-darker)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  padding: '0.875rem 1rem',
                  fontSize: '0.875rem',
                  marginBottom: '1rem',
                }}
              >
                <div style={{ fontWeight: 600, color: 'var(--color-text)', marginBottom: '0.25rem' }}>
                  Description:
                </div>
                <div style={{ color: 'var(--color-text-muted)', lineHeight: 1.5, marginBottom: '0.75rem' }}>
                  {inc.description}
                </div>

                <div style={{ fontWeight: 600, color: 'var(--color-text)', marginBottom: '0.25rem' }}>
                  Action Taken:
                </div>
                <div style={{ color: 'var(--color-text-muted)', lineHeight: 1.5 }}>
                  {inc.actions_taken || 'Incident managed and addressed by responding personnel.'}
                </div>
              </div>

              {/* Attached Photos */}
              {inc.photos && inc.photos.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setViewingPhotos(inc.photos);
                      setActivePhotoTitle(`Evidence Photos - #${inc.incident_number}`);
                    }}
                    icon={<ImageIcon size={15} />}
                  >
                    View Attached Photos ({inc.photos.length})
                  </Button>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {/* Photo Viewer Modal */}
      <Modal
        isOpen={Boolean(viewingPhotos)}
        onClose={() => setViewingPhotos(null)}
        title={activePhotoTitle || 'Incident Evidence'}
        maxWidth="720px"
      >
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
          {viewingPhotos?.map((p) => (
            <div
              key={p.id}
              style={{
                backgroundColor: 'var(--color-bg-darker)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                overflow: 'hidden',
              }}
            >
              <img
                src={p.file_url}
                alt={p.file_name}
                style={{
                  width: '100%',
                  height: '180px',
                  objectFit: 'cover',
                  display: 'block',
                }}
              />
              <div style={{ padding: '0.5rem', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                {p.file_name}
              </div>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
};
