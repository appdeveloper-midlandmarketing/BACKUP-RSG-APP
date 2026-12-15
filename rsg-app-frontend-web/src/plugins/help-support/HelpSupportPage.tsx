import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  LifeBuoy,
  Lock,
  Clock,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Search,
  RefreshCw,
} from 'lucide-react';
import { apiFetch } from '../../api/client';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { ErrorBanner } from '../../components/common/ErrorBanner';

type RequestType = 'login_unlock' | 'checkin_unlock' | 'general';
type RequestStatus = 'pending' | 'in_progress' | 'resolved' | 'rejected';

interface HelpSupportRequest {
  id: string;
  request_number: string;
  request_type: RequestType;
  user_id: string | null;
  email: string | null;
  employee_name: string | null;
  branch_id: string | null;
  branch_name?: string | null;
  attendance_id: string | null;
  shift_id: string | null;
  reason: string;
  status: RequestStatus;
  admin_notes: string | null;
  resolved_by_name?: string | null;
  resolved_at: string | null;
  is_user_locked?: boolean;
  created_at: string;
}

interface ListResponse {
  requests: HelpSupportRequest[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const TYPE_LABELS: Record<RequestType, string> = {
  login_unlock: 'Login Unlock',
  checkin_unlock: 'Check-In Unlock',
  general: 'General Support',
};

const STATUS_BADGES: Record<RequestStatus, string> = {
  pending: 'badge-warning',
  in_progress: 'badge-info',
  resolved: 'badge-success',
  rejected: 'badge-danger',
};

export const HelpSupportPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<string>('pending');
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [page, setPage] = useState(1);

  const [actionModal, setActionModal] = useState<{
    request: HelpSupportRequest;
    targetStatus: 'resolved' | 'rejected';
  } | null>(null);
  const [adminNotes, setAdminNotes] = useState('');

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['helpSupportRequests', statusFilter, typeFilter, search, page],
    queryFn: () => {
      const q = new URLSearchParams();
      if (statusFilter) q.set('status', statusFilter);
      if (typeFilter) q.set('request_type', typeFilter);
      if (search.trim()) q.set('search', search.trim());
      q.set('page', String(page));
      q.set('limit', '20');
      return apiFetch<ListResponse>(`/help-support/requests?${q.toString()}`);
    },
  });

  const resolveMutation = useMutation({
    mutationFn: ({
      id,
      status,
      notes,
    }: {
      id: string;
      status: 'resolved' | 'rejected';
      notes?: string;
    }) =>
      apiFetch(`/help-support/requests/${id}/resolve`, {
        method: 'PATCH',
        body: JSON.stringify({ status, admin_notes: notes || undefined }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['helpSupportRequests'] });
      setActionModal(null);
      setAdminNotes('');
    },
  });

  const requests = data?.requests ?? [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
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
              fontSize: '24px',
              fontWeight: 800,
              margin: 0,
              color: 'var(--color-text)',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <LifeBuoy size={24} style={{ color: 'var(--color-primary)' }} />
            Help &amp; Support Requests
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--color-text-muted)' }}>
            Review guard login unlock requests and check-in unlock requests.
          </p>
        </div>

        <Button variant="secondary" onClick={() => refetch()} leftIcon={<RefreshCw size={15} />}>
          Refresh
        </Button>
      </div>

      {error && <ErrorBanner message={(error as Error).message || 'Failed to load support requests'} />}

      {/* Filters */}
      <Card>
        <div
          style={{
            display: 'flex',
            gap: '12px',
            flexWrap: 'wrap',
            alignItems: 'center',
          }}
        >
          <div style={{ flex: '1 1 240px', position: 'relative' }}>
            <Search
              size={15}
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
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by request #, name, email, or reason..."
              style={{
                width: '100%',
                padding: '9px 12px 9px 36px',
                borderRadius: '8px',
                border: '1px solid var(--color-border)',
                background: 'var(--color-bg)',
                color: 'var(--color-text)',
                fontSize: '13px',
              }}
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            style={{
              padding: '9px 12px',
              borderRadius: '8px',
              border: '1px solid var(--color-border)',
              background: 'var(--color-bg)',
              color: 'var(--color-text)',
              fontSize: '13px',
            }}
          >
            <option value="">All Statuses</option>
            <option value="pending">Pending</option>
            <option value="in_progress">In Progress</option>
            <option value="resolved">Resolved</option>
            <option value="rejected">Rejected</option>
          </select>

          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            style={{
              padding: '9px 12px',
              borderRadius: '8px',
              border: '1px solid var(--color-border)',
              background: 'var(--color-bg)',
              color: 'var(--color-text)',
              fontSize: '13px',
            }}
          >
            <option value="">All Types</option>
            <option value="login_unlock">Login Unlock</option>
            <option value="checkin_unlock">Check-In Unlock</option>
            <option value="general">General Support</option>
          </select>
        </div>
      </Card>

      {/* Request List */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {isLoading ? (
          <Card>
            <p style={{ color: 'var(--color-text-muted)', margin: 0 }}>Loading requests...</p>
          </Card>
        ) : requests.length === 0 ? (
          <Card>
            <div style={{ textAlign: 'center', padding: '28px 16px' }}>
              <LifeBuoy
                size={32}
                style={{ color: 'var(--color-text-muted)', marginBottom: '8px', opacity: 0.7 }}
              />
              <p style={{ color: 'var(--color-text)', fontWeight: 600, margin: 0 }}>
                No support requests found
              </p>
              <p style={{ color: 'var(--color-text-muted)', fontSize: '13px', margin: '4px 0 0' }}>
                Try changing your status or type filters.
              </p>
            </div>
          </Card>
        ) : (
          requests.map((req) => (
            <Card key={req.id}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: '16px',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ flex: '1 1 320px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontFamily: 'monospace',
                        fontSize: '12px',
                        fontWeight: 700,
                        color: 'var(--color-text-muted)',
                      }}
                    >
                      {req.request_number}
                    </span>
                    <span
                      className={`badge ${
                        req.request_type === 'login_unlock'
                          ? 'badge-danger'
                          : req.request_type === 'checkin_unlock'
                          ? 'badge-warning'
                          : 'badge-info'
                      }`}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                    >
                      {req.request_type === 'login_unlock' ? (
                        <Lock size={11} />
                      ) : req.request_type === 'checkin_unlock' ? (
                        <Clock size={11} />
                      ) : (
                        <LifeBuoy size={11} />
                      )}
                      {TYPE_LABELS[req.request_type]}
                    </span>
                    <span className={`badge ${STATUS_BADGES[req.status]}`}>{req.status}</span>
                    {req.is_user_locked && (
                      <span className="badge badge-danger">Account Currently Locked</span>
                    )}
                  </div>

                  <div>
                    <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--color-text)' }}>
                      {req.employee_name || req.email || 'Unknown User'}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginTop: '2px' }}>
                      {req.email || 'No email'}
                      {req.branch_name ? ` · ${req.branch_name}` : ''}
                      {' · '}
                      {new Date(req.created_at).toLocaleString()}
                    </div>
                  </div>

                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: '8px',
                      background: 'var(--color-bg)',
                      border: '1px solid var(--color-border)',
                      fontSize: '13px',
                      color: 'var(--color-text)',
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {req.reason}
                  </div>

                  {req.admin_notes && (
                    <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
                      <strong>Admin notes:</strong> {req.admin_notes}
                      {req.resolved_by_name ? ` (by ${req.resolved_by_name})` : ''}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                  {req.request_type === 'login_unlock' && req.user_id && (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => navigate(`/employees/${req.user_id}`)}
                      leftIcon={<ExternalLink size={14} />}
                    >
                      Open Employee Details
                    </Button>
                  )}

                  {req.request_type === 'checkin_unlock' && (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => navigate('/attendance')}
                      leftIcon={<ExternalLink size={14} />}
                    >
                      Open Attendance
                    </Button>
                  )}

                  {req.status === 'pending' && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        style={{ color: 'var(--color-success)', borderColor: 'rgba(16, 185, 129, 0.4)' }}
                        leftIcon={<CheckCircle2 size={14} />}
                        onClick={() => {
                          setAdminNotes('');
                          setActionModal({ request: req, targetStatus: 'resolved' });
                        }}
                      >
                        Resolve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        style={{ color: 'var(--color-danger)', borderColor: 'rgba(239, 68, 68, 0.4)' }}
                        leftIcon={<XCircle size={14} />}
                        onClick={() => {
                          setAdminNotes('');
                          setActionModal({ request: req, targetStatus: 'rejected' });
                        }}
                      >
                        Reject
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </Card>
          ))
        )}
      </div>

      {/* Pagination */}
      {data && data.totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', alignItems: 'center' }}>
          <Button
            size="sm"
            variant="secondary"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </Button>
          <span style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
            Page {page} of {data.totalPages}
          </span>
          <Button
            size="sm"
            variant="secondary"
            disabled={page >= data.totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      )}

      {/* Resolve / Reject Modal */}
      {actionModal && (
        <Modal
          isOpen={true}
          onClose={() => setActionModal(null)}
          title={
            actionModal.targetStatus === 'resolved'
              ? `Resolve Request ${actionModal.request.request_number}`
              : `Reject Request ${actionModal.request.request_number}`
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--color-text-muted)' }}>
              {actionModal.targetStatus === 'resolved'
                ? 'Add optional notes before marking this support request as resolved.'
                : 'Add a reason for rejecting this support request.'}
            </p>
            <textarea
              rows={3}
              value={adminNotes}
              onChange={(e) => setAdminNotes(e.target.value)}
              placeholder="Admin notes (optional)..."
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid var(--color-border)',
                background: 'var(--color-bg)',
                color: 'var(--color-text)',
                fontSize: '13px',
                resize: 'vertical',
              }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <Button variant="secondary" onClick={() => setActionModal(null)}>
                Cancel
              </Button>
              <Button
                variant={actionModal.targetStatus === 'resolved' ? 'primary' : 'danger'}
                isLoading={resolveMutation.isPending}
                onClick={() =>
                  resolveMutation.mutate({
                    id: actionModal.request.id,
                    status: actionModal.targetStatus,
                    notes: adminNotes,
                  })
                }
              >
                {actionModal.targetStatus === 'resolved' ? 'Mark Resolved' : 'Reject Request'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
