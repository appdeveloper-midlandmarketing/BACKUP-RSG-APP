import React, { useState } from 'react';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';
import { CheckCircle2, ShieldCheck, Lock, AlertCircle } from 'lucide-react';
import type { Incident, IncidentStatus } from '../types';

interface IncidentStatusModalProps {
  isOpen: boolean;
  onClose: () => void;
  incident: Incident;
  targetStatus: 'reviewed' | 'approved' | 'closed';
  onSubmit: (notes: string) => Promise<void>;
  isSubmitting?: boolean;
}

export const IncidentStatusModal: React.FC<IncidentStatusModalProps> = ({
  isOpen,
  onClose,
  incident,
  targetStatus,
  onSubmit,
  isSubmitting = false,
}) => {
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const getModalConfig = () => {
    switch (targetStatus) {
      case 'reviewed':
        return {
          title: `Review Incident ${incident.incident_number}`,
          icon: <CheckCircle2 size={22} color="var(--color-info)" />,
          description:
            'Acknowledge that this incident has been reviewed by management. You can optionally add notes for further investigation.',
          label: 'Review Notes (Optional)',
          placeholder: 'Add managerial observations, initial findings, or requests for more information...',
          submitText: 'Mark as Reviewed',
          requireNotes: false,
          color: 'var(--color-info)',
        };
      case 'approved':
        return {
          title: `Approve Incident ${incident.incident_number}`,
          icon: <ShieldCheck size={22} color="var(--color-success)" />,
          description:
            'Provide official managerial sign-off. Approved incidents can be exported to official PDF reports with your signature stamp.',
          label: 'Approval Notes / Sign-Off Remarks',
          placeholder: 'Confirm actions taken comply with security protocols...',
          submitText: 'Approve & Sign Off',
          requireNotes: false,
          color: 'var(--color-success)',
        };
      case 'closed':
        return {
          title: `Close Incident ${incident.incident_number}`,
          icon: <Lock size={22} color="var(--color-primary)" />,
          description:
            'Finalize and lock this incident. Closed incidents cannot be edited further. You must provide a comprehensive note explaining what action was taken.',
          label: 'Closing Summary & Action Taken * (Required)',
          placeholder: 'e.g. Police report # filed, client notified, repair work ordered and site secured...',
          submitText: 'Close Incident',
          requireNotes: true,
          color: 'var(--color-primary)',
        };
    }
  };

  const config = getModalConfig();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (config.requireNotes && !notes.trim()) {
      setError('A closing summary note is required to close this incident.');
      return;
    }
    setError(null);
    try {
      await onSubmit(notes);
      setNotes('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to update incident status');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        setNotes('');
        setError(null);
        onClose();
      }}
      title={config.title}
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
          <div style={{ marginTop: '2px' }}>{config.icon}</div>
          <div style={{ fontSize: '0.88rem', color: 'var(--color-text-muted)', lineHeight: '1.45' }}>
            {config.description}
          </div>
        </div>

        {error && (
          <div
            style={{
              padding: '10px 14px',
              backgroundColor: 'var(--color-danger-bg)',
              border: '1px solid var(--color-danger)',
              borderRadius: '6px',
              color: 'var(--color-danger)',
              fontSize: '0.85rem',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        <div>
          <label
            style={{
              display: 'block',
              fontSize: '0.85rem',
              fontWeight: 600,
              color: 'var(--color-text)',
              marginBottom: '6px',
            }}
          >
            {config.label}
          </label>
          <textarea
            value={notes}
            onChange={(e) => {
              setNotes(e.target.value);
              if (error) setError(null);
            }}
            placeholder={config.placeholder}
            rows={4}
            style={{
              width: '100%',
              padding: '10px 12px',
              backgroundColor: 'var(--color-input-bg)',
              border: '1px solid var(--color-border)',
              borderRadius: '6px',
              color: 'var(--color-text)',
              fontSize: '0.88rem',
              resize: 'vertical',
              boxSizing: 'border-box',
            }}
          />
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '8px' }}>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setNotes('');
              setError(null);
              onClose();
            }}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant={targetStatus === 'closed' ? 'primary' : 'primary'}
            disabled={isSubmitting || (config.requireNotes && !notes.trim())}
          >
            {isSubmitting ? 'Updating...' : config.submitText}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
