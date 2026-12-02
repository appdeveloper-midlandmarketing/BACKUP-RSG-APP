import React, { useState } from 'react';
import { CheckCircle, Lock, MessageSquare, XCircle } from 'lucide-react';
import { Button } from '../../../components/common/Button';
import { Modal } from '../../../components/common/Modal';
import { Table, type Column } from '../../../components/common/Table';
import { CorrectionStatusBadge } from './StatusBadge';
import type { TimesheetCorrection } from '../types';

interface CorrectionsTabProps {
  corrections: TimesheetCorrection[];
  loading: boolean;
  statusFilter: string;
  onStatusFilterChange: (val: string) => void;
  branches: { id: string; name: string }[];
  selectedBranchId: string;
  onBranchChange: (val: string) => void;
  onApproveCorrection: (id: string, note?: string) => Promise<void>;
  onRejectCorrection: (id: string, note: string) => Promise<void>;
}

export const CorrectionsTab: React.FC<CorrectionsTabProps> = ({
  corrections,
  loading,
  statusFilter,
  onStatusFilterChange,
  branches,
  selectedBranchId,
  onBranchChange,
  onApproveCorrection,
  onRejectCorrection,
}) => {
  const [modalMode, setModalMode] = useState<'approve' | 'reject' | null>(null);
  const [activeItem, setActiveItem] = useState<TimesheetCorrection | null>(null);
  const [note, setNote] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const openModal = (mode: 'approve' | 'reject', item: TimesheetCorrection) => {
    setModalMode(mode);
    setActiveItem(item);
    setNote('');
    setModalError(null);
  };

  const closeModal = () => {
    setModalMode(null);
    setActiveItem(null);
    setNote('');
    setModalError(null);
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeItem || !modalMode) return;
    if (modalMode === 'reject' && note.trim().length < 3) {
      setModalError('A manager note (at least 3 characters) is required when rejecting.');
      return;
    }

    setSubmitting(true);
    setModalError(null);
    try {
      if (modalMode === 'approve') {
        await onApproveCorrection(activeItem.id, note.trim() || undefined);
      } else {
        await onRejectCorrection(activeItem.id, note.trim());
      }
      closeModal();
    } catch (err: any) {
      setModalError(err.message || 'Operation failed');
    } finally {
      setSubmitting(false);
    }
  };

  const columns: Column<TimesheetCorrection>[] = [
    {
      key: 'guard',
      header: 'Guard',
      render: (c) => (
        <div>
          <div style={{ fontWeight: 600 }}>{c.user_name || c.user_id}</div>
          <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
            {c.branch_name || 'Unassigned'}
          </div>
        </div>
      ),
    },
    {
      key: 'work_date',
      header: 'Date',
      render: (c) => (
        <div>
          <div style={{ fontWeight: 600 }}>{c.work_date}</div>
          {c.week_start && (
            <div style={{ fontSize: '11px', color: 'var(--color-text-dim)' }}>
              Week {c.week_start}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'original',
      header: 'Original',
      render: (c) => (
        <div style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
          <div>
            {c.original_check_in || '--:--'} – {c.original_check_out || 'MISSING'}
          </div>
          <div style={{ fontSize: '11px' }}>{c.original_actual_hours.toFixed(2)}h</div>
        </div>
      ),
    },
    {
      key: 'requested',
      header: 'Requested',
      render: (c) => (
        <div style={{ fontSize: '13px' }}>
          <div style={{ fontWeight: 600 }}>
            {c.requested_check_in} – {c.requested_check_out}
          </div>
          {c.requested_break_minutes > 0 && (
            <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
              Break: {c.requested_break_minutes}m
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'reason',
      header: 'Guard Reason',
      render: (c) => (
        <div style={{ maxWidth: '240px', fontSize: '13px' }}>
          <div>{c.reason}</div>
          {c.manager_note && (
            <div
              style={{
                marginTop: '4px',
                fontSize: '12px',
                color: 'var(--color-text-muted)',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <MessageSquare size={12} />
              <span>{c.manager_note}</span>
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (c) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
          <CorrectionStatusBadge status={c.status} />
          {c.timesheet_status === 'locked' && (
            <span className="badge badge-warning">
              <Lock size={11} />
              Sheet Locked
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (c) => {
        if (c.status !== 'pending') {
          return (
            <span style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
              {c.reviewer_name ? `By ${c.reviewer_name}` : 'Reviewed'}
            </span>
          );
        }

        const isLocked = c.timesheet_status === 'locked';
        return (
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
            <Button
              size="sm"
              variant="secondary"
              disabled={isLocked}
              title={isLocked ? 'Unlock timesheet before reviewing corrections' : 'Approve correction'}
              leftIcon={<CheckCircle size={14} />}
              onClick={() => openModal('approve', c)}
            >
              Approve
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={isLocked}
              title={isLocked ? 'Unlock timesheet before reviewing corrections' : 'Reject correction'}
              leftIcon={<XCircle size={14} />}
              onClick={() => openModal('reject', c)}
            >
              Reject
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <div>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          marginBottom: '16px',
          padding: '14px',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-md)',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
          <select
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
            style={{
              padding: '8px 12px',
              backgroundColor: 'var(--color-input-bg)',
              color: 'var(--color-text)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-sm)',
              fontSize: '13px',
            }}
          >
            <option value="pending">Pending Review</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="all">All Corrections</option>
          </select>

          <select
            value={selectedBranchId}
            onChange={(e) => onBranchChange(e.target.value)}
            style={{
              padding: '8px 12px',
              backgroundColor: 'var(--color-input-bg)',
              color: 'var(--color-text)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-sm)',
              fontSize: '13px',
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

        <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
          Approved corrections update the timesheet only; original attendance records are never altered.
        </span>
      </div>

      <Table
        columns={columns}
        data={corrections}
        keyExtractor={(c) => c.id}
        isLoading={loading}
        emptyMessage="No correction requests match the current filter."
      />

      <Modal
        isOpen={Boolean(modalMode && activeItem)}
        onClose={closeModal}
        maxWidth="480px"
        title={
          modalMode === 'approve'
            ? 'Approve Timesheet Correction'
            : 'Reject Timesheet Correction'
        }
        footer={
          <>
            <Button variant="ghost" onClick={closeModal} disabled={submitting}>
              Cancel
            </Button>
            <Button
              variant={modalMode === 'approve' ? 'primary' : 'danger'}
              onClick={handleConfirm}
              isLoading={submitting}
            >
              {modalMode === 'approve' ? 'Confirm Approval' : 'Confirm Rejection'}
            </Button>
          </>
        }
      >
        {activeItem && (
          <form onSubmit={handleConfirm} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div
              style={{
                padding: '12px',
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--color-bg-darker)',
                border: '1px solid var(--color-border)',
                fontSize: '13px',
              }}
            >
              <div>
                <strong>Guard:</strong> {activeItem.user_name} ({activeItem.work_date})
              </div>
              <div style={{ marginTop: '4px' }}>
                <strong>Requested:</strong> {activeItem.requested_check_in} –{' '}
                {activeItem.requested_check_out}
              </div>
              <div style={{ marginTop: '4px', color: 'var(--color-text-muted)' }}>
                <strong>Guard Reason:</strong> {activeItem.reason}
              </div>
            </div>

            {modalError && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--color-danger-bg)',
                  border: '1px solid var(--color-danger)',
                  color: 'var(--color-danger)',
                  fontSize: '13px',
                }}
              >
                {modalError}
              </div>
            )}

            <div>
              <label
                style={{
                  display: 'block',
                  fontSize: '13px',
                  fontWeight: 600,
                  marginBottom: '6px',
                }}
              >
                {modalMode === 'reject' ? 'Rejection Reason Note *' : 'Manager Note (Optional)'}
              </label>
              <textarea
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={
                  modalMode === 'reject'
                    ? 'Explain why this correction request is rejected...'
                    : 'Optional review note...'
                }
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--color-input-bg)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                  outline: 'none',
                  resize: 'vertical',
                }}
              />
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
