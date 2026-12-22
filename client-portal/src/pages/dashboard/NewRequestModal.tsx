import React, { useEffect, useState } from 'react';
import { CheckCircle2, Send } from 'lucide-react';
import { clientApi } from '../../api/client';
import type {
  ClientApprovedIncidentItem,
  ClientBranchItem,
  ClientRequestType,
} from '../../types';
import { Modal } from '../../components/common/Modal';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { ErrorBanner } from '../../components/common/ErrorBanner';

interface NewRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  branches: ClientBranchItem[];
  incidents: ClientApprovedIncidentItem[];
  defaultBranchId?: string;
  defaultType?: ClientRequestType;
  defaultTitle?: string;
  defaultMessage?: string;
  modalTitle?: string;
  showSuccessState?: boolean;
  onViewRequests?: () => void;
  onSubmitted: () => void;
}

export const NewRequestModal: React.FC<NewRequestModalProps> = ({
  isOpen,
  onClose,
  branches,
  incidents,
  defaultBranchId = '',
  defaultType = 'action_request',
  defaultTitle = '',
  defaultMessage = '',
  modalTitle = 'New Request or Feedback',
  showSuccessState = false,
  onViewRequests,
  onSubmitted,
}) => {
  const [formType, setFormType] = useState<ClientRequestType>(defaultType);
  const [formBranchId, setFormBranchId] = useState<string>(defaultBranchId);
  const [formIncidentId, setFormIncidentId] = useState<string>('');
  const [formTitle, setFormTitle] = useState<string>(defaultTitle);
  const [formMessage, setFormMessage] = useState<string>(defaultMessage);
  const [submitting, setSubmitting] = useState(false);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setFormType(defaultType);
      setFormBranchId(defaultBranchId);
      setFormIncidentId('');
      setFormTitle(defaultTitle);
      setFormMessage(defaultMessage);
      setSubmittedSuccess(false);
      setModalError(null);
    }
  }, [isOpen, defaultBranchId, defaultType, defaultTitle, defaultMessage]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    if (!formTitle.trim() || !formMessage.trim()) {
      setModalError('Please enter both a title and details for your request.');
      return;
    }

    setSubmitting(true);
    try {
      await clientApi.createRequest({
        type: formType,
        title: formTitle.trim(),
        message: formMessage.trim(),
        branch_id: formBranchId || undefined,
        incident_id: formIncidentId || undefined,
      });

      setFormTitle('');
      setFormMessage('');
      setFormIncidentId('');
      onSubmitted();
      if (showSuccessState) {
        setSubmittedSuccess(true);
      } else {
        onClose();
      }
    } catch (err: any) {
      setModalError(err?.message || 'Failed to submit request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={submittedSuccess ? 'Request Sent' : modalTitle}
      maxWidth="540px"
    >
      {submittedSuccess ? (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            gap: '0.875rem',
            padding: '1rem 0.5rem',
          }}
        >
          <div
            style={{
              width: '52px',
              height: '52px',
              borderRadius: 'var(--radius-full)',
              backgroundColor: 'var(--color-success-bg)',
              color: 'var(--color-success)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <CheckCircle2 size={28} aria-hidden="true" />
          </div>
          <div>
            <h3
              style={{
                margin: 0,
                fontSize: '1.0625rem',
                fontWeight: 700,
                color: 'var(--color-text)',
              }}
            >
              Update request submitted
            </h3>
            <p
              style={{
                margin: '0.375rem 0 0',
                fontSize: '0.875rem',
                color: 'var(--color-text-muted)',
                lineHeight: 1.5,
              }}
            >
              Your RSG account team has received your request and will review it shortly.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: '0.5rem' }}>
            <Button type="button" variant="ghost" onClick={onClose}>
              Done
            </Button>
            {onViewRequests && (
              <Button
                type="button"
                variant="primary"
                onClick={() => {
                  onClose();
                  onViewRequests();
                }}
              >
                View request
              </Button>
            )}
          </div>
        </div>
      ) : (
      <form onSubmit={handleSubmit}>
        {modalError && (
          <ErrorBanner message={modalError} type="error" onDismiss={() => setModalError(null)} />
        )}

        <div style={{ marginBottom: '1rem' }}>
          <label
            style={{
              display: 'block',
              fontSize: '0.8125rem',
              fontWeight: 600,
              color: 'var(--color-text)',
              marginBottom: '0.375rem',
            }}
          >
            Request Category
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
            <button
              type="button"
              onClick={() => setFormType('action_request')}
              style={{
                padding: '0.625rem',
                borderRadius: 'var(--radius-md)',
                backgroundColor:
                  formType === 'action_request'
                    ? 'var(--color-primary-muted)'
                    : 'var(--color-bg-darker)',
                border:
                  formType === 'action_request'
                    ? '2px solid var(--color-primary)'
                    : '1px solid var(--color-border)',
                color:
                  formType === 'action_request' ? 'var(--color-primary)' : 'var(--color-text)',
                fontWeight: 600,
                fontSize: '0.8125rem',
                cursor: 'pointer',
              }}
            >
              Action Request
            </button>
            <button
              type="button"
              onClick={() => setFormType('comment')}
              style={{
                padding: '0.625rem',
                borderRadius: 'var(--radius-md)',
                backgroundColor:
                  formType === 'comment' ? 'var(--color-info-bg)' : 'var(--color-bg-darker)',
                border:
                  formType === 'comment'
                    ? '2px solid var(--color-info)'
                    : '1px solid var(--color-border)',
                color: formType === 'comment' ? 'var(--color-info)' : 'var(--color-text)',
                fontWeight: 600,
                fontSize: '0.8125rem',
                cursor: 'pointer',
              }}
            >
              General Feedback
            </button>
          </div>
        </div>

        <div style={{ marginBottom: '1rem' }}>
          <label
            style={{
              display: 'block',
              fontSize: '0.8125rem',
              fontWeight: 600,
              color: 'var(--color-text)',
              marginBottom: '0.375rem',
            }}
          >
            Related Branch (Optional)
          </label>
          <select
            value={formBranchId}
            onChange={(e) => setFormBranchId(e.target.value)}
            style={{
              width: '100%',
              padding: '0.625rem 0.875rem',
              backgroundColor: 'var(--color-input-bg)',
              color: 'var(--color-text)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
              fontSize: '0.875rem',
              outline: 'none',
            }}
          >
            <option value="">All Branches / General</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>

        {incidents.length > 0 && (
          <div style={{ marginBottom: '1rem' }}>
            <label
              style={{
                display: 'block',
                fontSize: '0.8125rem',
                fontWeight: 600,
                color: 'var(--color-text)',
                marginBottom: '0.375rem',
              }}
            >
              Related Incident (Optional)
            </label>
            <select
              value={formIncidentId}
              onChange={(e) => setFormIncidentId(e.target.value)}
              style={{
                width: '100%',
                padding: '0.625rem 0.875rem',
                backgroundColor: 'var(--color-input-bg)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                fontSize: '0.875rem',
                outline: 'none',
              }}
            >
              <option value="">No specific incident</option>
              {incidents.map((i) => (
                <option key={i.id} value={i.id}>
                  #{i.incident_number} - {i.title}
                </option>
              ))}
            </select>
          </div>
        )}

        <Input
          label="Request Title"
          value={formTitle}
          onChange={(e) => setFormTitle(e.target.value)}
          placeholder="e.g. Additional weekend guard coverage requested"
          required
        />

        <div style={{ marginBottom: '1.25rem' }}>
          <label
            style={{
              display: 'block',
              fontSize: '0.8125rem',
              fontWeight: 600,
              color: 'var(--color-text)',
              marginBottom: '0.375rem',
            }}
          >
            Details / Specific Instructions
          </label>
          <textarea
            rows={4}
            value={formMessage}
            onChange={(e) => setFormMessage(e.target.value)}
            placeholder="Provide context or instructions for the operations team..."
            required
            style={{
              width: '100%',
              padding: '0.625rem 0.875rem',
              backgroundColor: 'var(--color-input-bg)',
              color: 'var(--color-text)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
              fontSize: '0.875rem',
              outline: 'none',
              boxSizing: 'border-box',
              fontFamily: 'inherit',
            }}
          />
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={submitting} icon={<Send size={15} />}>
            Submit to Manager
          </Button>
        </div>
      </form>
      )}
    </Modal>
  );
};
