import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  RefreshCw,
  UserCheck,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import { permissionsApi } from '../api';
import type { AvailableCoverGuard, PermissionRequest, PermissionStatus } from '../types';

const STATUS_BADGE: Record<
  PermissionStatus,
  { label: string; color: string; bg: string }
> = {
  needs_admin: {
    label: 'Needs Admin Assignment',
    color: 'var(--color-danger)',
    bg: 'var(--color-danger-bg)',
  },
  pending_guard: {
    label: 'Pending Guard',
    color: 'var(--color-warning)',
    bg: 'var(--color-warning-bg)',
  },
  assigned: {
    label: 'Assigned / Overtime',
    color: 'var(--color-success)',
    bg: 'var(--color-success-bg)',
  },
  resolved: {
    label: 'Resolved by Admin',
    color: 'var(--color-info)',
    bg: 'var(--color-info-bg)',
  },
  rejected: {
    label: 'Rejected',
    color: 'var(--color-text-muted)',
    bg: 'var(--color-surface-hover)',
  },
  cancelled: {
    label: 'Cancelled',
    color: 'var(--color-text-dim)',
    bg: 'var(--color-surface-hover)',
  },
};

export const PermissionsPage: React.FC = () => {
  const [requests, setRequests] = useState<PermissionRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [error, setError] = useState<string | null>(null);

  // Assign modal state
  const [assignTarget, setAssignTarget] = useState<PermissionRequest | null>(null);
  const [availableGuards, setAvailableGuards] = useState<AvailableCoverGuard[]>([]);
  const [loadingGuards, setLoadingGuards] = useState(false);
  const [selectedGuardId, setSelectedGuardId] = useState<string>('');
  const [adminNote, setAdminNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Reject modal state
  const [rejectTarget, setRejectTarget] = useState<PermissionRequest | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Resolve modal state
  const [resolveTarget, setResolveTarget] = useState<PermissionRequest | null>(null);
  const [resolveNote, setResolveNote] = useState('');

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await permissionsApi.getRequests({
        status: statusFilter,
        limit: 100,
      });
      setRequests(res.requests || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load permission requests');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  const counts = useMemo(() => {
    return {
      needs_admin: requests.filter((r) => r.status === 'needs_admin').length,
      pending_guard: requests.filter((r) => r.status === 'pending_guard').length,
      assigned: requests.filter((r) => r.status === 'assigned').length,
      total: requests.length,
    };
  }, [requests]);

  const openAssignModal = async (req: PermissionRequest) => {
    setAssignTarget(req);
    setSelectedGuardId('');
    setAdminNote('');
    setLoadingGuards(true);
    try {
      const guards = await permissionsApi.getAvailableGuards(req.id);
      setAvailableGuards(guards);
    } catch (err: any) {
      setError(err?.message || 'Failed to load available guards');
    } finally {
      setLoadingGuards(false);
    }
  };

  const handleAssignGuard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignTarget || !selectedGuardId) return;
    setSubmitting(true);
    try {
      await permissionsApi.assignGuard(assignTarget.id, selectedGuardId, adminNote);
      setAssignTarget(null);
      await loadRequests();
    } catch (err: any) {
      setError(err?.message || 'Failed to assign guard');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget || !rejectReason.trim()) return;
    setSubmitting(true);
    try {
      await permissionsApi.rejectRequest(rejectTarget.id, rejectReason.trim());
      setRejectTarget(null);
      setRejectReason('');
      await loadRequests();
    } catch (err: any) {
      setError(err?.message || 'Failed to reject request');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResolve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolveTarget) return;
    setSubmitting(true);
    try {
      await permissionsApi.resolveRequest(resolveTarget.id, resolveNote.trim());
      setResolveTarget(null);
      setResolveNote('');
      await loadRequests();
    } catch (err: any) {
      setError(err?.message || 'Failed to resolve request');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ padding: '24px', color: 'var(--color-text)' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '20px',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 700 }}>
            Guard Permissions & Shift Cover
          </h1>
          <p style={{ margin: '4px 0 0', color: 'var(--color-text-muted)', fontSize: '14px' }}>
            Hourly & half-day permission requests. Same-branch guards can accept cover; declined requests escalate here for admin assignment.
          </p>
        </div>
        <button
          onClick={loadRequests}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            backgroundColor: 'var(--color-surface)',
            color: 'var(--color-text)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            padding: '8px 14px',
            cursor: 'pointer',
            fontWeight: 600,
          }}
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>

      {/* Summary Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '16px',
          marginBottom: '20px',
        }}
      >
        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            border: `1px solid ${counts.needs_admin > 0 ? 'var(--color-primary-border)' : 'var(--color-border)'}`,
            borderRadius: 'var(--radius-lg)',
            padding: '16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--color-danger)' }}>
            <AlertTriangle size={18} />
            <span style={{ fontSize: '13px', fontWeight: 600 }}>Needs Admin Assignment</span>
          </div>
          <div style={{ fontSize: '28px', fontWeight: 700, marginTop: '8px' }}>
            {counts.needs_admin}
          </div>
        </div>

        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-lg)',
            padding: '16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--color-warning)' }}>
            <Clock size={18} />
            <span style={{ fontSize: '13px', fontWeight: 600 }}>Pending Guard Response</span>
          </div>
          <div style={{ fontSize: '28px', fontWeight: 700, marginTop: '8px' }}>
            {counts.pending_guard}
          </div>
        </div>

        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-lg)',
            padding: '16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--color-success)' }}>
            <CheckCircle2 size={18} />
            <span style={{ fontSize: '13px', fontWeight: 600 }}>Covered / Assigned</span>
          </div>
          <div style={{ fontSize: '28px', fontWeight: 700, marginTop: '8px' }}>
            {counts.assigned}
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '16px', flexWrap: 'wrap' }}>
        {[
          { key: 'all', label: 'All' },
          { key: 'needs_admin', label: 'Needs Admin Assignment' },
          { key: 'pending_guard', label: 'Pending Guard' },
          { key: 'assigned', label: 'Assigned' },
          { key: 'resolved', label: 'Resolved' },
          { key: 'rejected', label: 'Rejected' },
        ].map((tab) => {
          const active = statusFilter === tab.key;
          return (
            <button
              key={tab.key}
              onClick={() => setStatusFilter(tab.key)}
              style={{
                padding: '8px 14px',
                borderRadius: 'var(--radius-md)',
                border: active ? '1px solid var(--color-primary)' : '1px solid var(--color-border)',
                backgroundColor: active ? 'var(--color-primary)' : 'var(--color-surface)',
                color: active ? 'var(--color-text-on-primary)' : 'var(--color-text-muted)',
                fontWeight: 600,
                fontSize: '13px',
                cursor: 'pointer',
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {error && (
        <div
          style={{
            backgroundColor: 'var(--color-danger-bg)',
            border: '1px solid var(--color-primary-border)',
            color: 'var(--color-danger)',
            padding: '12px 16px',
            borderRadius: 'var(--radius-md)',
            marginBottom: '16px',
          }}
        >
          {error}
        </div>
      )}

      {/* Requests List */}
      {loading ? (
        <div style={{ padding: '40px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
          Loading permission requests...
        </div>
      ) : requests.length === 0 ? (
        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-lg)',
            padding: '40px',
            textAlign: 'center',
            color: 'var(--color-text-muted)',
          }}
        >
          No permission requests found for this filter.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {requests.map((req) => {
            const badge = STATUS_BADGE[req.status];
            const declinedList = (req.responses || []).filter((r) => r.status === 'declined');
            const pendingList = (req.responses || []).filter((r) => r.status === 'pending');
            const canAdminAct = req.status === 'needs_admin' || req.status === 'pending_guard';

            return (
              <div
                key={req.id}
                style={{
                  backgroundColor: 'var(--color-surface)',
                  border: `1px solid ${
                    req.status === 'needs_admin' ? 'var(--color-primary-border)' : 'var(--color-border)'
                  }`,
                  borderRadius: 'var(--radius-lg)',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    flexWrap: 'wrap',
                    gap: '12px',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, fontSize: '16px' }}>{req.guard_name}</span>
                      <span
                        style={{
                          fontSize: '12px',
                          color: 'var(--color-text-muted)',
                          backgroundColor: 'var(--color-bg-darker)',
                          padding: '2px 8px',
                          borderRadius: 'var(--radius-sm)',
                        }}
                      >
                        {req.request_number}
                      </span>
                      <span
                        style={{
                          fontSize: '12px',
                          fontWeight: 600,
                          color: badge.color,
                          backgroundColor: badge.bg,
                          padding: '3px 10px',
                          borderRadius: '999px',
                        }}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <div style={{ color: 'var(--color-text-muted)', fontSize: '13px', marginTop: '4px' }}>
                      Branch: <strong>{req.branch_name || 'Unassigned'}</strong>
                      {req.shift_name ? ` • Shift: ${req.shift_name}` : ''}
                      {' • '}
                      Date: <strong>{req.permission_date}</strong>
                      {' • '}
                      Time: <strong>{req.start_time} – {req.end_time}</strong> ({req.hours}h,{' '}
                      {req.duration_type === 'half_day' ? 'Half Day' : 'Hourly'})
                    </div>
                  </div>

                  {canAdminAct && (
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        onClick={() => openAssignModal(req)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          backgroundColor: 'var(--color-primary)',
                          color: 'var(--color-text-on-primary)',
                          border: 'none',
                          borderRadius: 'var(--radius-md)',
                          padding: '8px 14px',
                          fontWeight: 600,
                          fontSize: '13px',
                          cursor: 'pointer',
                        }}
                      >
                        <UserPlus size={15} />
                        Assign Guard
                      </button>
                      <button
                        onClick={() => {
                          setResolveTarget(req);
                          setResolveNote('');
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          backgroundColor: 'var(--color-info-bg)',
                          color: 'var(--color-info)',
                          border: '1px solid var(--color-info)',
                          borderRadius: 'var(--radius-md)',
                          padding: '8px 12px',
                          fontWeight: 600,
                          fontSize: '13px',
                          cursor: 'pointer',
                        }}
                      >
                        <CheckCircle2 size={15} />
                        Resolve Hour
                      </button>
                      <button
                        onClick={() => {
                          setRejectTarget(req);
                          setRejectReason('');
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          backgroundColor: 'var(--color-bg-darker)',
                          color: 'var(--color-text)',
                          border: '1px solid var(--color-border)',
                          borderRadius: 'var(--radius-md)',
                          padding: '8px 12px',
                          fontWeight: 600,
                          fontSize: '13px',
                          cursor: 'pointer',
                        }}
                      >
                        <XCircle size={15} />
                        Reject
                      </button>
                    </div>
                  )}
                </div>

                <div style={{ fontSize: '14px', color: 'var(--color-text)' }}>
                  <span style={{ color: 'var(--color-text-muted)' }}>Reason: </span>
                  {req.reason}
                </div>

                {/* Cover / Response details */}
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '16px',
                    fontSize: '13px',
                    paddingTop: '8px',
                    borderTop: '1px solid var(--color-border)',
                    color: 'var(--color-text-muted)',
                  }}
                >
                  {req.assigned_guard_name && (
                    <span style={{ color: 'var(--color-success)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <UserCheck size={15} />
                      Covered by: {req.assigned_guard_name} (
                      {req.assignment_source === 'guard_accepted' ? 'Guard Accepted — Overtime' : 'Admin Assigned'}
                      )
                    </span>
                  )}
                  {pendingList.length > 0 && (
                    <span>
                      Notified & awaiting: {pendingList.map((p) => p.guard_name).join(', ')}
                    </span>
                  )}
                  {declinedList.length > 0 && (
                    <span style={{ color: 'var(--color-danger)' }}>
                      Declined by: {declinedList.map((d) => d.guard_name).join(', ')}
                    </span>
                  )}
                  {req.admin_note && (
                    <span>Admin note: {req.admin_note}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Assign Guard Modal */}
      {assignTarget && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '16px',
          }}
        >
          <div
            style={{
              backgroundColor: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-lg)',
              width: '100%',
              maxWidth: '520px',
              padding: '20px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h2 style={{ margin: 0, fontSize: '18px' }}>Assign Covering Guard</h2>
              <button
                onClick={() => setAssignTarget(null)}
                style={{ background: 'none', border: 'none', color: 'var(--color-text-muted)', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>
            <p style={{ fontSize: '13px', color: 'var(--color-text-muted)', marginTop: 0 }}>
              Covering <strong>{assignTarget.guard_name}</strong> on{' '}
              <strong>{assignTarget.permission_date}</strong> ({assignTarget.start_time} – {assignTarget.end_time})
            </p>

            <form onSubmit={handleAssignGuard}>
              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  Select Guard
                </label>
                {loadingGuards ? (
                  <div style={{ color: 'var(--color-text-muted)', fontSize: '13px' }}>Loading guards...</div>
                ) : availableGuards.length === 0 ? (
                  <div style={{ color: 'var(--color-danger)', fontSize: '13px' }}>
                    No other active guards found in this branch.
                  </div>
                ) : (
                  <select
                    required
                    value={selectedGuardId}
                    onChange={(e) => setSelectedGuardId(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '10px',
                      borderRadius: 'var(--radius-md)',
                      backgroundColor: 'var(--color-input-bg)',
                      color: 'var(--color-text)',
                      border: '1px solid var(--color-border)',
                    }}
                  >
                    <option value="">-- Choose a guard --</option>
                    {availableGuards.map((g) => {
                      const shiftText =
                        g.shifts_on_date.length > 0
                          ? g.shifts_on_date.map((s) => `${s.shift_name} (${s.start_time}-${s.end_time})`).join(', ')
                          : 'Off duty';
                      const overlapTag = g.has_time_overlap ? ' [TIME OVERLAP]' : '';
                      const declinedTag = g.previous_response === 'declined' ? ' [Declined]' : '';
                      return (
                        <option key={g.id} value={g.id}>
                          {g.name} — {shiftText}{overlapTag}{declinedTag}
                        </option>
                      );
                    })}
                  </select>
                )}
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  Admin Note (optional)
                </label>
                <textarea
                  rows={2}
                  value={adminNote}
                  onChange={(e) => setAdminNote(e.target.value)}
                  placeholder="Instructions for the covering guard..."
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-input-bg)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                  }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setAssignTarget(null)}
                  style={{
                    padding: '9px 14px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-bg-darker)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                    cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!selectedGuardId || submitting}
                  style={{
                    padding: '9px 16px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-primary)',
                    color: 'var(--color-text-on-primary)',
                    border: 'none',
                    fontWeight: 600,
                    cursor: 'pointer',
                    opacity: !selectedGuardId || submitting ? 0.6 : 1,
                  }}
                >
                  {submitting ? 'Assigning...' : 'Confirm Assignment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Resolve Modal */}
      {resolveTarget && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '16px',
          }}
        >
          <div
            style={{
              backgroundColor: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-lg)',
              width: '100%',
              maxWidth: '460px',
              padding: '20px',
            }}
          >
            <h2 style={{ margin: '0 0 8px', fontSize: '18px' }}>Resolve Permission Hour</h2>
            <p style={{ fontSize: '13px', color: 'var(--color-text-muted)', marginTop: 0 }}>
              Approve/resolve <strong>{resolveTarget.guard_name}</strong>'s permission for{' '}
              <strong>{resolveTarget.permission_date}</strong> ({resolveTarget.start_time} – {resolveTarget.end_time}).
            </p>
            <form onSubmit={handleResolve}>
              <textarea
                rows={3}
                value={resolveNote}
                onChange={(e) => setResolveNote(e.target.value)}
                placeholder="Optional admin resolution note..."
                style={{
                  width: '100%',
                  padding: '10px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--color-input-bg)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                  marginBottom: '14px',
                }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setResolveTarget(null)}
                  style={{
                    padding: '9px 14px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-bg-darker)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                    cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  style={{
                    padding: '9px 16px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-primary)',
                    color: 'var(--color-text-on-primary)',
                    border: 'none',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {submitting ? 'Resolving...' : 'Confirm Resolve'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectTarget && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '16px',
          }}
        >
          <div
            style={{
              backgroundColor: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-lg)',
              width: '100%',
              maxWidth: '460px',
              padding: '20px',
            }}
          >
            <h2 style={{ margin: '0 0 8px', fontSize: '18px' }}>Reject Permission Request</h2>
            <p style={{ fontSize: '13px', color: 'var(--color-text-muted)', marginTop: 0 }}>
              Rejecting <strong>{rejectTarget.guard_name}</strong>'s request ({rejectTarget.request_number}).
            </p>
            <form onSubmit={handleReject}>
              <textarea
                required
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Reason for rejection..."
                style={{
                  width: '100%',
                  padding: '10px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--color-input-bg)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                  marginBottom: '14px',
                }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setRejectTarget(null)}
                  style={{
                    padding: '9px 14px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-bg-darker)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                    cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!rejectReason.trim() || submitting}
                  style={{
                    padding: '9px 16px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-primary)',
                    color: 'var(--color-text-on-primary)',
                    border: 'none',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {submitting ? 'Rejecting...' : 'Reject Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
