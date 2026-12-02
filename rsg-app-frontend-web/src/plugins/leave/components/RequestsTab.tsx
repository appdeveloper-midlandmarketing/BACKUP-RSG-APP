import React, { useState } from 'react';
import { Button } from '../../../components/common/Button';
import {
  Search,
  Filter,
  Calendar,
  AlertTriangle,
  CheckCircle,
  XCircle,
  FileText,
  Clock,
  Eye,
  Plus,
} from 'lucide-react';
import type { LeaveRequest, LeaveType, ShiftReplacementInput } from '../types';
import { leaveApi } from '../api';
import { ReviewRequestModal } from './ReviewRequestModal';
import { AddLeaveModal } from './AddLeaveModal';

interface BranchOption {
  id: string;
  name: string;
}

interface GuardOption {
  id: string;
  name: string;
  email: string;
  branch_id?: string | null;
}

interface RequestsTabProps {
  requests: LeaveRequest[];
  loading: boolean;
  total: number;
  leaveTypes: LeaveType[];
  branches: BranchOption[];
  guards: GuardOption[];
  selectedBranchId: string;
  onBranchChange: (branchId: string) => void;
  statusFilter: string;
  onStatusFilterChange: (status: string) => void;
  typeFilter: string;
  onTypeFilterChange: (type: string) => void;
  startDateFilter: string;
  onStartDateFilterChange: (val: string) => void;
  endDateFilter: string;
  onEndDateFilterChange: (val: string) => void;
  searchFilter: string;
  onSearchFilterChange: (val: string) => void;
  onRefresh: () => void;
  onApprove: (id: string, note?: string, replacements?: ShiftReplacementInput[]) => Promise<void>;
  onReject: (id: string, note: string) => Promise<void>;
  onCancel: (id: string, reason?: string) => Promise<void>;
  onCreateManagerLeave: (formData: FormData) => Promise<void>;
  onOpenAddModal: () => void;
  isAddModalOpen: boolean;
  onCloseAddModal: () => void;
}

