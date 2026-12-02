import React, { useState } from 'react';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';
import { AlertTriangle, CheckCheck } from 'lucide-react';

interface ResolveAlertModalProps {
  isOpen: boolean;
  alert: any | null;
  onClose: () => void;
  onResolve: (alertId: string, note: string) => Promise<void>;
  isLoading?: boolean;
}

export const ResolveAlertModal: React.FC<ResolveAlertModalProps> = ({
  isOpen,
  alert,
  onClose,
  onResolve,
  isLoading = false,
}) => {
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim()) {
      setError('A verification note is required to resolve a welfare safety alert.');
      return;
    }
    setError(null);
    try {
      await onResolve(alert.id, note.trim());
      setNote('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to resolve alert.');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        setNote('');
        setError(null);
        onClose();
      }}
      title="Resolve Welfare Safety Alert"
      maxWidth="500px"
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '12px',
            padding: '12px',
            backgroundColor: 'rgba(239, 68, 68, 0.1)',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            borderRadius: 'var(--radius-md)',
          }}
        >
          <AlertTriangle size={20} style={{ color: 'var(--color-danger)', flexShrink: 0, marginTop: '2px' }} />
          <div style={{ fontSize: '13px', lineHeight: 1.4, color: 'var(--color-text)' }}>
            <strong>{alert?.message || 'Welfare check alert'}</strong>
            <div style={{ fontSize: '11px', color: 'var(--color-text-dim)', marginTop: '4px' }}>
              Note: Welfare check alert means "needs verification", not proof of harm. Please verify the officer's safety before resolving.
            </div>
          </div>
        </div>

        {error && (
          <div
            style={{
              padding: '10px 12px',
              backgroundColor: 'var(--color-danger-bg)',
              color: 'var(--color-danger)',
              borderRadius: 'var(--radius-md)',
              fontSize: '13px',
            }}
          >
            {error}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text)' }}>
            Manager Verification Note <span style={{ color: 'var(--color-danger)' }}>*</span>
          </label>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Spoke to officer via phone/radio. Officer is safe, confirmed radio battery died."
            rows={4}
            required
            style={{
              width: '100%',
              backgroundColor: 'var(--color-bg-darker)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
              color: 'var(--color-text)',
              padding: '10px 12px',
              fontSize: '13px',
              resize: 'vertical',
            }}
          />
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setNote('');
              setError(null);
              onClose();
            }}
            disabled={isLoading}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            isLoading={isLoading}
            leftIcon={<CheckCheck size={14} />}
          >
            Confirm & Resolve
          </Button>
        </div>
      </form>
    </Modal>
  );
};
