import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Building2,
  Briefcase,
  UserCheck,
  CreditCard,
  Plus,
  MapPin,
  Globe,
  Mail,
  Phone,
  Archive,
  Edit2,
  User,
  Trash2,
  RotateCcw,
  History,
  Search,
  AlertTriangle,
  KeyRound,
  ShieldCheck,
  MessageSquare,
  Send,
  Check,
  ShieldAlert,
} from 'lucide-react';
import { api, apiFetch } from '../api/client';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { Table } from '../components/common/Table';
import type { Column } from '../components/common/Table';
import { Modal } from '../components/common/Modal';
import { ErrorBanner } from '../components/common/ErrorBanner';
import { PhotoUploadBox } from '../components/common/PhotoUploadBox';
import { LocationPickerMap } from '../components/common/LocationPickerMap';
import { BranchTimezoneField } from '../components/common/BranchTimezoneField';
import {
  extractBranchTimeZone,
  formatZoneDisplay,
  isValidIanaTimeZone,
} from '../utils/timezone';

export const ClientDetails: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [addBranchOpen, setAddBranchOpen] = useState(false);
  const [editClientOpen, setEditClientOpen] = useState(false);
  const [branchError, setBranchError] = useState<string | null>(null);

  // ─── Add Branch Form State ─────────────────────────────────────────────────
  const [branchName, setBranchName] = useState('');
  const [branchAddress, setBranchAddress] = useState('');
  const [branchLat, setBranchLat] = useState('51.5074');
  const [branchLng, setBranchLng] = useState('-0.1278');
  const [branchRadiusM, setBranchRadiusM] = useState('150');
  const [branchTimezone, setBranchTimezone] = useState('Europe/London');
  const [branchTzFromPin, setBranchTzFromPin] = useState(true);
  const [branchTzDetecting, setBranchTzDetecting] = useState(false);
  const [branchTzError, setBranchTzError] = useState<string | null>(null);

  // ─── Branch History & Deletion State ───────────────────────────────────────
  const [branchTab, setBranchTab] = useState<'active' | 'history'>('active');
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [branchToDelete, setBranchToDelete] = useState<any | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [historySearch, setHistorySearch] = useState('');
  const [historyPage, setHistoryPage] = useState(1);
  const [restoreSuccessMsg, setRestoreSuccessMsg] = useState<string | null>(null);

  // ─── Edit Client Form State ────────────────────────────────────────────────
  const [editData, setEditData] = useState<any>({});
  const [editError, setEditError] = useState<string | null>(null);

  // ─── Client Portal State & Mutations ──────────────────────────────────────
  const [portalTab, setPortalTab] = useState<'requests' | 'access_logs'>('requests');
  const [resetPwdModalOpen, setResetPwdModalOpen] = useState(false);
  const [newClientPwd, setNewClientPwd] = useState('');
  const [confirmClientPwd, setConfirmClientPwd] = useState('');
  const [resetPwdError, setResetPwdError] = useState<string | null>(null);
  const [resetPwdSuccess, setResetPwdSuccess] = useState<string | null>(null);
  const [replyInputs, setReplyInputs] = useState<Record<string, string>>({});
  const [replyError, setReplyError] = useState<Record<string, string | null>>({});

  const { data: portalInfo, refetch: refetchPortalInfo } = useQuery({
    queryKey: ['clientPortalInfo', id],
    queryFn: () => apiFetch<any>(`/client/management/${id}/access`),
    enabled: !!id,
  });

  const { data: clientRequests = [], refetch: refetchRequests } = useQuery({
    queryKey: ['clientRequests', id],
    queryFn: () => apiFetch<any[]>(`/client/management/${id}/requests`),
    enabled: !!id,
  });

  const { data: clientAccessLogs = [], refetch: refetchAccessLogs } = useQuery({
    queryKey: ['clientAccessLogs', id],
    queryFn: () => apiFetch<any[]>(`/client/management/${id}/access-logs`),
    enabled: !!id,
  });

  const togglePortalAccessMutation = useMutation({
    mutationFn: (access: boolean) =>
      apiFetch(`/client/management/${id}/access`, {
        method: 'PATCH',
        body: JSON.stringify({ portal_access: access }),
      }),
    onSuccess: () => {
      refetchPortalInfo();
      queryClient.invalidateQueries({ queryKey: ['client', id] });
    },
    onError: (err: any) => alert(err.message || 'Failed to update portal access'),
  });

  const resetPasswordMutation = useMutation({
    mutationFn: (pwd: string) =>
      apiFetch(`/client/management/${id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ new_password: pwd }),
      }),
    onSuccess: (res: any) => {
      setResetPwdSuccess(res?.message || 'Password updated successfully');
      setNewClientPwd('');
      setConfirmClientPwd('');
      setTimeout(() => {
        setResetPwdModalOpen(false);
        setResetPwdSuccess(null);
      }, 1500);
    },
    onError: (err: any) => setResetPwdError(err.message || 'Failed to reset password'),
  });

  const replyRequestMutation = useMutation({
    mutationFn: ({ requestId, reply, markDone }: { requestId: string; reply: string; markDone: boolean }) =>
      apiFetch(`/client/management/requests/${requestId}/reply`, {
        method: 'POST',
        body: JSON.stringify({ reply, mark_done: markDone }),
      }),
    onSuccess: (_data, vars) => {
      refetchRequests();
      refetchPortalInfo();
      setReplyInputs((prev) => ({ ...prev, [vars.requestId]: '' }));
    },
    onError: (err: any, vars) => {
      setReplyError((prev) => ({ ...prev, [vars.requestId]: err.message || 'Failed to submit reply' }));
    },
  });

  // ─── Query Client Details ──────────────────────────────────────────────────
  const { data: client, isLoading, error: queryError } = useQuery({
    queryKey: ['client', id],
    queryFn: () => api.getClient(id!),
    enabled: !!id,
  });

  // ─── Mutations ─────────────────────────────────────────────────────────────
  const addBranchMutation = useMutation({
    mutationFn: (newBranch: any) => api.createBranch(newBranch),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['client', id] });
      queryClient.invalidateQueries({ queryKey: ['branches'] });
      setAddBranchOpen(false);
      setBranchName('');
      setBranchAddress('');
      setBranchError(null);
    },
    onError: (err: any) => setBranchError(err.message || 'Failed to create branch'),
  });

  const updateClientMutation = useMutation({
    mutationFn: (updated: any) => api.updateClient(id!, updated),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['client', id] });
      queryClient.invalidateQueries({ queryKey: ['clients'] });
      setEditClientOpen(false);
    },
    onError: (err: any) => setEditError(err.message || 'Failed to update client'),
  });

  const archiveClientMutation = useMutation({
    mutationFn: () => api.archiveClient(id!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['client', id] });
      queryClient.invalidateQueries({ queryKey: ['clients'] });
    },
  });

  // ─── Query Branch History for this Client ──────────────────────────────────
  const { data: historyData, isLoading: isHistoryLoading } = useQuery({
    queryKey: ['branchHistory', id, historyPage, historySearch],
    queryFn: () =>
      api.getBranchHistory({
        client_id: id,
        page: historyPage,
        limit: 10,
        search: historySearch.trim() || undefined,
      }),
    enabled: !!id,
  });

  const branchHistory = historyData?.items ?? [];
  const historyTotal = historyData?.pagination?.total ?? 0;

  // ─── Delete & Restore Mutations ────────────────────────────────────────────
  const deleteBranchMutation = useMutation({
    mutationFn: ({ branchId, reason }: { branchId: string; reason?: string }) =>
      api.deleteBranch(branchId, { reason }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['client', id] });
      queryClient.invalidateQueries({ queryKey: ['branchHistory', id] });
      queryClient.invalidateQueries({ queryKey: ['branches'] });
      setDeleteModalOpen(false);
      setBranchToDelete(null);
      setDeleteReason('');
      setDeleteError(null);
    },
    onError: (err: any) => setDeleteError(err.message || 'Failed to delete branch'),
  });

  const restoreBranchMutation = useMutation({
    mutationFn: (branchId: string) => api.restoreBranch(branchId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['client', id] });
      queryClient.invalidateQueries({ queryKey: ['branchHistory', id] });
      queryClient.invalidateQueries({ queryKey: ['branches'] });
      setRestoreSuccessMsg('Branch restored successfully and moved back to Active Branches!');
      setTimeout(() => setRestoreSuccessMsg(null), 4000);
    },
    onError: (err: any) => alert(err.message || 'Failed to restore branch'),
  });

  const detectClientBranchTz = async (newLat: number, newLng: number) => {
    setBranchTzDetecting(true);
    setBranchTzError(null);
    try {
      const res = await api.detectBranchTimezone(newLat, newLng);
      setBranchTimezone(res.timeZone);
      setBranchTzFromPin(true);
    } catch (err: any) {
      setBranchTzError(err?.message || 'Could not detect time zone from this pin. Choose one manually.');
    } finally {
      setBranchTzDetecting(false);
    }
  };

  const handleAddBranchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchName.trim()) return;
    if (!isValidIanaTimeZone(branchTimezone)) {
      setBranchError('A branch cannot be saved without a time zone.');
      return;
    }
    setBranchError(null);

    addBranchMutation.mutate({
      client_id: id,
      name: branchName.trim(),
      address: branchAddress.trim(),
      lat: Number(branchLat),
      lng: Number(branchLng),
      radius_m: Number(branchRadiusM),
      timeZone: branchTimezone,
      is_active: true,
    });
  };

  const openEditModal = () => {
    if (!client) return;
    setEditData({
      name: client.name || '',
      code: client.code || '',
      industry: client.industry || '',
      website: client.website || '',
      contact_photo: client.contact_photo || '',
      contact_name: client.contact_name || '',
      contact_email: client.contact_email || '',
      contact_phone: client.contact_phone || '',
      status: client.status || 'active',
      billing_address: client.billing_address || '',
      billing_city: client.billing_city || '',
      billing_state: client.billing_state || '',
      billing_country: client.billing_country || '',
      billing_zip: client.billing_zip || '',
      billing_phone: client.billing_phone || '',
      billing_email: client.billing_email || '',
    });
    setEditError(null);
    setEditClientOpen(true);
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setEditError(null);
    updateClientMutation.mutate(editData);
  };

  // ─── Branches Table Columns ────────────────────────────────────────────────
  const branchColumns: Column<any>[] = [
    {
      key: 'name',
      header: 'Branch Name',
      render: (row) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div
            style={{
              width: '32px',
              height: '32px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-bg-darker)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--color-primary)',
            }}
          >
            <Building2 size={16} />
          </div>
          <div>
            <div style={{ fontWeight: 600, color: 'var(--color-text)' }}>{row.name}</div>
            <div style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>ID: {row.id}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'address',
      header: 'Physical Address',
      render: (row) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <MapPin size={14} style={{ color: 'var(--color-text-dim)', flexShrink: 0 }} />
          <span style={{ fontSize: '13px' }}>{row.address || '—'}</span>
        </div>
      ),
    },
    {
      key: 'coordinates',
      header: 'Coordinates & Geofence',
      render: (row) => (
        <div>
          <span style={{ fontFamily: 'monospace', fontSize: '12px', color: 'var(--color-text-muted)' }}>
            {Number(row.lat).toFixed(4)}, {Number(row.lng).toFixed(4)}
          </span>
          <div style={{ fontSize: '11px', color: 'var(--color-primary)' }}>
            Radius: {row.radius_m}m
          </div>
          <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', marginTop: '2px' }}>
            {formatZoneDisplay(extractBranchTimeZone(row))}
          </div>
        </div>
      ),
    },
    {
      key: 'is_active',
      header: 'Status',
      render: (row) => (
        <span className={`badge ${row.is_active ? 'badge-success' : 'badge-danger'}`}>
          {row.is_active ? 'Operational' : 'Disabled'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setBranchToDelete(row);
              setDeleteReason('');
              setDeleteError(null);
              setDeleteModalOpen(true);
            }}
            style={{
              color: 'var(--color-danger)',
              borderColor: 'rgba(239, 68, 68, 0.25)',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 10px',
            }}
            title="Delete this branch and move to Branch History"
          >
            <Trash2 size={13} />
            <span>Delete</span>
          </Button>
        </div>
      ),
    },
  ];

  // ─── Branch History Table Columns ──────────────────────────────────────────
  const historyColumns: Column<any>[] = [
    {
      key: 'name',
      header: 'Branch Name',
      render: (row) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div
            style={{
              width: '32px',
              height: '32px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'rgba(239, 68, 68, 0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--color-danger)',
            }}
          >
            <Building2 size={16} />
          </div>
          <div>
            <div style={{ fontWeight: 600, color: 'var(--color-text)' }}>{row.name}</div>
            <div style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>ID: {row.id}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'address',
      header: 'Physical Address',
      render: (row) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <MapPin size={14} style={{ color: 'var(--color-text-dim)', flexShrink: 0 }} />
          <span style={{ fontSize: '13px' }}>{row.address || '—'}</span>
        </div>
      ),
    },
    {
      key: 'coordinates',
      header: 'Coordinates & Geofence',
      render: (row) => (
        <div>
          <span style={{ fontFamily: 'monospace', fontSize: '12px', color: 'var(--color-text-muted)' }}>
            {Number(row.lat).toFixed(4)}, {Number(row.lng).toFixed(4)}
          </span>
          <div style={{ fontSize: '11px', color: 'var(--color-text-dim)' }}>
            Radius: {row.radius_m}m
          </div>
        </div>
      ),
    },
    {
      key: 'deleted_info',
      header: 'Deleted By & Date',
      render: (row) => (
        <div>
          <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text)' }}>
            {row.deleted_by_name}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--color-text-dim)' }}>
            {row.deleted_at ? new Date(row.deleted_at).toLocaleString() : '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'delete_reason',
      header: 'Reason for Deletion',
      render: (row) => (
        <span
          style={{
            fontSize: '12px',
            color: row.delete_reason ? 'var(--color-text-muted)' : 'var(--color-text-dim)',
            fontStyle: row.delete_reason ? 'normal' : 'italic',
          }}
        >
          {row.delete_reason || 'No reason provided'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      render: (row) => (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => restoreBranchMutation.mutate(row.id)}
          disabled={restoreBranchMutation.isPending}
          isLoading={restoreBranchMutation.isPending && (restoreBranchMutation.variables as any) === row.id}
          style={{
            color: 'var(--color-success, #22c55e)',
            borderColor: 'rgba(34, 197, 94, 0.3)',
            display: 'flex',
            alignItems: 'center',
            gap: '5px',
            padding: '4px 10px',
          }}
          title="Restore this branch back to Active Branches"
        >
          <RotateCcw size={13} />
          <span>Restore</span>
        </Button>
      ),
    },
  ];

  if (isLoading) {
    return (
      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          minHeight: '300px',
          color: 'var(--color-text-muted)',
        }}
      >
        <div
          style={{
            width: '36px',
            height: '36px',
            border: '3px solid var(--color-border)',
            borderTopColor: 'var(--color-primary)',
            borderRadius: '50%',
            animation: 'spin 0.8s linear infinite',
          }}
        />
      </div>
    );
  }

  if (!client) {
    return (
      <div style={{ padding: '24px' }}>
        <Button variant="secondary" leftIcon={<ArrowLeft size={16} />} onClick={() => navigate('/clients')}>
          Back to Clients
        </Button>
        <Card style={{ padding: '32px', textAlign: 'center', marginTop: '16px' }}>
          <h3>Client not found</h3>
          <p style={{ color: 'var(--color-text-muted)' }}>The requested client account does not exist.</p>
        </Card>
      </div>
    );
  }

  const branches = client.branches || [];
  const initials = client.name
    ? client.name
        .split(' ')
        .map((w: string) => w[0])
        .filter(Boolean)
        .slice(0, 2)
        .join('')
        .toUpperCase()
    : 'CL';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <ErrorBanner message={queryError ? (queryError as any).message : null} />

      {/* Top Navigation & Actions */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<ArrowLeft size={16} />}
          onClick={() => navigate('/clients')}
          style={{ color: 'var(--color-text-muted)' }}
        >
          Back to Clients
        </Button>

        <div style={{ display: 'flex', gap: '8px' }}>
          <Button variant="secondary" size="sm" leftIcon={<Edit2 size={14} />} onClick={openEditModal}>
            Edit Client
          </Button>
          {client.status !== 'archived' && (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Archive size={14} />}
              style={{ color: 'var(--color-text-dim)', borderColor: 'var(--color-border)' }}
              onClick={() => {
                if (window.confirm(`Are you sure you want to archive client ${client.name}?`)) {
                  archiveClientMutation.mutate();
                }
              }}
              isLoading={archiveClientMutation.isPending}
            >
              Archive Client
            </Button>
          )}
        </div>
      </div>

      {/* Client Profile Header Card */}
      <Card style={{ padding: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px' }}>
          <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
            {/* Round Profile Picture / Default Avatar */}
            {client.contact_photo ? (
              <img
                src={client.contact_photo}
                alt={client.name}
                style={{
                  width: '68px',
                  height: '68px',
                  borderRadius: '50%',
                  objectFit: 'cover',
                  border: '2px solid var(--color-primary)',
                  boxShadow: 'var(--shadow-sm)',
                }}
                onError={(e) => {
                  (e.target as HTMLElement).style.display = 'none';
                  const fallback = (e.target as HTMLElement).nextElementSibling as HTMLElement;
                  if (fallback) fallback.style.display = 'flex';
                }}
              />
            ) : null}

            <div
              style={{
                width: '68px',
                height: '68px',
                borderRadius: '50%',
                backgroundColor: 'var(--color-bg-darker)',
                border: '2px solid var(--color-border)',
                color: 'var(--color-primary)',
                display: client.contact_photo ? 'none' : 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: '22px',
              }}
            >
              {initials}
            </div>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <h1 style={{ fontSize: '24px', fontWeight: 800, margin: 0 }}>{client.name}</h1>
                <span
                  style={{
                    fontFamily: 'monospace',
                    fontSize: '13px',
                    padding: '3px 8px',
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: 'var(--color-bg-darker)',
                    color: 'var(--color-text-muted)',
                  }}
                >
                  {client.code}
                </span>
                <span
                  className={`badge ${
                    client.status === 'active'
                      ? 'badge-success'
                      : client.status === 'archived'
                      ? 'badge-danger'
                      : 'badge-warning'
                  }`}
                >
                  {client.status.toUpperCase()}
                </span>
              </div>

              <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', marginTop: '8px', fontSize: '13px', color: 'var(--color-text-muted)' }}>
                <span>Industry: <strong style={{ color: 'var(--color-text)' }}>{client.industry}</strong></span>
                {client.client_since && (
                  <span>Client Since: <strong style={{ color: 'var(--color-text)' }}>{client.client_since}</strong></span>
                )}
                {client.website && (
                  <a
                    href={client.website}
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: 'var(--color-primary)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                  >
                    <Globe size={13} /> {client.website}
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Information Cards (2 Columns: Contact Person & Billing Details) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '20px' }}>
        {/* Contact Person Details */}
        <Card title={<span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><UserCheck size={18} style={{ color: 'var(--color-primary)' }} /> Designated Contact Person</span>}>
          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--color-border)', paddingBottom: '8px' }}>
              <span style={{ color: 'var(--color-text-muted)' }}>Full Name:</span>
              <strong>{client.contact_name}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--color-border)', paddingBottom: '8px' }}>
              <span style={{ color: 'var(--color-text-muted)' }}>Contact Email:</span>
              <a href={`mailto:${client.contact_email}`} style={{ color: 'var(--color-text)' }}>{client.contact_email}</a>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--color-border)', paddingBottom: '8px' }}>
              <span style={{ color: 'var(--color-text-muted)' }}>Contact Phone:</span>
              <span>{client.contact_phone}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--color-text-muted)' }}>Portal Status:</span>
              <span className={`badge ${client.status === 'active' ? 'badge-success' : 'badge-danger'}`}>
                {client.status}
              </span>
            </div>
          </div>
        </Card>

        {/* Billing Information */}
        <Card title={<span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><CreditCard size={18} style={{ color: 'var(--color-primary)' }} /> Billing & Invoicing</span>}>
          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--color-border)', paddingBottom: '8px' }}>
              <span style={{ color: 'var(--color-text-muted)' }}>Billing Address:</span>
              <span style={{ textAlign: 'right' }}>{client.billing_address}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--color-border)', paddingBottom: '8px' }}>
              <span style={{ color: 'var(--color-text-muted)' }}>City, County, Postcode:</span>
              <span>{client.billing_city}, {client.billing_state} {client.billing_zip}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--color-border)', paddingBottom: '8px' }}>
              <span style={{ color: 'var(--color-text-muted)' }}>Country:</span>
              <span>{client.billing_country}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--color-text-muted)' }}>Invoicing Contacts:</span>
              <span>{client.billing_email} | {client.billing_phone}</span>
            </div>
          </div>
        </Card>
      </div>

      {/* ─── Client Portal Access Section ────────────────────────────────────── */}
      <Card
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ShieldCheck size={18} style={{ color: 'var(--color-primary)' }} />
            <span style={{ fontWeight: 600 }}>Client Portal Access</span>
            <span
              className={`badge ${
                portalInfo?.portal_access ?? true ? 'badge-success' : 'badge-danger'
              }`}
              style={{ marginLeft: '6px', fontSize: '11px' }}
            >
              {portalInfo?.portal_access ?? true ? 'Portal Enabled' : 'Portal Disabled'}
            </span>
          </div>
        }
        action={
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<KeyRound size={14} />}
              onClick={() => {
                setNewClientPwd('');
                setConfirmClientPwd('');
                setResetPwdError(null);
                setResetPwdSuccess(null);
                setResetPwdModalOpen(true);
              }}
            >
              Reset Client Password
            </Button>

            <Button
              variant={portalInfo?.portal_access ?? true ? 'outline' : 'primary'}
              size="sm"
              isLoading={togglePortalAccessMutation.isPending}
              onClick={() => {
                const currentStatus = portalInfo?.portal_access ?? true;
                const msg = currentStatus
                  ? 'Disable portal access for this client? They will no longer be able to sign in.'
                  : 'Are you sure you want to enable portal access for this client?';
                if (window.confirm(msg)) {
                  togglePortalAccessMutation.mutate(!currentStatus);
                }
              }}
              style={
                portalInfo?.portal_access ?? true
                  ? { color: 'var(--color-danger)', borderColor: 'rgba(239, 68, 68, 0.3)' }
                  : undefined
              }
            >
              {portalInfo?.portal_access ?? true ? 'Turn Portal Access OFF' : 'Turn Portal Access ON'}
            </Button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Quick Metrics Bar */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '12px',
              backgroundColor: 'var(--color-bg-darker)',
              padding: '14px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
            }}
          >
            <div>
              <div style={{ fontSize: '11px', color: 'var(--color-text-dim)', textTransform: 'uppercase' }}>
                Contact Person Login
              </div>
              <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text)', marginTop: '2px' }}>
                {client.contact_email}
              </div>
            </div>

            <div>
              <div style={{ fontSize: '11px', color: 'var(--color-text-dim)', textTransform: 'uppercase' }}>
                Last Client Login
              </div>
              <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text)', marginTop: '2px' }}>
                {portalInfo?.last_login ? new Date(portalInfo.last_login).toLocaleString() : 'No logins recorded yet'}
              </div>
            </div>

            <div>
              <div style={{ fontSize: '11px', color: 'var(--color-text-dim)', textTransform: 'uppercase' }}>
                Client Inquiries / Requests
              </div>
              <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-primary)', marginTop: '2px' }}>
                {clientRequests.length} total ({clientRequests.filter((r: any) => r.status === 'open').length} open)
              </div>
            </div>

            <div>
              <div style={{ fontSize: '11px', color: 'var(--color-text-dim)', textTransform: 'uppercase' }}>
                Access & Report Logs
              </div>
              <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text)', marginTop: '2px' }}>
                {clientAccessLogs.length} events logged
              </div>
            </div>
          </div>

          {/* Sub Navigation Tabs */}
          <div
            style={{
              display: 'flex',
              gap: '8px',
              borderBottom: '1px solid var(--color-border)',
              paddingBottom: '8px',
            }}
          >
            <button
              type="button"
              onClick={() => setPortalTab('requests')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 14px',
                borderRadius: 'var(--radius-md)',
                border: 'none',
                cursor: 'pointer',
                fontSize: '13px',
                fontWeight: 600,
                backgroundColor: portalTab === 'requests' ? 'var(--color-surface)' : 'transparent',
                color: portalTab === 'requests' ? 'var(--color-primary)' : 'var(--color-text-muted)',
              }}
            >
              <MessageSquare size={14} />
              <span>Client Requests</span>
              <span
                style={{
                  backgroundColor: 'var(--color-primary)',
                  color: 'var(--color-text-on-primary)',
                  borderRadius: '10px',
                  padding: '1px 6px',
                  fontSize: '11px',
                }}
              >
                {clientRequests.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setPortalTab('access_logs')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 14px',
                borderRadius: 'var(--radius-md)',
                border: 'none',
                cursor: 'pointer',
                fontSize: '13px',
                fontWeight: 600,
                backgroundColor: portalTab === 'access_logs' ? 'var(--color-surface)' : 'transparent',
                color: portalTab === 'access_logs' ? 'var(--color-primary)' : 'var(--color-text-muted)',
              }}
            >
              <History size={14} />
              <span>Portal Access Log</span>
              <span
                style={{
                  backgroundColor: 'var(--color-border)',
                  color: 'var(--color-text)',
                  borderRadius: '10px',
                  padding: '1px 6px',
                  fontSize: '11px',
                }}
              >
                {clientAccessLogs.length}
              </span>
            </button>
          </div>

          {/* SubTab Content: Requests */}
          {portalTab === 'requests' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {clientRequests.length === 0 ? (
                <div style={{ padding: '24px', textAlign: 'center', color: 'var(--color-text-muted)', fontSize: '13px' }}>
                  No requests or comments submitted by this client yet.
                </div>
              ) : (
                clientRequests.map((req: any) => (
                  <div
                    key={req.id}
                    style={{
                      border: '1px solid var(--color-border)',
                      borderRadius: 'var(--radius-md)',
                      padding: '14px 16px',
                      backgroundColor: 'var(--color-surface)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span
                          className={`badge ${
                            req.status === 'done'
                              ? 'badge-success'
                              : req.status === 'in_progress'
                              ? 'badge-primary'
                              : 'badge-warning'
                          }`}
                        >
                          {req.status === 'done' ? 'DONE' : req.status === 'in_progress' ? 'IN PROGRESS' : 'OPEN'}
                        </span>
                        <span
                          style={{
                            fontSize: '11px',
                            padding: '2px 6px',
                            borderRadius: '4px',
                            backgroundColor: req.type === 'action_request' ? 'rgba(235, 5, 5, 0.15)' : 'rgba(59, 130, 246, 0.15)',
                            color: req.type === 'action_request' ? 'var(--color-primary)' : '#60a5fa',
                            fontWeight: 600,
                          }}
                        >
                          {req.type === 'action_request' ? 'Action Request' : 'Comment / Feedback'}
                        </span>
                        <strong style={{ fontSize: '14px', color: 'var(--color-text)' }}>{req.title}</strong>
                      </div>
                      <span style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
                        {new Date(req.created_at).toLocaleString()}
                      </span>
                    </div>

                    {(req.branch_name || req.incident_number) && (
                      <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', display: 'flex', gap: '12px' }}>
                        {req.branch_name && <span>Branch: <strong style={{ color: 'var(--color-text)' }}>{req.branch_name}</strong></span>}
                        {req.incident_number && <span>Incident Ref: <strong style={{ color: 'var(--color-text)' }}>{req.incident_number}</strong></span>}
                      </div>
                    )}

                    <div style={{ fontSize: '13px', color: 'var(--color-text)', lineHeight: 1.5, padding: '8px 12px', backgroundColor: 'var(--color-bg-darker)', borderRadius: 'var(--radius-sm)' }}>
                      {req.message}
                    </div>

                    {req.reply && (
                      <div
                        style={{
                          backgroundColor: 'rgba(34, 197, 94, 0.08)',
                          borderLeft: '3px solid var(--color-success, #22c55e)',
                          padding: '10px 14px',
                          borderRadius: 'var(--radius-sm)',
                          fontSize: '13px',
                        }}
                      >
                        <div style={{ fontSize: '11px', color: 'var(--color-success, #22c55e)', fontWeight: 600, marginBottom: '4px' }}>
                          Manager Response {req.replied_by_name ? `by ${req.replied_by_name}` : ''} {req.replied_at ? `on ${new Date(req.replied_at).toLocaleString()}` : ''}:
                        </div>
                        <div style={{ color: 'var(--color-text)' }}>{req.reply}</div>
                      </div>
                    )}

                    {/* Manager Reply Box */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '6px' }}>
                      <textarea
                        rows={2}
                        placeholder={req.reply ? 'Send an updated reply to the client...' : 'Type response to client...'}
                        value={replyInputs[req.id] || ''}
                        onChange={(e) => setReplyInputs({ ...replyInputs, [req.id]: e.target.value })}
                        style={{
                          width: '100%',
                          backgroundColor: 'var(--color-bg-darker)',
                          color: 'var(--color-text)',
                          border: '1px solid var(--color-border)',
                          borderRadius: 'var(--radius-md)',
                          padding: '8px 12px',
                          fontSize: '13px',
                          fontFamily: 'inherit',
                          resize: 'vertical',
                          outline: 'none',
                        }}
                      />
                      {replyError[req.id] && (
                        <span style={{ fontSize: '12px', color: 'var(--color-danger)' }}>
                          {replyError[req.id]}
                        </span>
                      )}
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={!replyInputs[req.id]?.trim() || replyRequestMutation.isPending}
                          onClick={() =>
                            replyRequestMutation.mutate({
                              requestId: req.id,
                              reply: replyInputs[req.id].trim(),
                              markDone: false,
                            })
                          }
                        >
                          Send Reply
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          leftIcon={<Check size={14} />}
                          disabled={!replyInputs[req.id]?.trim() || replyRequestMutation.isPending}
                          onClick={() =>
                            replyRequestMutation.mutate({
                              requestId: req.id,
                              reply: replyInputs[req.id].trim(),
                              markDone: true,
                            })
                          }
                        >
                          Reply & Mark Done
                        </Button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* SubTab Content: Access Logs */}
          {portalTab === 'access_logs' && (
            <div>
              {clientAccessLogs.length === 0 ? (
                <div style={{ padding: '24px', textAlign: 'center', color: 'var(--color-text-muted)', fontSize: '13px' }}>
                  No access events or downloads recorded yet.
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid var(--color-border)', textAlign: 'left', color: 'var(--color-text-muted)' }}>
                        <th style={{ padding: '8px 10px' }}>Timestamp (UTC)</th>
                        <th style={{ padding: '8px 10px' }}>Action</th>
                        <th style={{ padding: '8px 10px' }}>IP Address</th>
                        <th style={{ padding: '8px 10px' }}>Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {clientAccessLogs.map((log: any) => (
                        <tr key={log.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                          <td style={{ padding: '8px 10px', color: 'var(--color-text-muted)' }}>
                            {new Date(log.created_at).toLocaleString()}
                          </td>
                          <td style={{ padding: '8px 10px' }}>
                            <span
                              className={`badge ${
                                log.action === 'LOGIN'
                                  ? 'badge-success'
                                  : log.action.includes('PDF')
                                  ? 'badge-primary'
                                  : 'badge-secondary'
                              }`}
                            >
                              {log.action}
                            </span>
                          </td>
                          <td style={{ padding: '8px 10px', fontFamily: 'monospace', fontSize: '12px' }}>
                            {log.ip_address || '—'}
                          </td>
                          <td style={{ padding: '8px 10px', color: 'var(--color-text-dim)', fontSize: '12px' }}>
                            {log.details ? JSON.stringify(log.details) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </Card>

      {/* Branches & Branch History Section */}
      <Card
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Building2 size={18} style={{ color: 'var(--color-primary)' }} />
              <span style={{ fontWeight: 600 }}>Branches</span>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                backgroundColor: 'var(--color-bg-darker)',
                padding: '3px',
                borderRadius: 'var(--radius-md)',
                gap: '4px',
              }}
            >
              <button
                type="button"
                onClick={() => setBranchTab('active')}
                style={{
                  padding: '5px 12px',
                  borderRadius: 'calc(var(--radius-md) - 2px)',
                  border: 'none',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  backgroundColor: branchTab === 'active' ? 'var(--color-surface)' : 'transparent',
                  color: branchTab === 'active' ? 'var(--color-text)' : 'var(--color-text-muted)',
                  boxShadow: branchTab === 'active' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                  transition: 'all 0.15s ease',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span>Active Branches</span>
                <span
                  style={{
                    backgroundColor: branchTab === 'active' ? 'var(--color-primary)' : 'var(--color-border)',
                    color: 'var(--color-text-on-primary)',
                    borderRadius: '10px',
                    padding: '1px 7px',
                    fontSize: '11px',
                  }}
                >
                  {branches.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setBranchTab('history')}
                style={{
                  padding: '5px 12px',
                  borderRadius: 'calc(var(--radius-md) - 2px)',
                  border: 'none',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  backgroundColor: branchTab === 'history' ? 'var(--color-surface)' : 'transparent',
                  color: branchTab === 'history' ? 'var(--color-text)' : 'var(--color-text-muted)',
                  boxShadow: branchTab === 'history' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                  transition: 'all 0.15s ease',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <History size={13} />
                <span>Branch History</span>
                <span
                  style={{
                    backgroundColor: branchTab === 'history' ? 'var(--color-danger)' : 'var(--color-border)',
                    color: 'var(--color-text-on-primary)',
                    borderRadius: '10px',
                    padding: '1px 7px',
                    fontSize: '11px',
                  }}
                >
                  {historyTotal}
                </span>
              </button>
            </div>
          </div>
        }
        action={
          branchTab === 'active' ? (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus size={15} />}
              onClick={() => {
                setBranchName('');
                setBranchAddress('');
                setBranchError(null);
                setAddBranchOpen(true);
              }}
            >
              Add Branch
            </Button>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={{ position: 'relative', width: '220px' }}>
                <Search
                  size={14}
                  style={{
                    position: 'absolute',
                    left: '10px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--color-text-muted)',
                  }}
                />
                <input
                  type="text"
                  placeholder="Search history..."
                  value={historySearch}
                  onChange={(e) => {
                    setHistorySearch(e.target.value);
                    setHistoryPage(1);
                  }}
                  style={{
                    width: '100%',
                    backgroundColor: 'var(--color-surface)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-md)',
                    padding: '6px 10px 6px 30px',
                    fontSize: '13px',
                    outline: 'none',
                  }}
                />
              </div>
            </div>
          )
        }
      >
        {restoreSuccessMsg && (
          <div
            style={{
              padding: '10px 14px',
              marginBottom: '14px',
              backgroundColor: 'rgba(34, 197, 94, 0.1)',
              border: '1px solid rgba(34, 197, 94, 0.25)',
              borderRadius: 'var(--radius-md)',
              color: 'var(--color-success, #22c55e)',
              fontSize: '13px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <RotateCcw size={14} />
            <span>{restoreSuccessMsg}</span>
          </div>
        )}

        {branchTab === 'active' ? (
          <Table
            columns={branchColumns}
            data={branches}
            keyExtractor={(item) => item.id}
            emptyMessage="No branches are currently assigned to this client. Click '+ Add Branch' to create one."
          />
        ) : (
          <div>
            <Table
              columns={historyColumns}
              data={branchHistory}
              keyExtractor={(item) => item.id}
              emptyMessage={
                isHistoryLoading
                  ? 'Loading branch history...'
                  : historySearch
                  ? `No deleted branches found matching "${historySearch}".`
                  : 'No deleted branches in history for this client.'
              }
            />

            {historyTotal > 10 && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginTop: '16px',
                  paddingTop: '12px',
                  borderTop: '1px solid var(--color-border)',
                  fontSize: '13px',
                  color: 'var(--color-text-muted)',
                }}
              >
                <span>
                  Showing {branchHistory.length} of {historyTotal} deleted branches
                </span>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={historyPage <= 1}
                    onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={historyPage * 10 >= historyTotal}
                    onClick={() => setHistoryPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* ─── Add Branch Modal ─────────────────────────────────────────────── */}
      <Modal
        isOpen={addBranchOpen}
        onClose={() => setAddBranchOpen(false)}
        title={`Add Branch for ${client.name}`}
        maxWidth="600px"
      >
        <form onSubmit={handleAddBranchSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {branchError && (
            <div
              style={{
                padding: '10px',
                backgroundColor: 'var(--color-danger-bg)',
                color: 'var(--color-danger)',
                borderRadius: 'var(--radius-md)',
                fontSize: '13px',
              }}
            >
              {branchError}
            </div>
          )}

          <div
            style={{
              padding: '10px 14px',
              backgroundColor: 'var(--color-bg-darker)',
              borderRadius: 'var(--radius-md)',
              fontSize: '13px',
              color: 'var(--color-text-muted)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <Briefcase size={15} style={{ color: 'var(--color-primary)' }} />
            <span>Client: <strong>{client.name}</strong> ({client.code})</span>
          </div>

          <Input
            label="Branch Name *"
            placeholder="e.g. Canary Wharf Tower Hub"
            value={branchName}
            onChange={(e) => setBranchName(e.target.value)}
            required
          />

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-muted)' }}>
              Physical Address *
            </label>
            <textarea
              placeholder="e.g. 1 Canada Square, Canary Wharf, London (supports detailed addresses up to 1000 characters)"
              value={branchAddress}
              onChange={(e) => setBranchAddress(e.target.value)}
              maxLength={1000}
              rows={3}
              style={{
                backgroundColor: 'var(--color-surface)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                padding: '9px 12px',
                fontSize: '14px',
                outline: 'none',
                resize: 'vertical',
                fontFamily: 'inherit',
                lineHeight: 1.5,
              }}
              required
            />
            <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', textAlign: 'right' }}>
              {branchAddress.length}/1000 characters
            </div>
          </div>

          {/* Pin Location on Map */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-muted)' }}>
              Pin Location on Map
              <span style={{ fontSize: '11px', fontWeight: 400, marginLeft: '6px', color: 'var(--color-text-dim)' }}>
                (click map or drag pin to position)
              </span>
            </label>
            <LocationPickerMap
              lat={branchLat !== '' ? Number(branchLat) : 51.5074}
              lng={branchLng !== '' ? Number(branchLng) : -0.1278}
              radiusM={Number(branchRadiusM) || 150}
              onPositionChange={(newLat, newLng) => {
                setBranchLat(newLat.toFixed(6));
                setBranchLng(newLng.toFixed(6));
                void detectClientBranchTz(newLat, newLng);
              }}
              height="240px"
            />
            <div style={{ marginTop: '6px' }}>
              <BranchTimezoneField
                timeZone={branchTimezone}
                detectedFromPin={branchTzFromPin}
                isDetecting={branchTzDetecting}
                detectionError={branchTzError}
                onChange={(nextTz) => {
                  setBranchTimezone(nextTz);
                  setBranchTzFromPin(false);
                  setBranchTzError(null);
                }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <Input
              label="Latitude *"
              type="number"
              step="any"
              value={branchLat}
              onChange={(e) => setBranchLat(e.target.value)}
              required
            />
            <Input
              label="Longitude *"
              type="number"
              step="any"
              value={branchLng}
              onChange={(e) => setBranchLng(e.target.value)}
              required
            />
          </div>

          <Input
            label="Geofence Radius (metres) *"
            type="number"
            min="10"
            max="10000"
            value={branchRadiusM}
            onChange={(e) => setBranchRadiusM(e.target.value)}
            helperText="Guards must check in within this perimeter radius. The circle on the map updates live."
            required
          />

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
            <Button type="button" variant="secondary" onClick={() => setAddBranchOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={!branchName.trim() || !isValidIanaTimeZone(branchTimezone) || branchTzDetecting || addBranchMutation.isPending}
              isLoading={addBranchMutation.isPending}
            >
              Create Branch
            </Button>
          </div>
        </form>
      </Modal>

      {/* ─── Delete Branch Confirmation Modal ─────────────────────────────── */}
      <Modal
        isOpen={deleteModalOpen}
        onClose={() => {
          if (!deleteBranchMutation.isPending) {
            setDeleteModalOpen(false);
            setBranchToDelete(null);
            setDeleteReason('');
            setDeleteError(null);
          }
        }}
        title={`Delete Branch: ${branchToDelete?.name || ''}`}
        maxWidth="520px"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!branchToDelete) return;
            deleteBranchMutation.mutate({
              branchId: branchToDelete.id,
              reason: deleteReason.trim() || undefined,
            });
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
        >
          {deleteError && (
            <div
              style={{
                padding: '10px 14px',
                backgroundColor: 'var(--color-danger-bg)',
                color: 'var(--color-danger)',
                borderRadius: 'var(--radius-md)',
                fontSize: '13px',
              }}
            >
              {deleteError}
            </div>
          )}

          <div
            style={{
              padding: '12px 16px',
              backgroundColor: 'rgba(239, 68, 68, 0.08)',
              border: '1px solid rgba(239, 68, 68, 0.2)',
              borderRadius: 'var(--radius-md)',
              display: 'flex',
              gap: '12px',
              alignItems: 'flex-start',
            }}
          >
            <AlertTriangle size={20} style={{ color: 'var(--color-danger)', flexShrink: 0, marginTop: '2px' }} />
            <div style={{ fontSize: '13px', color: 'var(--color-text)', lineHeight: 1.5 }}>
              <div>
                Are you sure you want to delete <strong>{branchToDelete?.name}</strong>?
              </div>
              <div style={{ color: 'var(--color-text-muted)', marginTop: '4px' }}>
                This branch will not be permanently deleted. It will be moved to the <strong>Branch History</strong> section where you can view it or restore it at any time.
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-muted)' }}>
              Reason for Deletion (Optional)
            </label>
            <textarea
              placeholder="e.g. Site closed, contract transferred, or relocated..."
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              rows={3}
              maxLength={500}
              style={{
                backgroundColor: 'var(--color-surface)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                padding: '9px 12px',
                fontSize: '14px',
                outline: 'none',
                resize: 'vertical',
                fontFamily: 'inherit',
                lineHeight: 1.5,
              }}
            />
            <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', textAlign: 'right' }}>
              {deleteReason.length}/500 characters
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setDeleteModalOpen(false);
                setBranchToDelete(null);
                setDeleteReason('');
                setDeleteError(null);
              }}
              disabled={deleteBranchMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="danger"
              isLoading={deleteBranchMutation.isPending}
              disabled={deleteBranchMutation.isPending}
              leftIcon={<Trash2 size={14} />}
            >
              Delete & Move to History
            </Button>
          </div>
        </form>
      </Modal>

      {/* ─── Edit Client Modal with Photo Upload Box ─────────────────────── */}
      <Modal
        isOpen={editClientOpen}
        onClose={() => setEditClientOpen(false)}
        title={`Edit Client: ${client.name}`}
      >
        <form
          onSubmit={handleEditSubmit}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            maxHeight: '75vh',
            overflowY: 'auto',
          }}
        >
          {editError && (
            <div
              style={{
                padding: '10px',
                backgroundColor: 'var(--color-danger-bg)',
                color: 'var(--color-danger)',
                borderRadius: 'var(--radius-md)',
                fontSize: '13px',
              }}
            >
              {editError}
            </div>
          )}

          {/* Profile Picture Upload Box */}
          <PhotoUploadBox
            label="Contact Profile Picture (Optional, JPG or PNG up to 2 MB)"
            photoUrl={editData.contact_photo || null}
            onPhotoChange={(url) => setEditData({ ...editData, contact_photo: url })}
          />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <Input
              label="Company Name"
              value={editData.name || ''}
              onChange={(e) => setEditData({ ...editData, name: e.target.value })}
              required
            />
            <Input
              label="Industry"
              value={editData.industry || ''}
              onChange={(e) => setEditData({ ...editData, industry: e.target.value })}
              required
            />
          </div>

          <Input
            label="Website"
            value={editData.website || ''}
            onChange={(e) => setEditData({ ...editData, website: e.target.value })}
          />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <Input
              label="Contact Name"
              value={editData.contact_name || ''}
              onChange={(e) => setEditData({ ...editData, contact_name: e.target.value })}
              required
            />
            <Input
              label="Contact Email"
              type="email"
              value={editData.contact_email || ''}
              onChange={(e) => setEditData({ ...editData, contact_email: e.target.value })}
              required
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <Input
              label="Contact Phone"
              value={editData.contact_phone || ''}
              onChange={(e) => setEditData({ ...editData, contact_phone: e.target.value })}
              required
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-muted)' }}>Status</label>
              <select
                value={editData.status || 'active'}
                onChange={(e) => setEditData({ ...editData, status: e.target.value })}
                style={{
                  backgroundColor: 'var(--color-surface)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  padding: '9px 12px',
                  fontSize: '14px',
                  outline: 'none',
                  minHeight: '38px',
                }}
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>

          <Input
            label="Billing Address"
            value={editData.billing_address || ''}
            onChange={(e) => setEditData({ ...editData, billing_address: e.target.value })}
            required
          />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <Input
              label="City"
              value={editData.billing_city || ''}
              onChange={(e) => setEditData({ ...editData, billing_city: e.target.value })}
              required
            />
            <Input
              label="County / Region"
              value={editData.billing_state || ''}
              onChange={(e) => setEditData({ ...editData, billing_state: e.target.value })}
              required
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <Input
              label="Country"
              value={editData.billing_country || ''}
              onChange={(e) => setEditData({ ...editData, billing_country: e.target.value })}
              required
            />
            <Input
              label="Postcode"
              value={editData.billing_zip || ''}
              onChange={(e) => setEditData({ ...editData, billing_zip: e.target.value })}
              required
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
            <Button type="button" variant="secondary" onClick={() => setEditClientOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={updateClientMutation.isPending}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* ─── Reset Client Password Modal ──────────────────────────────────── */}
      <Modal
        isOpen={resetPwdModalOpen}
        onClose={() => setResetPwdModalOpen(false)}
        title={`Reset Portal Password for ${client.name}`}
        maxWidth="480px"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setResetPwdError(null);
            if (newClientPwd.length < 6) {
              setResetPwdError('Password must be at least 6 characters');
              return;
            }
            if (newClientPwd !== confirmClientPwd) {
              setResetPwdError('Passwords do not match');
              return;
            }
            resetPasswordMutation.mutate(newClientPwd);
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
        >
          {resetPwdError && (
            <div
              style={{
                padding: '10px 14px',
                backgroundColor: 'var(--color-danger-bg, rgba(239, 68, 68, 0.1))',
                color: 'var(--color-danger, #ef4444)',
                borderRadius: 'var(--radius-md)',
                fontSize: '13px',
              }}
            >
              {resetPwdError}
            </div>
          )}

          {resetPwdSuccess && (
            <div
              style={{
                padding: '10px 14px',
                backgroundColor: 'rgba(34, 197, 94, 0.1)',
                color: 'var(--color-success, #22c55e)',
                borderRadius: 'var(--radius-md)',
                fontSize: '13px',
              }}
            >
              {resetPwdSuccess}
            </div>
          )}

          <div style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
            Set a new portal password for contact email: <strong style={{ color: 'var(--color-text)' }}>{client.contact_email}</strong>.
          </div>

          <Input
            label="New Password"
            type="password"
            value={newClientPwd}
            onChange={(e) => setNewClientPwd(e.target.value)}
            placeholder="Min 6 characters"
            required
          />

          <Input
            label="Confirm New Password"
            type="password"
            value={confirmClientPwd}
            onChange={(e) => setConfirmClientPwd(e.target.value)}
            placeholder="Re-enter new password"
            required
          />

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
            <Button type="button" variant="secondary" onClick={() => setResetPwdModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={resetPasswordMutation.isPending}>
              Update Password
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
