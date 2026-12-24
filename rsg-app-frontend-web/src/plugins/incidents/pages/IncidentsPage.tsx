import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, Link } from 'react-router-dom';
import {
  FileText,
  Plus,
  Search,
  Filter,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  Lock,
  Clock,
  MapPin,
  Calendar,
  Layers,
  Settings,
} from 'lucide-react';
import { api } from '../../../api/client';
import { Card } from '../../../components/common/Card';
import { Button } from '../../../components/common/Button';
import { ErrorBanner } from '../../../components/common/ErrorBanner';
import { incidentsApi } from '../api';
import type { Incident, IncidentSeverity, IncidentStatus } from '../types';
import { CreateIncidentModal } from '../components/CreateIncidentModal';
import {
  extractBranchTimeZone,
  formatDateInZone,
  formatTimeInZone,
  formatUtcTooltip,
} from '../../../utils/timezone';

export const IncidentsPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Filters State
  const [search, setSearch] = useState('');
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [selectedSeverity, setSelectedSeverity] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize] = useState(15);

  // Modal State
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  // 1. Fetch Branches for Filter Dropdown
  const { data: branchData } = useQuery({
    queryKey: ['incidentBranches'],
    queryFn: () => api.getBranches({ limit: 100 }),
  });
  const branches = branchData?.items || [];

  // 2. Fetch Categories for Filter Dropdown
  const { data: categories = [] } = useQuery({
    queryKey: ['incidentCategories'],
    queryFn: () => incidentsApi.getCategories(),
  });

  // 3. Fetch Incident Summary Stats
  const { data: stats } = useQuery({
    queryKey: ['incidentStats', selectedBranchId],
    queryFn: () => incidentsApi.getStats(selectedBranchId || undefined),
    refetchInterval: 15000,
  });

  // 4. Fetch Incidents List with Filters
  const {
    data: listData,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: [
      'incidentsList',
      selectedBranchId,
      selectedCategoryId,
      selectedSeverity,
      selectedStatus,
      startDate,
      endDate,
      search,
      page,
      pageSize,
    ],
    queryFn: () =>
      incidentsApi.getIncidents({
        branch_id: selectedBranchId || undefined,
        category_id: selectedCategoryId || undefined,
        severity: selectedSeverity !== 'all' ? selectedSeverity : undefined,
        status: selectedStatus !== 'all' ? selectedStatus : undefined,
        start_date: startDate || undefined,
        end_date: endDate || undefined,
        search: search.trim() || undefined,
        page,
        limit: pageSize,
      }),
  });

  // Create Incident Mutation
  const createMutation = useMutation({
    mutationFn: (formData: FormData) => incidentsApi.createIncident(formData),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['incidentsList'] });
      queryClient.invalidateQueries({ queryKey: ['incidentStats'] });
      setIsCreateModalOpen(false);
    },
  });

  const getStatusBadge = (status: IncidentStatus) => {
    switch (status) {
      case 'draft':
        return (
          <span
            style={{
              padding: '3px 8px',
              borderRadius: '4px',
              fontSize: '0.75rem',
              fontWeight: 600,
              backgroundColor: 'var(--color-surface-hover)',
              color: 'var(--color-text-muted)',
              border: '1px solid var(--color-border)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <Clock size={12} /> Draft
          </span>
        );
      case 'submitted':
        return (
          <span
            style={{
              padding: '3px 8px',
              borderRadius: '4px',
              fontSize: '0.75rem',
              fontWeight: 600,
              backgroundColor: 'var(--color-warning-bg)',
              color: 'var(--color-warning)',
              border: '1px solid rgba(245, 158, 11, 0.4)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <AlertTriangle size={12} /> Submitted
          </span>
        );
      case 'reviewed':
        return (
          <span
            style={{
              padding: '3px 8px',
              borderRadius: '4px',
              fontSize: '0.75rem',
              fontWeight: 600,
              backgroundColor: 'var(--color-info-bg)',
              color: 'var(--color-info)',
              border: '1px solid rgba(59, 130, 246, 0.4)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <CheckCircle2 size={12} /> Reviewed
          </span>
        );
      case 'approved':
        return (
          <span
            style={{
              padding: '3px 8px',
              borderRadius: '4px',
              fontSize: '0.75rem',
              fontWeight: 600,
              backgroundColor: 'var(--color-success-bg)',
              color: 'var(--color-success)',
              border: '1px solid rgba(16, 185, 129, 0.4)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <ShieldCheck size={12} /> Approved
          </span>
        );
      case 'closed':
        return (
          <span
            style={{
              padding: '3px 8px',
              borderRadius: '4px',
              fontSize: '0.75rem',
              fontWeight: 600,
              backgroundColor: 'rgba(255, 255, 255, 0.08)',
              color: 'var(--color-text)',
              border: '1px solid var(--color-border)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <Lock size={12} /> Closed
          </span>
        );
    }
  };

  const getSeverityBadge = (severity: IncidentSeverity) => {
    switch (severity) {
      case 'low':
        return (
          <span
            style={{
              padding: '2px 8px',
              borderRadius: '4px',
              fontSize: '0.75rem',
              fontWeight: 600,
              backgroundColor: 'rgba(16, 185, 129, 0.15)',
              color: '#10b981',
            }}
          >
            Low
          </span>
        );
      case 'medium':
        return (
          <span
            style={{
              padding: '2px 8px',
              borderRadius: '4px',
              fontSize: '0.75rem',
              fontWeight: 600,
              backgroundColor: 'rgba(59, 130, 246, 0.15)',
              color: '#3b82f6',
            }}
          >
            Medium
          </span>
        );
      case 'high':
        return (
          <span
            style={{
              padding: '2px 8px',
              borderRadius: '4px',
              fontSize: '0.75rem',
              fontWeight: 600,
              backgroundColor: 'rgba(245, 158, 11, 0.2)',
              color: '#f59e0b',
            }}
          >
            High
          </span>
        );
      case 'critical':
        return (
          <span
            style={{
              padding: '2px 8px',
              borderRadius: '4px',
              fontSize: '0.75rem',
              fontWeight: 700,
              backgroundColor: 'rgba(235, 5, 5, 0.25)',
              color: '#ff4d4d',
              border: '1px solid rgba(235, 5, 5, 0.5)',
            }}
          >
            CRITICAL
          </span>
        );
    }
  };

  const items = listData?.items || [];
  const pagination = listData?.pagination;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Top Header Bar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div>
          <h1
            style={{
              fontSize: '1.65rem',
              fontWeight: 700,
              color: 'var(--color-text)',
              margin: 0,
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <FileText size={26} color="var(--color-primary)" />
            Incident Reports
          </h1>
          <p style={{ margin: '4px 0 0 0', color: 'var(--color-text-muted)', fontSize: '0.88rem' }}>
            Comprehensive security incident reporting, evidence gallery, review sign-off workflow, and official PDF export.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <Link
            to="/incidents/categories"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              backgroundColor: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: '6px',
              color: 'var(--color-text)',
              fontSize: '0.85rem',
              textDecoration: 'none',
              fontWeight: 500,
            }}
          >
            <Settings size={16} /> Category Settings
          </Link>
          <Button
            variant="primary"
            onClick={() => setIsCreateModalOpen(true)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <Plus size={18} /> New Incident
          </Button>
        </div>
      </div>

      {error && <ErrorBanner message={(error as Error)?.message} />}

      {/* Metrics Summary Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: '12px',
        }}
      >
        <Card style={{ padding: '14px', borderLeft: '4px solid var(--color-primary)' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
            Total Incidents
          </div>
          <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--color-text)', marginTop: '4px' }}>
            {stats?.total ?? 0}
          </div>
        </Card>

        <Card style={{ padding: '14px', borderLeft: '4px solid var(--color-warning)' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
            Submitted (Pending Review)
          </div>
          <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--color-warning)', marginTop: '4px' }}>
            {stats?.submitted ?? 0}
          </div>
        </Card>

        <Card style={{ padding: '14px', borderLeft: '4px solid var(--color-info)' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
            Reviewed
          </div>
          <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--color-info)', marginTop: '4px' }}>
            {stats?.reviewed ?? 0}
          </div>
        </Card>

        <Card style={{ padding: '14px', borderLeft: '4px solid var(--color-success)' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
            Approved (PDF Ready)
          </div>
          <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--color-success)', marginTop: '4px' }}>
            {stats?.approved ?? 0}
          </div>
        </Card>

        <Card style={{ padding: '14px', borderLeft: '4px solid #888888' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
            Closed
          </div>
          <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--color-text-muted)', marginTop: '4px' }}>
            {stats?.closed ?? 0}
          </div>
        </Card>

        <Card style={{ padding: '14px', borderLeft: '4px solid #555555' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
            Drafts
          </div>
          <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--color-text-dim)', marginTop: '4px' }}>
            {stats?.draft ?? 0}
          </div>
        </Card>
      </div>

      {/* Filter and Search Bar */}
      <Card style={{ padding: '16px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Row 1: Search and Quick Actions */}
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: '1 1 280px' }}>
              <Search
                size={16}
                style={{
                  position: 'absolute',
                  left: '12px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--color-text-muted)',
                }}
              />
              <input
                type="text"
                placeholder="Search reference #, title, location, or description..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                style={{
                  width: '100%',
                  padding: '8px 12px 8px 36px',
                  backgroundColor: 'var(--color-input-bg)',
                  border: '1px solid var(--color-border)',
                  borderRadius: '6px',
                  color: 'var(--color-text)',
                  fontSize: '0.88rem',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <Button
              variant="secondary"
              onClick={() => refetch()}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem' }}
            >
              <RefreshCw size={14} className={isFetching ? 'spin' : ''} /> Refresh
            </Button>
          </div>

          {/* Row 2: Filter Dropdowns */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
              gap: '12px',
              paddingTop: '10px',
              borderTop: '1px solid var(--color-border)',
            }}
          >
            {/* Branch Filter */}
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                Branch
              </label>
              <select
                value={selectedBranchId}
                onChange={(e) => {
                  setSelectedBranchId(e.target.value);
                  setPage(1);
                }}
                style={{
                  width: '100%',
                  padding: '7px 10px',
                  backgroundColor: 'var(--color-input-bg)',
                  border: '1px solid var(--color-border)',
                  borderRadius: '6px',
                  color: 'var(--color-text)',
                  fontSize: '0.82rem',
                }}
              >
                <option value="">All Branches</option>
                {branches.map((b: { id: string; name: string }) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Category Filter */}
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                Category
              </label>
              <select
                value={selectedCategoryId}
                onChange={(e) => {
                  setSelectedCategoryId(e.target.value);
                  setPage(1);
                }}
                style={{
                  width: '100%',
                  padding: '7px 10px',
                  backgroundColor: 'var(--color-input-bg)',
                  border: '1px solid var(--color-border)',
                  borderRadius: '6px',
                  color: 'var(--color-text)',
                  fontSize: '0.82rem',
                }}
              >
                <option value="">All Categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Severity Filter */}
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                Severity
              </label>
              <select
                value={selectedSeverity}
                onChange={(e) => {
                  setSelectedSeverity(e.target.value);
                  setPage(1);
                }}
                style={{
                  width: '100%',
                  padding: '7px 10px',
                  backgroundColor: 'var(--color-input-bg)',
                  border: '1px solid var(--color-border)',
                  borderRadius: '6px',
                  color: 'var(--color-text)',
                  fontSize: '0.82rem',
                }}
              >
                <option value="all">All Severities</option>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>

            {/* Status Filter */}
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                Status
              </label>
              <select
                value={selectedStatus}
                onChange={(e) => {
                  setSelectedStatus(e.target.value);
                  setPage(1);
                }}
                style={{
                  width: '100%',
                  padding: '7px 10px',
                  backgroundColor: 'var(--color-input-bg)',
                  border: '1px solid var(--color-border)',
                  borderRadius: '6px',
                  color: 'var(--color-text)',
                  fontSize: '0.82rem',
                }}
              >
                <option value="all">All Statuses</option>
                <option value="submitted">Submitted</option>
                <option value="reviewed">Reviewed</option>
                <option value="approved">Approved</option>
                <option value="closed">Closed</option>
                <option value="draft">Draft</option>
              </select>
            </div>

            {/* Date Filters */}
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                From Date
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setPage(1);
                }}
                style={{
                  width: '100%',
                  padding: '6px 8px',
                  backgroundColor: 'var(--color-input-bg)',
                  border: '1px solid var(--color-border)',
                  borderRadius: '6px',
                  color: 'var(--color-text)',
                  fontSize: '0.82rem',
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                To Date
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setPage(1);
                }}
                style={{
                  width: '100%',
                  padding: '6px 8px',
                  backgroundColor: 'var(--color-input-bg)',
                  border: '1px solid var(--color-border)',
                  borderRadius: '6px',
                  color: 'var(--color-text)',
                  fontSize: '0.82rem',
                }}
              />
            </div>
          </div>
        </div>
      </Card>

      {/* Incidents Table */}
      <Card style={{ overflow: 'hidden', padding: 0 }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead>
              <tr
                style={{
                  backgroundColor: 'var(--color-bg-darker)',
                  borderBottom: '1px solid var(--color-border)',
                }}
              >
                <th style={{ padding: '12px 16px', fontSize: '0.78rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
                  Incident #
                </th>
                <th style={{ padding: '12px 16px', fontSize: '0.78rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
                  Title / Location
                </th>
                <th style={{ padding: '12px 16px', fontSize: '0.78rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
                  Category
                </th>
                <th style={{ padding: '12px 16px', fontSize: '0.78rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
                  Severity
                </th>
                <th style={{ padding: '12px 16px', fontSize: '0.78rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
                  Status
                </th>
                <th style={{ padding: '12px 16px', fontSize: '0.78rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
                  Reported By / Branch
                </th>
                <th style={{ padding: '12px 16px', fontSize: '0.78rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
                  Date & Time (Branch Time)
                </th>
                <th style={{ padding: '12px 16px', fontSize: '0.78rem', color: 'var(--color-text-muted)', textAlign: 'right' }}>
                  Action
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={8} style={{ padding: '36px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                    Loading incident reports...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ padding: '40px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                    No incident reports match your filter criteria.
                  </td>
                </tr>
              ) : (
                items.map((incident) => (
                  <tr
                    key={incident.id}
                    onClick={() => navigate(`/incidents/${incident.id}`)}
                    style={{
                      borderBottom: '1px solid var(--color-border)',
                      cursor: 'pointer',
                      transition: 'background-color 0.15s ease',
                    }}
                    onMouseEnter={(e) => ((e.currentTarget as HTMLElement).style.backgroundColor = 'var(--color-surface-hover)')}
                    onMouseLeave={(e) => ((e.currentTarget as HTMLElement).style.backgroundColor = 'transparent')}
                  >
                    <td style={{ padding: '14px 16px', fontWeight: 600, color: 'var(--color-primary)', fontSize: '0.85rem' }}>
                      {incident.incident_number}
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ fontWeight: 600, color: 'var(--color-text)', fontSize: '0.88rem' }}>
                        {incident.title}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <MapPin size={12} /> {incident.location_name}
                      </div>
                    </td>
                    <td style={{ padding: '14px 16px', fontSize: '0.85rem', color: 'var(--color-text)' }}>
                      {incident.category_name || 'General'}
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      {getSeverityBadge(incident.severity)}
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      {getStatusBadge(incident.status)}
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ fontSize: '0.85rem', color: 'var(--color-text)' }}>
                        {incident.guard_name || 'Security Officer'}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                        {incident.branch_name || 'Branch'}
                      </div>
                    </td>
                    <td
                      style={{ padding: '14px 16px', fontSize: '0.82rem', color: 'var(--color-text-muted)' }}
                      title={formatUtcTooltip(incident.time_of_event)}
                    >
                      <div>{formatDateInZone(incident.time_of_event, extractBranchTimeZone(incident))}</div>
                      <div style={{ fontSize: '0.75rem' }}>
                        {formatTimeInZone(incident.time_of_event, extractBranchTimeZone(incident))}
                      </div>
                    </td>
                    <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                      <Link
                        to={`/incidents/${incident.id}`}
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          fontSize: '0.82rem',
                          color: 'var(--color-primary)',
                          textDecoration: 'none',
                          fontWeight: 600,
                        }}
                      >
                        View &rarr;
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        {pagination && pagination.totalPages > 1 && (
          <div
            style={{
              padding: '12px 16px',
              borderTop: '1px solid var(--color-border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              backgroundColor: 'var(--color-bg-darker)',
              fontSize: '0.85rem',
              color: 'var(--color-text-muted)',
            }}
          >
            <div>
              Showing page {pagination.page} of {pagination.totalPages} ({pagination.totalItems} total incidents)
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <Button
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                style={{ padding: '4px 10px', fontSize: '0.8rem' }}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                style={{ padding: '4px 10px', fontSize: '0.8rem' }}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Create Incident Modal */}
      <CreateIncidentModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        categories={categories}
        branches={branches}
        onSubmit={async (formData) => {
          await createMutation.mutateAsync(formData);
        }}
        isSubmitting={createMutation.isPending}
      />
    </div>
  );
};
