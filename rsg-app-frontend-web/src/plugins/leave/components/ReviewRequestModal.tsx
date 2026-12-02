import React, { useState, useEffect } from 'react';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';
import {
  CheckCircle,
  XCircle,
  AlertTriangle,
  FileText,
  Clock,
  History,
  Shield,
  User,
  Calendar,
  AlertCircle,
} from 'lucide-react';
import type { LeaveRequest, AvailableGuard, ShiftReplacementInput } from '../types';
import { leaveApi } from '../api';

interface ReviewRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  request: LeaveRequest | null;
  onApprove: (id: string, note?: string, replacements?: ShiftReplacementInput[]) => Promise<void>;
  onReject: (id: string, note: string) => Promise<void>;
  onCancel: (id: string, reason?: string) => Promise<void>;
  isActioning?: boolean;
}

export const ReviewRequestModal: React.FC<ReviewRequestModalProps> = ({
  isOpen,
  onClose,
  request,
  onApprove,
  onReject,
  onCancel,
  isActioning = false,
}) => {
  const [managerNote, setManagerNote] = useState('');
  const [rejectMode, setRejectMode] = useState(false);
  const [cancelMode, setCancelMode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [availableByDate, setAvailableByDate] = useState<Record<string, AvailableGuard[]>>({});
  const [loadingAvailable, setLoadingAvailable] = useState(false);
  const [selectedReplacements, setSelectedReplacements] = useState<Record<string, string>>({});

  useEffect(() => {
    setManagerNote('');
    setRejectMode(false);
    setCancelMode(false);
    setError(null);
    setSelectedReplacements({});
    setAvailableByDate({});
  }, [request?.id, isOpen]);

  useEffect(() => {
    if (!isOpen || !request || request.status !== 'pending' || !request.clashing_shifts?.length) {
      return;
    }
    const uniqueDates = Array.from(new Set(request.clashing_shifts.map((c) => c.date)));
    let cancelled = false;
    setLoadingAvailable(true);
    Promise.all(
      uniqueDates.map(async (d) => {
        try {
          const shiftForDate = request.clashing_shifts?.find((c) => c.date === d);
          const list = await leaveApi.getAvailableGuards({
            date: d,
            branch_id: shiftForDate?.branch_id || request.branch_id || undefined,
            exclude_user_id: request.user_id,
          });
          return [d, list] as const;
        } catch {
          return [d, []] as const;
        }
      })
    ).then((entries) => {
      if (cancelled) return;
      const map: Record<string, AvailableGuard[]> = {};
      for (const [d, list] of entries) {
        map[d] = list as AvailableGuard[];
      }
      setAvailableByDate(map);
      setLoadingAvailable(false);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, request?.id, request?.status, request?.clashing_shifts?.length]);

  if (!request) return null;

  const handleApprove = async () => {
    try {
      setError(null);
      const replacements: ShiftReplacementInput[] = [];
      if (request.clashing_shifts) {
        for (const c of request.clashing_shifts) {
          const key = `${c.assignment_id}::${c.date}`;
          const repUserId = selectedReplacements[key];
          if (repUserId) {
            replacements.push({
              assignment_id: c.assignment_id,
              shift_id: c.shift_id,
              date: c.date,
              replacement_user_id: repUserId,
            });
          }
        }
      }
      await onApprove(request.id, managerNote.trim() || undefined, replacements);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to approve request');
    }
  };

  const handleReject = async () => {
    if (!managerNote.trim()) {
      setError('A rejection reason note is mandatory.');
      return;
    }
    try {
      setError(null);
      await onReject(request.id, managerNote.trim());
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to reject request');
    }
  };

  const handleCancel = async () => {
    try {
      setError(null);
      await onCancel(request.id, managerNote.trim() || undefined);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to cancel request');
    }
  };

  const clashingCount = request.clashing_shifts?.length || 0;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span>Leave Request Review</span>
          <span
            style={{
              fontSize: '12px',
              padding: '2px 8px',
              borderRadius: 'var(--radius-sm)',
              textTransform: 'uppercase',
              fontWeight: 700,
              backgroundColor:
                request.status === 'approved'
                  ? 'var(--color-success-bg)'
                  : request.status === 'pending'
                  ? 'var(--color-warning-bg)'
                  : request.status === 'rejected'
                  ? 'var(--color-danger-bg)'
                  : 'rgba(255,255,255,0.1)',
              color:
                request.status === 'approved'
                  ? 'var(--color-success)'
                  : request.status === 'pending'
                  ? 'var(--color-warning)'
                  : request.status === 'rejected'
                  ? 'var(--color-danger)'
                  : 'var(--color-text-muted)',
            }}
          >
            {request.status}
          </span>
        </div>
      }
      maxWidth="680px"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {error && (
          <div
            style={{
              padding: '10px 14px',
              backgroundColor: 'var(--color-danger-bg)',
              color: 'var(--color-danger)',
              border: '1px solid var(--color-danger)',
              borderRadius: 'var(--radius-md)',
              fontSize: '13px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        {/* Guard Info Card */}
        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            padding: '14px',
            display: 'grid',
            gridTemplateColumns: 'repeat(2, 1fr)',
            gap: '10px',
            fontSize: '13px',
          }}
        >
          <div>
            <span style={{ color: 'var(--color-text-muted)', display: 'block' }}>Employee</span>
            <strong style={{ fontSize: '14px' }}>{request.user_name || 'Guard'}</strong>
            <div style={{ color: 'var(--color-text-dim)', fontSize: '12px' }}>{request.user_email}</div>
          </div>
          <div>
            <span style={{ color: 'var(--color-text-muted)', display: 'block' }}>Branch</span>
            <strong>{request.branch_name || 'HQ / Unassigned'}</strong>
          </div>
          <div>
            <span style={{ color: 'var(--color-text-muted)', display: 'block' }}>Leave Type</span>
            <span style={{ fontWeight: 600, color: 'var(--color-primary-hover)' }}>
              {request.leave_type_label || request.leave_type_name}
            </span>
          </div>
          <div>
            <span style={{ color: 'var(--color-text-muted)', display: 'block' }}>Dates & Duration</span>
            <strong>
              {request.start_date} {request.start_date !== request.end_date ? `to ${request.end_date}` : ''}
            </strong>
            <span style={{ marginLeft: '6px', color: 'var(--color-text-muted)' }}>
              ({request.days_count} {request.days_count === 1 ? 'day' : 'days'}
              {request.is_half_day ? ` - Half Day ${request.half_day_period || ''}` : ''})
            </span>
          </div>
          {request.added_by_manager && (
            <div style={{ gridColumn: 'span 2' }}>
              <span
                style={{
                  fontSize: '12px',
                  backgroundColor: 'rgba(59, 130, 246, 0.2)',
                  color: '#60a5fa',
                  padding: '3px 8px',
                  borderRadius: 'var(--radius-sm)',
                  fontWeight: 600,
                }}
              >
                Added directly by Manager
              </span>
            </div>
          )}
        </div>

        {/* Reason & Notes */}
        {request.reason && (
          <div style={{ fontSize: '13px' }}>
            <span style={{ color: 'var(--color-text-muted)', fontWeight: 600 }}>Employee Reason:</span>
            <p style={{ margin: '4px 0 0', backgroundColor: 'var(--color-input-bg)', padding: '8px 12px', borderRadius: 'var(--radius-sm)' }}>
              {request.reason}
            </p>
          </div>
        )}

        {request.manager_note && (
          <div style={{ fontSize: '13px' }}>
            <span style={{ color: 'var(--color-text-muted)', fontWeight: 600 }}>Manager Note:</span>
            <p style={{ margin: '4px 0 0', backgroundColor: 'var(--color-input-bg)', padding: '8px 12px', borderRadius: 'var(--radius-sm)' }}>
              {request.manager_note}
            </p>
          </div>
        )}

        {/* Clashing Shifts Warning */}
        {clashingCount > 0 ? (
          <div
            style={{
              backgroundColor: 'rgba(245, 158, 11, 0.12)',
              border: '1px solid rgba(245, 158, 11, 0.4)',
              borderRadius: 'var(--radius-md)',
              padding: '12px 14px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#fbbf24', fontWeight: 600, marginBottom: '8px' }}>
              <AlertTriangle size={18} />
              <span>{clashingCount} Clashing Shift Assignment(s) Detected</span>
            </div>
            <p style={{ fontSize: '12px', color: 'var(--color-text-muted)', margin: '0 0 10px' }}>
              {request.status === 'pending'
                ? 'Approving this request removes these days from the guard\'s rota. Assign an available replacement guard (only guards with no shifts on that date are shown), or leave unassigned to raise an uncovered shift alert.'
                : 'Approving this request automatically removed these days from the guard\'s rota.'}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {request.clashing_shifts!.map((c, idx) => {
                const key = `${c.assignment_id}::${c.date}`;
                const selectedGuardId = selectedReplacements[key] || '';
                const usedOnSameDate = new Set(
                  Object.entries(selectedReplacements)
                    .filter(([k, v]) => k !== key && k.endsWith(`::${c.date}`) && v)
                    .map(([, v]) => v)
                );
                const availableGuards = (availableByDate[c.date] || []).filter(
                  (g) => !usedOnSameDate.has(g.id)
                );
                return (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                      fontSize: '12px',
                      padding: '8px 10px',
                      backgroundColor: 'rgba(0, 0, 0, 0.25)',
                      borderRadius: 'var(--radius-sm)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontWeight: 600 }}>{c.shift_name}</span>
                      <span style={{ color: 'var(--color-text-muted)' }}>Date: {c.date}</span>
                      <span style={{ color: 'var(--color-text-dim)' }}>
                        {c.start_time} - {c.end_time}
                      </span>
                    </div>
                    {request.status === 'pending' && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '2px' }}>
                        <span style={{ color: 'var(--color-text-muted)', whiteSpace: 'nowrap', fontSize: '11px' }}>
                          Replacement Guard:
                        </span>
                        <select
                          value={selectedGuardId}
                          onChange={(e) =>
                            setSelectedReplacements((prev) => ({
                              ...prev,
                              [key]: e.target.value,
                            }))
                          }
                          disabled={loadingAvailable}
                          style={{
                            flex: 1,
                            padding: '5px 8px',
                            backgroundColor: 'var(--color-input-bg)',
                            color: 'var(--color-text)',
                            border: '1px solid var(--color-border)',
                            borderRadius: 'var(--radius-sm)',
                            fontSize: '12px',
                            outline: 'none',
                          }}
                        >
                          <option value="">
                            {loadingAvailable
                              ? 'Loading available guards...'
                              : availableGuards.length === 0
                              ? '-- No free guards available (leave uncovered) --'
                              : '-- Leave uncovered / Select free guard --'}
                          </option>
                          {availableGuards.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name} ({g.email})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div style={{ fontSize: '12px', color: 'var(--color-success)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <CheckCircle size={14} />
            <span>No rota shifts clash with this leave request.</span>
          </div>
        )}

        {/* Attachment */}
        {request.attachment_url && (
          <div style={{ fontSize: '13px' }}>
            <span style={{ color: 'var(--color-text-muted)', fontWeight: 600 }}>Attachment:</span>
            <div style={{ marginTop: '6px' }}>
              <a
                href={request.attachment_url}
                target="_blank"
                rel="noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  color: 'var(--color-primary-hover)',
                  textDecoration: 'underline',
                  fontSize: '13px',
                }}
              >
                <FileText size={16} />
                <span>{request.attachment_name || 'Download Document'}</span>
              </a>
            </div>
          </div>
        )}

        {/* Audit Log Trail */}
        {request.audit_logs && request.audit_logs.length > 0 && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600, color: 'var(--color-text-muted)', marginBottom: '8px' }}>
              <History size={15} />
              <span>Audit Trail</span>
            </div>
            <div
              style={{
                backgroundColor: 'var(--color-input-bg)',
                borderRadius: 'var(--radius-sm)',
                padding: '8px 12px',
                maxHeight: '140px',
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                fontSize: '12px',
              }}
            >
              {request.audit_logs.map((log) => {
                const actorName = log.performed_by_name || log.user_name || 'System';
                const logNote = log.notes || log.note;
                return (
                  <div key={log.id} style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--color-border)', paddingBottom: '4px' }}>
                    <div>
                      <span style={{ fontWeight: 600, color: 'var(--color-text)' }}>{log.action}</span>
                      <span style={{ color: 'var(--color-text-muted)', marginLeft: '6px' }}>by {actorName}</span>
                      {logNote && <div style={{ color: 'var(--color-text-dim)', fontStyle: 'italic' }}>"{logNote}"</div>}
                    </div>
                    <span style={{ color: 'var(--color-text-dim)' }}>{new Date(log.created_at).toLocaleString()}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Manager Actions Section */}
        {request.status === 'pending' && (
          <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '14px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
              Manager Note {rejectMode && <span style={{ color: 'var(--color-danger)' }}>(Required for rejection)</span>}
            </label>
            <textarea
              rows={2}
              placeholder={rejectMode ? 'State mandatory reason for rejection...' : 'Optional approval comment...'}
              value={managerNote}
              onChange={(e) => setManagerNote(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 12px',
                backgroundColor: 'var(--color-input-bg)',
                color: 'var(--color-text)',
                border: rejectMode && !managerNote.trim() ? '1px solid var(--color-danger)' : '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                outline: 'none',
                fontSize: '13px',
                resize: 'vertical',
              }}
            />

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
              <Button variant="outline" type="button" onClick={onClose} disabled={isActioning}>
                Close
              </Button>
              {!rejectMode ? (
                <>
                  <button
                    type="button"
                    onClick={() => setRejectMode(true)}
                    disabled={isActioning}
                    style={{
                      padding: '8px 16px',
                      backgroundColor: 'transparent',
                      color: 'var(--color-danger)',
                      border: '1px solid var(--color-danger)',
                      borderRadius: 'var(--radius-md)',
                      cursor: 'pointer',
                      fontWeight: 600,
                      fontSize: '13px',
                    }}
                  >
                    Reject...
                  </button>
                  <Button variant="primary" type="button" onClick={handleApprove} disabled={isActioning}>
                    {isActioning ? 'Approving...' : 'Approve Leave'}
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="outline" type="button" onClick={() => setRejectMode(false)} disabled={isActioning}>
                    Back
                  </Button>
                  <button
                    type="button"
                    onClick={handleReject}
                    disabled={isActioning}
                    style={{
                      padding: '8px 16px',
                      backgroundColor: 'var(--color-danger)',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: 'var(--radius-md)',
                      cursor: 'pointer',
                      fontWeight: 600,
                      fontSize: '13px',
                    }}
                  >
                    {isActioning ? 'Rejecting...' : 'Confirm Rejection'}
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* If approved and can be cancelled */}
        {request.status === 'approved' && (
          <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '14px' }}>
            {!cancelMode ? (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
                  This request is approved. Cancelling will restore balance & excluded shift days.
                </span>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <Button variant="outline" type="button" onClick={onClose}>
                    Close
                  </Button>
                  <button
                    type="button"
                    onClick={() => setCancelMode(true)}
                    disabled={isActioning}
                    style={{
                      padding: '8px 14px',
                      backgroundColor: 'transparent',
                      color: 'var(--color-danger)',
                      border: '1px solid var(--color-danger)',
                      borderRadius: 'var(--radius-md)',
                      cursor: 'pointer',
                      fontWeight: 600,
                      fontSize: '13px',
                    }}
                  >
                    Cancel Leave...
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  Reason for Cancellation
                </label>
                <input
                  type="text"
                  placeholder="Optional reason for cancelling approved leave"
                  value={managerNote}
                  onChange={(e) => setManagerNote(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    backgroundColor: 'var(--color-input-bg)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-md)',
                    outline: 'none',
                    fontSize: '13px',
                    marginBottom: '10px',
                  }}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                  <Button variant="outline" type="button" onClick={() => setCancelMode(false)}>
                    Back
                  </Button>
                  <button
                    type="button"
                    onClick={handleCancel}
                    disabled={isActioning}
                    style={{
                      padding: '8px 16px',
                      backgroundColor: 'var(--color-danger)',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: 'var(--radius-md)',
                      cursor: 'pointer',
                      fontWeight: 600,
                      fontSize: '13px',
                    }}
                  >
                    {isActioning ? 'Cancelling...' : 'Confirm Cancel'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* If rejected or cancelled */}
        {(request.status === 'rejected' || request.status === 'cancelled') && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '10px' }}>
            <Button variant="outline" type="button" onClick={onClose}>
              Close
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
};
