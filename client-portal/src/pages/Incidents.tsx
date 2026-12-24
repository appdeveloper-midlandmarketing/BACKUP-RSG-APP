import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ShieldAlert,
  FileDown,
  Image as ImageIcon,
  Calendar,
  MapPin,
  CheckCircle,
  Filter,
  RefreshCw,
  Search,
  User,
  ExternalLink,
} from 'lucide-react';
import { clientApi } from '../api/client';
import { ClientApprovedIncidentItem, ClientBranchItem, ClientIncidentPhoto } from '../types';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Modal } from '../components/common/Modal';
import { Skeleton } from '../components/common/Skeleton';
import { ErrorBanner } from '../components/common/ErrorBanner';
import { EmptyState } from '../components/common/EmptyState';
import {
  buildBranchTimeZoneMap,
  formatDateTimeInZone,
  formatViewerLocalTooltip,
  resolveRecordTimeZone,
} from '../utils/timezone';

export const Incidents: React.FC = () => {
  const [incidents, setIncidents] = useState<ClientApprovedIncidentItem[]>([]);
  const [branches, setBranches] = useState<ClientBranchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [searchParams] = useSearchParams();
  const [branchFilter, setBranchFilter] = useState<string>(searchParams.get('branch_id') ?? '');
  const [severityFilter, setSeverityFilter] = useState<string>(searchParams.get('severity') ?? '');
  const [startDate, setStartDate] = useState<string>(searchParams.get('start_date') ?? '');
  const [endDate, setEndDate] = useState<string>(searchParams.get('end_date') ?? '');
  const [searchInput, setSearchInput] = useState<string>(searchParams.get('search') ?? '');
  const [debouncedSearch, setDebouncedSearch] = useState<string>(searchParams.get('search') ?? '');

  // Photo viewer modal state
  const [viewingPhotos, setViewingPhotos] = useState<ClientIncidentPhoto[] | null>(null);
  const [activePhotoTitle, setActivePhotoTitle] = useState('');

  useEffect(() => {
    if (
      searchParams.has('branch_id') ||
      searchParams.has('severity') ||
      searchParams.has('start_date') ||
      searchParams.has('end_date') ||
      searchParams.has('search')
    ) {
      setBranchFilter(searchParams.get('branch_id') ?? '');
      setSeverityFilter(searchParams.get('severity') ?? '');
      setStartDate(searchParams.get('start_date') ?? '');
      setEndDate(searchParams.get('end_date') ?? '');
      const s = searchParams.get('search') ?? '';
      setSearchInput(s);
      setDebouncedSearch(s);
    }
  }, [searchParams]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    clientApi
      .getBranches()
      .then((res) => setBranches(res || []))
      .catch(() => {
        // Non-blocking for incidents list
      });
  }, []);

  const loadIncidents = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await clientApi.getIncidents({
          branch_id: branchFilter || undefined,
          severity: severityFilter || undefined,
          start_date: startDate || undefined,
          end_date: endDate || undefined,
          search: debouncedSearch || undefined,
        });
        setIncidents(res || []);
      } catch (err: any) {
        setError(err.message || 'Failed to retrieve security incidents.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [branchFilter, severityFilter, startDate, endDate, debouncedSearch]
  );

  useEffect(() => {
    loadIncidents();
  }, [loadIncidents]);

  const handleDownloadPdf = async (incident: ClientApprovedIncidentItem) => {
    setDownloadingId(incident.id);
    setError(null);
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
      setError(`Could not download PDF report: ${err.message || 'Network error'}`);
    } finally {
      setDownloadingId(null);
    }
  };

  const getSeverityBadge = (severity?: string | null) => {
    const raw = severity || 'medium';
    const s = raw.toLowerCase();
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
        {raw}
      </span>
    );
  };

  const getStatusBadge = (status?: string | null) => {
    if (!status) return null;
    const s = status.toLowerCase();
    let bg = 'var(--color-bg-darker)';
    let color = 'var(--color-text-muted)';

    if (s === 'approved' || s === 'closed') {
      bg = 'var(--color-success-bg)';
      color = 'var(--color-success)';
    } else if (s === 'reviewed') {
      bg = 'var(--color-info-bg)';
      color = 'var(--color-info)';
    } else if (s === 'submitted') {
      bg = 'var(--color-warning-bg)';
      color = 'var(--color-warning)';
    }

    return (
      <span
        style={{
          padding: '0.2rem 0.5rem',
          borderRadius: 'var(--radius-sm)',
          fontSize: '0.75rem',
          fontWeight: 600,
          textTransform: 'capitalize',
          backgroundColor: bg,
          color,
          border: '1px solid var(--color-border)',
        }}
      >
        {status}
      </span>
    );
  };

  const branchTzMap = useMemo(() => buildBranchTimeZoneMap(branches), [branches]);

  const formatBranchTimestamp = (
    val: string | null | undefined,
    inc: ClientApprovedIncidentItem
  ) => {
    if (!val) return '—';
    const incTz = resolveRecordTimeZone(inc, branchTzMap);
    return formatDateTimeInZone(val, incTz, { includeYear: true });
  };

  const normalizePhotoUrl = (url: string) => {
    if (!url) return '';
    if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('/')) return url;
    return `/${url}`;
  };

  const hasFilters = Boolean(branchFilter || severityFilter || startDate || endDate || searchInput);

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '1rem',
          marginBottom: '1.5rem',
        }}
      >
        <div>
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
            Reported and manager-approved incident records, evidence photos, and downloadable PDF documentation.
          </p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => loadIncidents(true)}
          loading={refreshing}
          icon={<RefreshCw size={15} className={refreshing ? 'spin' : ''} />}
        >
          Refresh
        </Button>
      </div>

      {error && <ErrorBanner message={error} type="error" onDismiss={() => setError(null)} />}

      {/* Filter Toolbar */}
      <Card style={{ marginBottom: '1.5rem' }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '0.875rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--color-text-muted)' }}>
            <Filter size={16} />
            <span style={{ fontSize: '0.875rem', fontWeight: 600 }}>Filters:</span>
          </div>

          {/* Search */}
          <div style={{ position: 'relative', minWidth: '200px', flex: '1 1 200px', maxWidth: '280px' }}>
            <Search
              size={15}
              style={{
                position: 'absolute',
                left: '0.65rem',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--color-text-muted)',
                pointerEvents: 'none',
              }}
            />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search title, ref, location..."
              style={{
                width: '100%',
                padding: '0.5rem 0.75rem 0.5rem 2.1rem',
                backgroundColor: 'var(--color-input-bg)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                fontSize: '0.875rem',
                outline: 'none',
              }}
            />
          </div>

          {/* Branch */}
          <div style={{ minWidth: '170px' }}>
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              style={{
                width: '100%',
                padding: '0.5rem 0.75rem',
                backgroundColor: 'var(--color-input-bg)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                fontSize: '0.875rem',
                outline: 'none',
              }}
            >
              <option value="">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          {/* Severity */}
          <div style={{ minWidth: '140px' }}>
            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              style={{
                width: '100%',
                padding: '0.5rem 0.75rem',
                backgroundColor: 'var(--color-input-bg)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                fontSize: '0.875rem',
                outline: 'none',
              }}
            >
              <option value="">All Severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>

          {/* Date from */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>From:</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              style={{
                padding: '0.45rem 0.65rem',
                backgroundColor: 'var(--color-input-bg)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                fontSize: '0.875rem',
                outline: 'none',
              }}
            />
          </div>

          {/* Date to */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>To:</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              style={{
                padding: '0.45rem 0.65rem',
                backgroundColor: 'var(--color-input-bg)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                fontSize: '0.875rem',
                outline: 'none',
              }}
            />
          </div>

          {hasFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setBranchFilter('');
                setSeverityFilter('');
                setStartDate('');
                setEndDate('');
                setSearchInput('');
                setDebouncedSearch('');
              }}
            >
              Reset
            </Button>
          )}
        </div>
      </Card>

      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <Skeleton height="140px" />
          <Skeleton height="140px" />
        </div>
      ) : incidents.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ShieldAlert size={40} />}
            title={hasFilters ? 'No matching incidents found' : 'No security incidents recorded'}
            description={
              hasFilters
                ? 'Try adjusting or clearing your filter criteria to see more incident reports.'
                : 'No submitted or approved incident reports across your sites.'
            }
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
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '0.5rem',
                      marginBottom: '0.375rem',
                    }}
                  >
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
                    {getStatusBadge(inc.status)}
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

              {/* Location, Officer & Time meta */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '1.25rem',
                  fontSize: '0.8125rem',
                  color: 'var(--color-text-muted)',
                  marginBottom: '1rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                  <MapPin size={14} />
                  <span>
                    {inc.branch_name} {inc.location_name ? `• ${inc.location_name}` : ''}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                  <User size={14} />
                  <span>Reported by: {inc.guard_name || 'Security Officer'}</span>
                </div>
                <div
                  style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}
                  title={formatViewerLocalTooltip(inc.time_of_event)}
                >
                  <Calendar size={14} />
                  <span>Event: {formatBranchTimestamp(inc.time_of_event, inc)}</span>
                </div>
                {inc.approved_at && (
                  <div
                    style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', color: 'var(--color-success)' }}
                    title={formatViewerLocalTooltip(inc.approved_at)}
                  >
                    <CheckCircle size={14} />
                    <span>
                      Approved by {inc.approved_by_name || 'Management'} ({formatBranchTimestamp(inc.approved_at, inc)})
                    </span>
                  </div>
                )}
              </div>

              {/* Description, Actions Taken, Witnesses & Approval Notes */}
              <div
                style={{
                  backgroundColor: 'var(--color-bg-darker)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  padding: '0.875rem 1rem',
                  fontSize: '0.875rem',
                  marginBottom: inc.photos && inc.photos.length > 0 ? '1rem' : 0,
                }}
              >
                <div style={{ fontWeight: 600, color: 'var(--color-text)', marginBottom: '0.25rem' }}>
                  Description:
                </div>
                <div style={{ color: 'var(--color-text-muted)', lineHeight: 1.5, marginBottom: '0.75rem' }}>
                  {inc.description || 'No description provided.'}
                </div>

                <div style={{ fontWeight: 600, color: 'var(--color-text)', marginBottom: '0.25rem' }}>
                  Action Taken:
                </div>
                <div
                  style={{
                    color: 'var(--color-text-muted)',
                    lineHeight: 1.5,
                    marginBottom: inc.witnesses || inc.approval_notes ? '0.75rem' : 0,
                  }}
                >
                  {inc.actions_taken || 'Incident managed and addressed by responding personnel.'}
                </div>

                {inc.witnesses && (
                  <>
                    <div style={{ fontWeight: 600, color: 'var(--color-text)', marginBottom: '0.25rem' }}>
                      Witnesses:
                    </div>
                    <div
                      style={{
                        color: 'var(--color-text-muted)',
                        lineHeight: 1.5,
                        marginBottom: inc.approval_notes ? '0.75rem' : 0,
                      }}
                    >
                      {inc.witnesses}
                    </div>
                  </>
                )}

                {inc.approval_notes && (
                  <>
                    <div style={{ fontWeight: 600, color: 'var(--color-success)', marginBottom: '0.25rem' }}>
                      Management Notes:
                    </div>
                    <div style={{ color: 'var(--color-text-muted)', lineHeight: 1.5 }}>
                      {inc.approval_notes}
                    </div>
                  </>
                )}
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
          {viewingPhotos?.map((p) => {
            const url = normalizePhotoUrl(p.file_url);
            return (
              <div
                key={p.id}
                style={{
                  backgroundColor: 'var(--color-bg-darker)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  overflow: 'hidden',
                }}
              >
                <a href={url} target="_blank" rel="noopener noreferrer">
                  <img
                    src={url}
                    alt={p.file_name}
                    style={{
                      width: '100%',
                      height: '180px',
                      objectFit: 'cover',
                      display: 'block',
                    }}
                  />
                </a>
                <div
                  style={{
                    padding: '0.5rem 0.625rem',
                    fontSize: '0.75rem',
                    color: 'var(--color-text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {p.file_name}
                  </span>
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: 'var(--color-text)', display: 'inline-flex', flexShrink: 0 }}
                    title="Open full image"
                  >
                    <ExternalLink size={13} />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </Modal>
    </div>
  );
};
