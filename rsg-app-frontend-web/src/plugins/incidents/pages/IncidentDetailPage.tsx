import React, { useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  FileDown,
  CheckCircle2,
  ShieldCheck,
  Lock,
  Clock,
  MapPin,
  Calendar,
  User,
  Building,
  AlertTriangle,
  History as HistoryIcon,
  Phone,
  Mail,
  ShieldAlert,
} from 'lucide-react';
import { Card } from '../../../components/common/Card';
import { Button } from '../../../components/common/Button';
import { ErrorBanner } from '../../../components/common/ErrorBanner';
import { incidentsApi } from '../api';
import type { Incident, IncidentSeverity, IncidentStatus } from '../types';
import { IncidentMap } from '../components/IncidentMap';
import { IncidentMediaGallery } from '../components/IncidentMediaGallery';
import { IncidentStatusModal } from '../components/IncidentStatusModal';
import {
  extractBranchTimeZone,
  formatDateInZone,
  formatDateTimeInZone,
  formatTimeInZone,
  formatUtcTooltip,
} from '../../../utils/timezone';

export const IncidentDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [statusModalAction, setStatusModalAction] = useState<'reviewed' | 'approved' | 'closed' | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);

  // 1. Fetch Incident Details
  const {
    data: incident,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['incidentDetail', id],
    queryFn: () => incidentsApi.getIncidentById(id!),
    enabled: Boolean(id),
  });

  // Status Workflow Mutations
  const reviewMutation = useMutation({
    mutationFn: (notes?: string) => incidentsApi.reviewIncident(id!, notes),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['incidentDetail', id] });
      queryClient.invalidateQueries({ queryKey: ['incidentsList'] });
      queryClient.invalidateQueries({ queryKey: ['incidentStats'] });
      setStatusModalAction(null);
    },
  });

  const approveMutation = useMutation({
    mutationFn: (notes?: string) => incidentsApi.approveIncident(id!, notes),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['incidentDetail', id] });
      queryClient.invalidateQueries({ queryKey: ['incidentsList'] });
      queryClient.invalidateQueries({ queryKey: ['incidentStats'] });
      setStatusModalAction(null);
    },
  });

  const closeMutation = useMutation({
    mutationFn: (notes: string) => incidentsApi.closeIncident(id!, notes),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['incidentDetail', id] });
      queryClient.invalidateQueries({ queryKey: ['incidentsList'] });
      queryClient.invalidateQueries({ queryKey: ['incidentStats'] });
      setStatusModalAction(null);
    },
  });

  const handleDownloadPdf = async () => {
    if (!incident) return;
    setDownloadError(null);
    setIsDownloading(true);
    try {
      await incidentsApi.downloadPdf(incident.id, incident.incident_number);
    } catch (err: any) {
      setDownloadError(err?.message || 'Failed to download official PDF report');
    } finally {
      setIsDownloading(false);
    }
  };

  const getStatusBadge = (status: IncidentStatus) => {
    switch (status) {
      case 'draft':
        return (
          <span
            style={{
              padding: '4px 10px',
              borderRadius: '6px',
              fontSize: '0.8rem',
              fontWeight: 600,
              backgroundColor: 'var(--color-surface-hover)',
              color: 'var(--color-text-muted)',
              border: '1px solid var(--color-border)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Clock size={14} /> Draft
          </span>
        );
      case 'submitted':
        return (
          <span
            style={{
              padding: '4px 10px',
              borderRadius: '6px',
              fontSize: '0.8rem',
              fontWeight: 600,
              backgroundColor: 'var(--color-warning-bg)',
              color: 'var(--color-warning)',
              border: '1px solid rgba(245, 158, 11, 0.4)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <AlertTriangle size={14} /> Submitted
          </span>
        );
      case 'reviewed':
        return (
          <span
            style={{
              padding: '4px 10px',
              borderRadius: '6px',
              fontSize: '0.8rem',
              fontWeight: 600,
              backgroundColor: 'var(--color-info-bg)',
              color: 'var(--color-info)',
              border: '1px solid rgba(59, 130, 246, 0.4)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <CheckCircle2 size={14} /> Reviewed
          </span>
        );
      case 'approved':
        return (
          <span
            style={{
              padding: '4px 10px',
              borderRadius: '6px',
              fontSize: '0.8rem',
              fontWeight: 600,
              backgroundColor: 'var(--color-success-bg)',
              color: 'var(--color-success)',
              border: '1px solid rgba(16, 185, 129, 0.4)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <ShieldCheck size={14} /> Approved & Signed Off
          </span>
        );
      case 'closed':
        return (
          <span
            style={{
              padding: '4px 10px',
              borderRadius: '6px',
              fontSize: '0.8rem',
              fontWeight: 600,
              backgroundColor: 'rgba(255, 255, 255, 0.08)',
              color: 'var(--color-text)',
              border: '1px solid var(--color-border)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Lock size={14} /> Closed & Locked
          </span>
        );
    }
  };

  const getSeverityBadge = (severity: IncidentSeverity) => {
    switch (severity) {
      case 'low':
        return (
          <span style={{ padding: '4px 10px', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 600, backgroundColor: 'rgba(16, 185, 129, 0.15)', color: '#10b981' }}>
            Low Severity
          </span>
        );
      case 'medium':
        return (
          <span style={{ padding: '4px 10px', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 600, backgroundColor: 'rgba(59, 130, 246, 0.15)', color: '#3b82f6' }}>
            Medium Severity
          </span>
        );
      case 'high':
        return (
          <span style={{ padding: '4px 10px', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 600, backgroundColor: 'rgba(245, 158, 11, 0.2)', color: '#f59e0b' }}>
            High Severity
          </span>
        );
      case 'critical':
        return (
          <span style={{ padding: '4px 10px', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 700, backgroundColor: 'rgba(235, 5, 5, 0.25)', color: '#ff4d4d', border: '1px solid rgba(235, 5, 5, 0.5)' }}>
            CRITICAL SEVERITY
          </span>
        );
    }
  };

  if (isLoading) {
    return (
      <div style={{ padding: '40px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
        Loading incident details...
      </div>
    );
  }

  if (error || !incident) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <Button variant="secondary" onClick={() => navigate('/incidents')} style={{ alignSelf: 'flex-start' }}>
          <ArrowLeft size={16} /> Back to Incidents
        </Button>
        <ErrorBanner message={error ? (error as Error).message : 'Incident not found'} />
      </div>
    );
  }

  const isApprovedOrClosed = incident.status === 'approved' || incident.status === 'closed';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Top Navigation & Action Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <Button
            variant="secondary"
            onClick={() => navigate('/incidents')}
            style={{ padding: '8px 12px', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <ArrowLeft size={16} /> Incidents
          </Button>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <h1 style={{ fontSize: '1.65rem', fontWeight: 700, color: 'var(--color-text)', margin: 0 }}>
                {incident.incident_number}
              </h1>
              {getStatusBadge(incident.status)}
              {getSeverityBadge(incident.severity)}
            </div>
            <div style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem', marginTop: '4px' }}>
              Category: <strong style={{ color: 'var(--color-text)' }}>{incident.category_name}</strong> &bull; Branch:{' '}
              <strong style={{ color: 'var(--color-text)' }}>{incident.branch_name}</strong>
            </div>
          </div>
        </div>

        {/* Workflow Action Buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {/* Download PDF button */}
          <Button
            variant={isApprovedOrClosed ? 'primary' : 'secondary'}
            onClick={handleDownloadPdf}
            disabled={!isApprovedOrClosed || isDownloading}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            title={
              !isApprovedOrClosed
                ? 'Official PDF reports can only be generated once an incident is Approved or Closed'
                : 'Download official signed PDF report'
            }
          >
            <FileDown size={16} />
            {isDownloading ? 'Generating PDF...' : 'Download PDF Report'}
          </Button>

          {/* Review Button */}
          {incident.status === 'submitted' && (
            <Button
              variant="secondary"
              onClick={() => setStatusModalAction('reviewed')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <CheckCircle2 size={16} color="var(--color-info)" /> Review
            </Button>
          )}

          {/* Approve Button */}
          {(incident.status === 'submitted' || incident.status === 'reviewed') && (
            <Button
              variant="primary"
              onClick={() => setStatusModalAction('approved')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', backgroundColor: '#10b981' }}
            >
              <ShieldCheck size={16} /> Approve & Sign Off
            </Button>
          )}

          {/* Close Button */}
          {incident.status !== 'closed' && (
            <Button
              variant="secondary"
              onClick={() => setStatusModalAction('closed')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <Lock size={16} /> Close Incident
            </Button>
          )}
        </div>
      </div>

      {downloadError && (
        <div
          style={{
            padding: '12px 16px',
            backgroundColor: 'var(--color-danger-bg)',
            border: '1px solid var(--color-danger)',
            borderRadius: '6px',
            color: 'var(--color-danger)',
            fontSize: '0.88rem',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <AlertTriangle size={18} />
          <span>{downloadError}</span>
        </div>
      )}

      {/* Main Content Layout: 2 Columns */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1.1fr)', gap: '20px' }}>
        {/* Left Column: Details, Description, Actions Taken, Witnesses, Gallery */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Overview / Title Card */}
          <Card style={{ padding: '20px' }}>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 600, color: 'var(--color-text)', margin: '0 0 12px 0' }}>
              {incident.title}
            </h2>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: '16px',
                paddingTop: '12px',
                borderTop: '1px solid var(--color-border)',
              }}
            >
              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
                  Time of Event (Branch Time)
                </div>
                <div
                  style={{ fontSize: '0.9rem', color: 'var(--color-text)', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}
                  title={formatUtcTooltip(incident.time_of_event)}
                >
                  <Calendar size={14} color="var(--color-primary)" />
                  {formatDateTimeInZone(incident.time_of_event, extractBranchTimeZone(incident))}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
                  Location / Zone
                </div>
                <div style={{ fontSize: '0.9rem', color: 'var(--color-text)', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <MapPin size={14} color="var(--color-primary)" />
                  {incident.location_name}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
                  Branch / Client Site
                </div>
                <div style={{ fontSize: '0.9rem', color: 'var(--color-text)', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Building size={14} color="var(--color-primary)" />
                  {incident.branch_name}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
                  Shift Reference
                </div>
                <div style={{ fontSize: '0.9rem', color: 'var(--color-text)', marginTop: '4px' }}>
                  {incident.shift_name || 'Standard Rota'}
                </div>
              </div>
            </div>
          </Card>

          {/* Description Section */}
          <Card style={{ padding: '20px' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--color-text)', margin: '0 0 10px 0' }}>
              Incident Description
            </h3>
            <div
              style={{
                fontSize: '0.92rem',
                lineHeight: '1.6',
                color: 'var(--color-text)',
                whiteSpace: 'pre-wrap',
                backgroundColor: 'var(--color-bg-darker)',
                padding: '14px',
                borderRadius: '6px',
                border: '1px solid var(--color-border)',
              }}
            >
              {incident.description}
            </div>
          </Card>

          {/* Actions Taken Section */}
          <Card style={{ padding: '20px' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--color-text)', margin: '0 0 10px 0' }}>
              Actions Taken by Security
            </h3>
            <div
              style={{
                fontSize: '0.92rem',
                lineHeight: '1.6',
                color: 'var(--color-text)',
                whiteSpace: 'pre-wrap',
                backgroundColor: 'var(--color-bg-darker)',
                padding: '14px',
                borderRadius: '6px',
                border: '1px solid var(--color-border)',
              }}
            >
              {incident.actions_taken}
            </div>
          </Card>

          {/* Witnesses Section */}
          {incident.witnesses && (
            <Card style={{ padding: '20px' }}>
              <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--color-text)', margin: '0 0 10px 0' }}>
                Witnesses & Statements
              </h3>
              <div
                style={{
                  fontSize: '0.92rem',
                  lineHeight: '1.6',
                  color: 'var(--color-text)',
                  whiteSpace: 'pre-wrap',
                  backgroundColor: 'var(--color-bg-darker)',
                  padding: '14px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border)',
                }}
              >
                {incident.witnesses}
              </div>
            </Card>
          )}

          {/* Evidence Photo & Video Gallery */}
          <Card style={{ padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--color-text)', margin: 0 }}>
                Photo & Video Evidence
              </h3>
              <span style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                {(incident.attachments?.length || 0)} {(incident.attachments?.length || 0) === 1 ? 'file' : 'files'} attached
              </span>
            </div>
            <IncidentMediaGallery attachments={incident.attachments || []} />
          </Card>
        </div>

        {/* Right Column: Location Map, Reporting Officer, Sign-Off Status, History Timeline */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Map Location Card */}
          <Card style={{ padding: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
              <MapPin size={18} color="var(--color-primary)" />
              <h3 style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--color-text)', margin: 0 }}>
                Location Map
              </h3>
            </div>
            <IncidentMap incident={incident} height="240px" />
          </Card>

          {/* Reporting Guard Info */}
          <Card style={{ padding: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
              <User size={18} color="var(--color-primary)" />
              <h3 style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--color-text)', margin: 0 }}>
                Reporting Officer
              </h3>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.88rem' }}>
              <div style={{ fontWeight: 600, color: 'var(--color-text)' }}>
                {incident.guard_name || 'Guard Officer'}
              </div>
              {incident.guard_email && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--color-text-muted)' }}>
                  <Mail size={14} /> {incident.guard_email}
                </div>
              )}
              {incident.guard_phone && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--color-text-muted)' }}>
                  <Phone size={14} /> {incident.guard_phone}
                </div>
              )}
            </div>
          </Card>

          {/* Manager Sign-Off Section */}
          <Card style={{ padding: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
              <ShieldCheck size={18} color="var(--color-primary)" />
              <h3 style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--color-text)', margin: 0 }}>
                Managerial Sign-Off & Status
              </h3>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontSize: '0.85rem' }}>
              {/* Reviewed step */}
              <div
                style={{
                  padding: '10px 12px',
                  backgroundColor: incident.reviewed_at ? 'var(--color-info-bg)' : 'var(--color-bg-darker)',
                  border: `1px solid ${incident.reviewed_at ? 'rgba(59, 130, 246, 0.4)' : 'var(--color-border)'}`,
                  borderRadius: '6px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontWeight: 600, color: incident.reviewed_at ? 'var(--color-info)' : 'var(--color-text-muted)' }}>
                    Review Step
                  </span>
                  <span
                    style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}
                    title={formatUtcTooltip(incident.reviewed_at)}
                  >
                    {incident.reviewed_at ? formatDateTimeInZone(incident.reviewed_at, extractBranchTimeZone(incident)) : 'Pending'}
                  </span>
                </div>
                {incident.reviewed_by_name && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--color-text)', marginTop: '4px' }}>
                    Reviewed by: <strong>{incident.reviewed_by_name}</strong>
                  </div>
                )}
                {incident.review_notes && (
                  <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', marginTop: '4px', fontStyle: 'italic' }}>
                    "{incident.review_notes}"
                  </div>
                )}
              </div>

              {/* Approved step */}
              <div
                style={{
                  padding: '10px 12px',
                  backgroundColor: incident.approved_at ? 'var(--color-success-bg)' : 'var(--color-bg-darker)',
                  border: `1px solid ${incident.approved_at ? 'rgba(16, 185, 129, 0.4)' : 'var(--color-border)'}`,
                  borderRadius: '6px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontWeight: 600, color: incident.approved_at ? 'var(--color-success)' : 'var(--color-text-muted)' }}>
                    Approval Sign-Off
                  </span>
                  <span
                    style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}
                    title={formatUtcTooltip(incident.approved_at)}
                  >
                    {incident.approved_at ? formatDateTimeInZone(incident.approved_at, extractBranchTimeZone(incident)) : 'Pending'}
                  </span>
                </div>
                {incident.approved_by_name && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--color-text)', marginTop: '4px' }}>
                    Signed off by: <strong>{incident.approved_by_name}</strong>
                  </div>
                )}
                {incident.approval_notes && (
                  <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', marginTop: '4px', fontStyle: 'italic' }}>
                    "{incident.approval_notes}"
                  </div>
                )}
              </div>

              {/* Closed step */}
              {incident.closed_at && (
                <div
                  style={{
                    padding: '10px 12px',
                    backgroundColor: 'rgba(255, 255, 255, 0.05)',
                    border: '1px solid var(--color-border)',
                    borderRadius: '6px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontWeight: 600, color: 'var(--color-text)' }}>Closed & Finalised</span>
                    <span
                      style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}
                      title={formatUtcTooltip(incident.closed_at)}
                    >
                      {formatDateTimeInZone(incident.closed_at, extractBranchTimeZone(incident))}
                    </span>
                  </div>
                  {incident.closed_by_name && (
                    <div style={{ fontSize: '0.8rem', color: 'var(--color-text)', marginTop: '4px' }}>
                      Closed by: <strong>{incident.closed_by_name}</strong>
                    </div>
                  )}
                  {incident.closing_notes && (
                    <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', marginTop: '4px', fontStyle: 'italic' }}>
                      Action Taken: "{incident.closing_notes}"
                    </div>
                  )}
                </div>
              )}
            </div>
          </Card>

          {/* Audit History Timeline */}
          <Card style={{ padding: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
              <HistoryIcon size={18} color="var(--color-primary)" />
              <h3 style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--color-text)', margin: 0 }}>
                Audit Timeline
              </h3>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', position: 'relative' }}>
              {(incident.history || []).length === 0 ? (
                <div style={{ fontSize: '0.82rem', color: 'var(--color-text-muted)' }}>
                  No historical entries recorded.
                </div>
              ) : (
                incident.history?.map((step) => (
                  <div
                    key={step.id}
                    style={{
                      borderLeft: '2px solid var(--color-primary)',
                      paddingLeft: '12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '2px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontWeight: 600, fontSize: '0.82rem', color: 'var(--color-text)' }}>
                        {step.action}
                      </span>
                      <span
                        style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}
                        title={formatUtcTooltip(step.created_at)}
                      >
                        {formatTimeInZone(step.created_at, extractBranchTimeZone(incident))}
                      </span>
                    </div>

                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                      By {step.performer_name || 'System User'} ({step.role}) &bull;{' '}
                      {formatDateInZone(step.created_at, extractBranchTimeZone(incident))}
                    </div>

                    {step.note && (
                      <div style={{ fontSize: '0.78rem', color: 'var(--color-text)', marginTop: '2px' }}>
                        {step.note}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* Status Action Modals */}
      {statusModalAction && (
        <IncidentStatusModal
          isOpen={Boolean(statusModalAction)}
          onClose={() => setStatusModalAction(null)}
          incident={incident}
          targetStatus={statusModalAction}
          onSubmit={async (notes) => {
            if (statusModalAction === 'reviewed') {
              await reviewMutation.mutateAsync(notes);
            } else if (statusModalAction === 'approved') {
              await approveMutation.mutateAsync(notes);
            } else if (statusModalAction === 'closed') {
              await closeMutation.mutateAsync(notes);
            }
          }}
          isSubmitting={
            reviewMutation.isPending || approveMutation.isPending || closeMutation.isPending
          }
        />
      )}
    </div>
  );
};
