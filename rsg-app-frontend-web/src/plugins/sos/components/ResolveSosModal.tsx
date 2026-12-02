import React, { useState } from 'react';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';
import { ShieldCheck, AlertTriangle } from 'lucide-react';
import type { SosAlert } from '../types';

interface ResolveSosModalProps {
  isOpen: boolean;
  onClose: () => void;
  alert: SosAlert | null;
  onResolve: (id: string, note: string) => Promise<void>;
}

export const ResolveSosModal: React.FC<ResolveSosModalProps> = ({
  isOpen,
  onClose,
  alert,
  onResolve,
}) => {
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!alert) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim() || note.trim().length < 3) {
      setError('Please provide a note explaining what action was taken (min 3 characters).');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      await onResolve(alert.id, note.trim());
      setNote('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to resolve SOS alert');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!isSubmitting) {
          setNote('');
          setError(null);
          onClose();
        }
      }}
      title="Resolve SOS Emergency Alert"
      maxWidth="540px"
      footer={
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
          <Button
            variant="ghost"
            onClick={() => {
              setNote('');
              setError(null);
              onClose();
            }}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={handleSubmit}
            isLoading={isSubmitting}
            leftIcon={<ShieldCheck size={16} />}
          >
            Confirm Resolution & Close
          </Button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-bg-darker)',
            border: '1px solid var(--color-border)',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            fontSize: '13px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--color-text-muted)' }}>
            <span>Security Guard:</span>
            <strong style={{ color: 'var(--color-text)' }}>{alert.user_name || 'Guard'}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--color-text-muted)' }}>
            <span>Branch Hub:</span>
            <strong style={{ color: 'var(--color-text)' }}>{alert.branch_name}</strong>
          </div>
          {alert.guard_note && (
            <div style={{ marginTop: '4px', paddingTop: '6px', borderTop: '1px solid var(--color-border)', color: 'var(--color-warning)' }}>
              <strong>Guard Note:</strong> {alert.guard_note}
            </div>
          )}
        </div>

        <div
          style={{
            padding: '10px 14px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-warning-bg)',
            border: '1px solid var(--color-warning)',
            color: 'var(--color-warning)',
            fontSize: '12px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <AlertTriangle size={16} style={{ flexShrink: 0 }} />
          <span>
            Document the exact response and actions taken. Emergency services were not automatically contacted.
          </span>
        </div>

        {error && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-danger-bg)',
              border: '1px solid var(--color-danger)',
              color: 'var(--color-danger)',
              fontSize: '13px',
            }}
          >
            {error}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text)' }}>
            Action Taken & Resolution Note <span style={{ color: 'var(--color-primary)' }}>*</span>
          </label>
          <textarea
            required
            rows={4}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Spoke to guard via radio. Mobile supervisor attended site and confirmed all secure. Accidental panic button activation."
            style={{
              width: '100%',
              padding: '10px 14px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-input-bg)',
              border: '1px solid var(--color-border)',
              color: 'var(--color-text)',
              fontSize: '13px',
              lineHeight: 1.5,
              resize: 'vertical',
              outline: 'none',
              fontFamily: 'inherit',
            }}
          />
          <span style={{ fontSize: '11px', color: 'var(--color-text-dim)' }}>
            Required for audit and operational compliance.
          </span>
        </div>
      </form>
    </Modal>
  );
};
