import React, { useState, useEffect } from 'react';
import { Unlock } from 'lucide-react';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';
import type { Timesheet } from '../types';

interface UnlockModalProps {
  isOpen: boolean;
  timesheet: Timesheet | null;
  onClose: () => void;
  onConfirm: (id: string, reason: string) => Promise<void>;
}

export const UnlockModal: React.FC<UnlockModalProps> = ({
  isOpen,
  timesheet,
  onClose,
  onConfirm,
}) => {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setReason('');
      setError(null);
    }
  }, [isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3) {
      setError('Please enter a reason of at least 3 characters.');
      return;
    }
    if (!timesheet) return;
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm(timesheet.id, reason.trim());
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to unlock timesheet');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="480px"
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Unlock size={18} style={{ color: 'var(--color-warning)' }} />
          <span>Unlock Timesheet</span>
        </div>
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSubmit} isLoading={submitting}>
            Unlock Timesheet
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <p style={{ fontSize: '13px', color: 'var(--color-text-muted)', margin: 0 }}>
          Unlocking <strong>{timesheet?.user_name}</strong>&apos;s timesheet for week{' '}
          <strong>{timesheet?.week_start}</strong> will return it to <strong>open</strong> status so
          corrections or updates can be processed. Your reason will be permanently recorded in the
          audit history.
        </p>

        {error && (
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
            {error}
          </div>
        )}

        <div>
          <label
            style={{
              display: 'block',
              fontSize: '13px',
              fontWeight: 600,
              marginBottom: '6px',
              color: 'var(--color-text)',
            }}
          >
            Reason for unlocking *
          </label>
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Explain why this locked timesheet is being unlocked..."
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
    </Modal>
  );
};
