import React, { useState } from 'react';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';
import { CheckCircle2 } from 'lucide-react';
import type { SosAlert } from '../types';

interface AcknowledgeModalProps {
  isOpen: boolean;
  onClose: () => void;
  alert: SosAlert | null;
  onAcknowledge: (id: string, note?: string) => Promise<void>;
}

export const AcknowledgeModal: React.FC<AcknowledgeModalProps> = ({
  isOpen,
  onClose,
  alert,
  onAcknowledge,
}) => {
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!alert) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);
    try {
      await onAcknowledge(alert.id, note.trim() || undefined);
      setNote('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to acknowledge SOS alert');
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
      title="Acknowledge SOS Alert"
      maxWidth="480px"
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
            leftIcon={<CheckCircle2 size={16} />}
          >
            Acknowledge Emergency
          </Button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <p style={{ margin: 0, fontSize: '14px', color: 'var(--color-text)', lineHeight: 1.5 }}>
          Acknowledging this emergency silences the alarm siren and confirms to operations that manager
          intervention is in progress for <strong>{alert.user_name}</strong> at <strong>{alert.branch_name}</strong>.
        </p>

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
            Acknowledgment Note (Optional)
          </label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. In direct contact with guard, verifying situation"
            style={{
              width: '100%',
              padding: '10px 14px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-input-bg)',
              border: '1px solid var(--color-border)',
              color: 'var(--color-text)',
              fontSize: '13px',
              outline: 'none',
              fontFamily: 'inherit',
            }}
          />
        </div>
      </form>
    </Modal>
  );
};