export const RequestsTab: React.FC<RequestsTabProps> = ({
  requests,
  loading,
  total,
  leaveTypes,
  branches,
  guards,
  selectedBranchId,
  onBranchChange,
  statusFilter,
  onStatusFilterChange,
  typeFilter,
  onTypeFilterChange,
  startDateFilter,
  onStartDateFilterChange,
  endDateFilter,
  onEndDateFilterChange,
  searchFilter,
  onSearchFilterChange,
  onRefresh,
  onApprove,
  onReject,
  onCancel,
  onCreateManagerLeave,
  onOpenAddModal,
  isAddModalOpen,
  onCloseAddModal,
}) => {
  const [selectedRequest, setSelectedRequest] = useState<LeaveRequest | null>(null);
  const [isActioning, setIsActioning] = useState(false);

  const handleOpenReview = async (req: LeaveRequest) => {
    setSelectedRequest(req);
    try {
      const detailed = await leaveApi.getRequestById(req.id);
      setSelectedRequest(detailed);
    } catch {
      // Keep list item if detail fetch fails
    }
  };

  const handleApprove = async (id: string, note?: string, replacements?: ShiftReplacementInput[]) => {
    setIsActioning(true);
    try {
      await onApprove(id, note, replacements);
      onRefresh();
    } finally {
      setIsActioning(false);
    }
  };

  const handleReject = async (id: string, note: string) => {
    setIsActioning(true);
    try {
      await onReject(id, note);
      onRefresh();
    } finally {
      setIsActioning(false);
    }
  };

  const handleCancel = async (id: string, reason?: string) => {
    setIsActioning(true);
    try {
      await onCancel(id, reason);
      onRefresh();
    } finally {
      setIsActioning(false);
    }
  };

  const filteredRequests = React.useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    if (!q) return requests;
    return requests.filter(
      (r) =>
        (r.user_name || '').toLowerCase().includes(q) ||
        (r.user_email || '').toLowerCase().includes(q) ||
        (r.leave_type_label || r.leave_type_name || '').toLowerCase().includes(q) ||
        (r.reason || '').toLowerCase().includes(q)
    );
  }, [requests, searchFilter]);

  return (
    <div>
      {/* Filters Toolbar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '12px',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '16px',
          padding: '14px',
          backgroundColor: 'var(--color-surface)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--color-border)',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
          {/* Search Input */}
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Search size={14} style={{ position: 'absolute', left: '10px', color: 'var(--color-text-dim)' }} />
            <input
              type="text"
              placeholder="Search guard or reason..."
              value={searchFilter}
              onChange={(e) => onSearchFilterChange(e.target.value)}
              style={{
                padding: '7px 12px 7px 30px',
                backgroundColor: 'var(--color-input-bg)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-sm)',
                fontSize: '13px',
                outline: 'none',
                width: '190px',
              }}
            />
          </div>

          {/* Branch Filter */}
          <select
            value={selectedBranchId}
            onChange={(e) => onBranchChange(e.target.value)}
            style={{
              padding: '7px 12px',
              backgroundColor: 'var(--color-input-bg)',
              color: 'var(--color-text)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-sm)',
              fontSize: '13px',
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

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
            style={{
              padding: '7px 12px',
              backgroundColor: 'var(--color-input-bg)',
              color: 'var(--color-text)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-sm)',
              fontSize: '13px',
              outline: 'none',
            }}
          >
            <option value="all">All Statuses</option>
            <option value="pending">Pending Review</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="cancelled">Cancelled</option>
          </select>

          {/* Leave Type Filter */}
          <select
            value={typeFilter}
            onChange={(e) => onTypeFilterChange(e.target.value)}
            style={{
              padding: '7px 12px',
              backgroundColor: 'var(--color-input-bg)',
              color: 'var(--color-text)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-sm)',
              fontSize: '13px',
              outline: 'none',
            }}
          >
            <option value="all">All Leave Types</option>
            {leaveTypes.map((t) => (
              <option key={t.id} value={t.name}>
                {t.label}
              </option>
            ))}
          </select>

          {/* Date Filter */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>From:</span>
            <input
              type="date"
              value={startDateFilter}
              onChange={(e) => onStartDateFilterChange(e.target.value)}
              style={{
                padding: '6px 8px',
                backgroundColor: 'var(--color-input-bg)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-sm)',
                fontSize: '12px',
              }}
            />
            <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>To:</span>
            <input
              type="date"
              value={endDateFilter}
              onChange={(e) => onEndDateFilterChange(e.target.value)}
              style={{
                padding: '6px 8px',
                backgroundColor: 'var(--color-input-bg)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-sm)',
                fontSize: '12px',
              }}
            />
          </div>
        </div>

        {/* Add Leave Button */}
        <div>
          <Button variant="primary" onClick={onOpenAddModal}>
            <Plus size={16} style={{ marginRight: '6px' }} />
            Add Leave for Guard
          </Button>
        </div>
      </div>

      {/* Requests Table */}
      <div
        style={{
          backgroundColor: 'var(--color-surface)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--color-border)',
          overflow: 'hidden',
        }}
      >
        {loading ? (
          <div style={{ padding: '40px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
            Loading leave requests...
          </div>
        ) : filteredRequests.length === 0 ? (
          <div style={{ padding: '50px 20px', textAlign: 'center' }}>
            <p style={{ color: 'var(--color-text-muted)', fontSize: '14px', margin: 0 }}>
              No leave requests found matching the current filters.
            </p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
              <thead>
                <tr
                  style={{
                    backgroundColor: 'rgba(0, 0, 0, 0.2)',
                    borderBottom: '1px solid var(--color-border)',
                    color: 'var(--color-text-muted)',
                    textTransform: 'uppercase',
                    fontSize: '11px',
                    letterSpacing: '0.5px',
                  }}
                >
                  <th style={{ padding: '12px 16px' }}>Employee & Branch</th>
                  <th style={{ padding: '12px 16px' }}>Leave Type</th>
                  <th style={{ padding: '12px 16px' }}>Dates & Duration</th>
                  <th style={{ padding: '12px 16px' }}>Clashes / Reason</th>
                  <th style={{ padding: '12px 16px' }}>Status</th>
                  <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredRequests.map((r) => {
                  const hasClashes = r.clashing_shifts && r.clashing_shifts.length > 0;
                  return (
                    <tr
                      key={r.id}
                      style={{
                        borderBottom: '1px solid var(--color-border)',
                        transition: 'background-color 0.15s',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--color-surface-hover)')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                    >
                      {/* Employee */}
                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ fontWeight: 600, color: 'var(--color-text)' }}>{r.user_name || 'Guard'}</div>
                        <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
                          {r.branch_name || 'HQ / Unassigned'}
                        </div>
                        {r.added_by_manager && (
                          <span
                            style={{
                              fontSize: '10px',
                              backgroundColor: 'rgba(59, 130, 246, 0.2)',
                              color: '#60a5fa',
                              padding: '2px 5px',
                              borderRadius: '2px',
                              fontWeight: 600,
                              marginTop: '2px',
                              display: 'inline-block',
                            }}
                          >
                            Manager Direct
                          </span>
                        )}
                      </td>

                      {/* Leave Type */}
                      <td style={{ padding: '12px 16px' }}>
                        <span
                          style={{
                            fontWeight: 600,
                            padding: '3px 8px',
                            borderRadius: 'var(--radius-sm)',
                            backgroundColor: 'rgba(235, 5, 5, 0.12)',
                            color: 'var(--color-primary-hover)',
                            fontSize: '12px',
                          }}
                        >
                          {r.leave_type_label || r.leave_type_name}
                        </span>
                      </td>

                      {/* Dates */}
                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ fontWeight: 600 }}>
                          {r.start_date} {r.start_date !== r.end_date ? `→ ${r.end_date}` : ''}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
                          {r.days_count} {r.days_count === 1 ? 'day' : 'days'}
                          {r.is_half_day ? ` (${r.half_day_period || 'half day'})` : ''}
                        </div>
                      </td>

                      {/* Clashes / Reason */}
                      <td style={{ padding: '12px 16px', maxWidth: '240px' }}>
                        {hasClashes && (
                          <div
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              backgroundColor: 'rgba(245, 158, 11, 0.15)',
                              color: '#fbbf24',
                              padding: '2px 8px',
                              borderRadius: 'var(--radius-sm)',
                              fontSize: '11px',
                              fontWeight: 700,
                              marginBottom: '4px',
                            }}
                          >
                            <AlertTriangle size={12} />
                            <span>{r.clashing_shifts!.length} Rota Clash</span>
                          </div>
                        )}
                        {r.reason ? (
                          <div
                            style={{
                              fontSize: '12px',
                              color: 'var(--color-text-muted)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {r.reason}
                          </div>
                        ) : (
                          <div style={{ fontSize: '11px', color: 'var(--color-text-dim)' }}>No reason provided</div>
                        )}
                      </td>

                      {/* Status */}
                      <td style={{ padding: '12px 16px' }}>
                        <span
                          style={{
                            padding: '4px 10px',
                            borderRadius: 'var(--radius-sm)',
                            fontSize: '11px',
                            fontWeight: 700,
                            textTransform: 'uppercase',
                            backgroundColor:
                              r.status === 'approved'
                                ? 'var(--color-success-bg)'
                                : r.status === 'pending'
                                ? 'var(--color-warning-bg)'
                                : r.status === 'rejected'
                                ? 'var(--color-danger-bg)'
                                : 'rgba(255,255,255,0.1)',
                            color:
                              r.status === 'approved'
                                ? 'var(--color-success)'
                                : r.status === 'pending'
                                ? 'var(--color-warning)'
                                : r.status === 'rejected'
                                ? 'var(--color-danger)'
                                : 'var(--color-text-muted)',
                          }}
                        >
                          {r.status}
                        </span>
                      </td>

                      {/* Actions */}
                      <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                        <Button
                          variant={r.status === 'pending' ? 'primary' : 'outline'}
                          size="sm"
                          onClick={() => handleOpenReview(r)}
                        >
                          {r.status === 'pending' ? 'Review & Action' : 'Details'}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Review Modal */}
      <ReviewRequestModal
        isOpen={!!selectedRequest}
        onClose={() => setSelectedRequest(null)}
        request={selectedRequest}
        onApprove={handleApprove}
        onReject={handleReject}
        onCancel={handleCancel}
        isActioning={isActioning}
      />

      {/* Add Leave Modal */}
      <AddLeaveModal
        isOpen={isAddModalOpen}
        onClose={onCloseAddModal}
        leaveTypes={leaveTypes}
        guards={guards}
        selectedBranchId={selectedBranchId}
        onSubmit={async (fd) => {
          await onCreateManagerLeave(fd);
          onRefresh();
        }}
      />
    </div>
  );
};
