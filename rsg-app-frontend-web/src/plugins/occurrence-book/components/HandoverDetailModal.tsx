import React, { useState } from 'react';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  User,
  ShieldCheck,
  FileText,
  AlertCircle,
} from 'lucide-react';
import type { OccurrenceHandover } from '../types';
import {
  extractBranchTimeZone,
  formatTimeInZone,
  formatUtcTooltip,
} from '../../../utils/timezone';

interface HandoverDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  handover: OccurrenceHandover | null;
  onAcknowledge: (id: string, notes?: string) => Promise<void>;
}

export const HandoverDetailModal: React.FC<HandoverDetailModalProps> = ({
  isOpen,
  onClose,
  handover,
  onAcknowledge,
}) => {
  const [ackNotes, setAckNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!handover) return null;

  const handleAcknowledge = async () => {
    try {
      setIsSubmitting(true);
      setError(null);
      await onAcknowledge(handover.id, ackNotes.trim() || undefined);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to acknowledge handover');
    } finally {
      setIsSubmitting(false);
    }
  };

  const statusColor =
    handover.status === 'acknowledged'
      ? 'var(--color-success)'
      : handover.status === 'overdue'
      ? 'var(--color-danger)'
      : 'var(--color-warning)';

  const statusBg =
    handover.status === 'acknowledged'
      ? 'var(--color-success-bg)'
      : handover.status === 'overdue'
      ? 'var(--color-danger-bg)'
      : 'var(--color-warning-bg)';

  const isPending = handover.status === 'pending' || handover.status === 'overdue';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Shift Handover #${handover.handover_number}`}
      maxWidth="700px"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {error && (
          <div
            style={{
              padding: '10px 14px',
              backgroundColor: 'var(--color-danger-bg)',
              border: '1px solid var(--color-danger)',
              borderRadius: 'var(--radius-md)',
              color: 'var(--color-danger)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              fontSize: '13px',
            }}
          >
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        {/* Status & Deadline Banner */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            padding: '12px 14px',
            backgroundColor: statusBg,
            border: `1px solid ${statusColor}`,
            borderRadius: 'var(--radius-md)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {handover.status === 'acknowledged' ? (
              <ShieldCheck size={20} style={{ color: statusColor }} />
            ) : (
              <Clock size={20} style={{ color: statusColor }} />
            )}
            <span style={{ fontWeight: 700, color: statusColor, textTransform: 'uppercase', fontSize: '13px' }}>
              Status: {handover.status}
            </span>
          </div>

          <div
            style={{ fontSize: '12px', color: 'var(--color-text)' }}
            title={formatUtcTooltip(handover.ack_deadline_at)}
          >
            Deadline:{' '}
            <strong>
              {formatTimeInZone(handover.ack_deadline_at, extractBranchTimeZone(handover))}
            </strong>{' '}
            ({handover.ack_deadline_minutes} mins window)
          </div>
        </div>

        {/* Officers Grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '12px',
            backgroundColor: 'var(--color-surface)',
            padding: '14px',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-border)',
            fontSize: '13px',
          }}
        >
          <div>
            <div style={{ color: 'var(--color-text-muted)', fontSize: '11px', textTransform: 'uppercase' }}>
              Offgoing Officer
            </div>
            <div style={{ fontWeight: 600, marginTop: '2px' }}>{handover.offgoing_guard_name || 'Guard'}</div>
            <div
              style={{ fontSize: '11px', color: 'var(--color-text-dim)', marginTop: '2px' }}
              title={formatUtcTooltip(handover.created_at)}
            >
              Logged {formatTimeInZone(handover.created_at, extractBranchTimeZone(handover), { includeSeconds: true })}
            </div>
          </div>

          <div>
            <div style={{ color: 'var(--color-text-muted)', fontSize: '11px', textTransform: 'uppercase' }}>
              Acknowledged By
            </div>
            <div style={{ fontWeight: 600, marginTop: '2px' }}>
              {handover.acknowledged_by_name || (isPending ? 'Awaiting Next Guard' : 'Acknowledged')}
            </div>
            {handover.acknowledged_at && (
              <div
                style={{ fontSize: '11px', color: 'var(--color-text-dim)', marginTop: '2px' }}
                title={formatUtcTooltip(handover.acknowledged_at)}
              >
                at {formatTimeInZone(handover.acknowledged_at, extractBranchTimeZone(handover), { includeSeconds: true })}
              </div>
            )}
          </div>

          <div>
            <div style={{ color: 'var(--color-text-muted)', fontSize: '11px', textTransform: 'uppercase' }}>
              Branch / Site
            </div>
            <div style={{ fontWeight: 600, marginTop: '2px' }}>{handover.branch_name || 'Site'}</div>
          </div>
        </div>

        {/* Briefing notes */}
        {handover.notes && (
          <div>
            <label style={{ display: 'block', marginBottom: '6px', fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
              Handover Briefing Notes
            </label>
            <div
              style={{
                padding: '12px',
                backgroundColor: 'var(--color-input-bg)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                fontSize: '13px',
                color: 'var(--color-text)',
              }}
            >
              {handover.notes}
            </div>
          </div>
        )}

        {/* Checklist */}
        <div>
          <label style={{ display: 'block', marginBottom: '8px', fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
            Checklist Items ({(handover.checklist || []).filter((c) => c.completed).length} / {(handover.checklist || []).length} completed)
          </label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {(handover.checklist || []).map((item, idx) => (
              <div
                key={item.id || idx}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                  padding: '10px 12px',
                  backgroundColor: 'var(--color-surface)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--color-border)',
                }}
              >
                {item.completed ? (
                  <CheckCircle2 size={18} style={{ color: 'var(--color-success)', marginTop: '2px', flexShrink: 0 }} />
                ) : (
                  <Clock size={18} style={{ color: 'var(--color-warning)', marginTop: '2px', flexShrink: 0 }} />
                )}
                <div style={{ flex: 1, fontSize: '13px' }}>
                  <div style={{ fontWeight: 500, color: 'var(--color-text)' }}>{item.title}</div>
                  {item.notes && (
                    <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginTop: '4px' }}>
                      Note: {item.notes}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Outstanding Actions */}
        <div>
          <label style={{ display: 'block', marginBottom: '8px', fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
            Outstanding Actions for Next Shift ({(handover.outstanding_actions || []).length})
          </label>
          {(handover.outstanding_actions || []).length === 0 ? (
            <div style={{ fontSize: '13px', color: 'var(--color-text-muted)', fontStyle: 'italic' }}>
              No outstanding actions recorded.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {handover.outstanding_actions.map((act, idx) => {
                const prioColor =
                  act.priority === 'high'
                    ? 'var(--color-danger)'
                    : act.priority === 'medium'
                    ? 'var(--color-warning)'
                    : 'var(--color-info)';
                const prioBg =
                  act.priority === 'high'
                    ? 'var(--color-danger-bg)'
                    : act.priority === 'medium'
                    ? 'var(--color-warning-bg)'
                    : 'var(--color-info-bg)';

                return (
                  <div
                    key={act.id || idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 12px',
                      backgroundColor: 'var(--color-surface)',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--color-border)',
                    }}
                  >
                    <div style={{ fontSize: '13px', color: 'var(--color-text)', flex: 1, marginRight: '10px' }}>
                      {act.description}
                    </div>
                    <span
                      style={{
                        padding: '3px 8px',
                        borderRadius: 'var(--radius-full)',
                        backgroundColor: prioBg,
                        color: prioColor,
                        fontSize: '11px',
                        fontWeight: 600,
                        textTransform: 'uppercase',
                      }}
                    >
                      {act.priority}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Acknowledgment Notes if present */}
        {handover.acknowledgment_notes && (
          <div>
            <label style={{ display: 'block', marginBottom: '6px', fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
              Incoming Guard Acknowledgment Notes
            </label>
            <div
              style={{
                padding: '12px',
                backgroundColor: 'var(--color-input-bg)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                fontSize: '13px',
                color: 'var(--color-text)',
              }}
            >
              {handover.acknowledgment_notes}
            </div>
          </div>
        )}

        {/* If pending: Acknowledgment prompt */}
        {isPending && (
          <div
            style={{
              padding: '14px',
              backgroundColor: 'var(--color-surface)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text)' }}>
              Acknowledge & Sign Off Handover
            </label>
            <input
              type="text"
              value={ackNotes}
              onChange={(e) => setAckNotes(e.target.value)}
              placeholder="Optional incoming officer acknowledgement note (e.g. Verified keys and radios)..."
              style={{
                width: '100%',
                padding: '9px 12px',
                backgroundColor: 'var(--color-input-bg)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--color-text)',
                outline: 'none',
                fontSize: '13px',
              }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button variant="primary" onClick={handleAcknowledge} isLoading={isSubmitting}>
                <ShieldCheck size={16} style={{ marginRight: '6px' }} />
                Acknowledge Handover
              </Button>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '10px' }}>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
};
