import React, { useState } from 'react';
import { Button } from '../../../components/common/Button';
import { Modal } from '../../../components/common/Modal';
import { Plus, Edit2, CheckCircle, XCircle, AlertCircle } from 'lucide-react';
import type { LeaveType } from '../types';

interface SettingsTabProps {
  leaveTypes: LeaveType[];
  loading: boolean;
  onCreateType: (data: Partial<LeaveType>) => Promise<void>;
  onUpdateType: (id: string, data: Partial<LeaveType>) => Promise<void>;
  onRefresh: () => void;
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  leaveTypes,
  loading,
  onCreateType,
  onUpdateType,
  onRefresh,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingType, setEditingType] = useState<LeaveType | null>(null);

  // Form fields
  const [name, setName] = useState('');
  const [label, setLabel] = useState('');
  const [description, setDescription] = useState('');
  const [needsBalance, setNeedsBalance] = useState(true);
  const [attachmentAllowed, setAttachmentAllowed] = useState(true);
  const [minimumNoticeDays, setMinimumNoticeDays] = useState(0);
  const [isActive, setIsActive] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenCreate = () => {
    setEditingType(null);
    setName('');
    setLabel('');
    setDescription('');
    setNeedsBalance(true);
    setAttachmentAllowed(true);
    setMinimumNoticeDays(0);
    setIsActive(true);
    setError(null);
    setModalOpen(true);
  };

  const handleOpenEdit = (t: LeaveType) => {
    setEditingType(t);
    setName(t.name);
    setLabel(t.label);
    setDescription(t.description || '');
    setNeedsBalance(t.needs_balance);
    setAttachmentAllowed(t.attachment_allowed);
    setMinimumNoticeDays(t.minimum_notice_days);
    setIsActive(t.is_active);
    setError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) {
      setError('Display label is required.');
      return;
    }
    if (!editingType && !name.trim()) {
      setError('Identifier name is required.');
      return;
    }

    setIsSubmitting(true);
    try {
      setError(null);
      if (editingType) {
        await onUpdateType(editingType.id, {
          label: label.trim(),
          description: description.trim() || undefined,
          needs_balance: needsBalance,
          attachment_allowed: attachmentAllowed,
          minimum_notice_days: minimumNoticeDays,
          is_active: isActive,
        });
      } else {
        await onCreateType({
          name: name.trim().toLowerCase(),
          label: label.trim(),
          description: description.trim() || undefined,
          needs_balance: needsBalance,
          attachment_allowed: attachmentAllowed,
          minimum_notice_days: minimumNoticeDays,
        });
      }
      setModalOpen(false);
      onRefresh();
    } catch (err: any) {
      setError(err.message || 'Failed to save leave type');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div>
      {/* Top Bar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '16px',
          padding: '14px',
          backgroundColor: 'var(--color-surface)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--color-border)',
        }}
      >
        <div>
          <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600 }}>Leave Types Configuration</h3>
          <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--color-text-muted)' }}>
            Configure leave categories, balance requirements, notice periods, and attachment allowances.
          </p>
        </div>
        <Button variant="primary" onClick={handleOpenCreate}>
          <Plus size={16} style={{ marginRight: '6px' }} />
          New Leave Type
        </Button>
      </div>

      {/* Types List Table */}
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
            Loading leave types...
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
                  <th style={{ padding: '12px 16px' }}>Leave Type</th>
                  <th style={{ padding: '12px 16px' }}>Description</th>
                  <th style={{ padding: '12px 16px', textAlign: 'center' }}>Needs Balance</th>
                  <th style={{ padding: '12px 16px', textAlign: 'center' }}>Attachment Allowed</th>
                  <th style={{ padding: '12px 16px', textAlign: 'center' }}>Min Notice</th>
                  <th style={{ padding: '12px 16px', textAlign: 'center' }}>Status</th>
                  <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {leaveTypes.map((t) => (
                  <tr
                    key={t.id}
                    style={{
                      borderBottom: '1px solid var(--color-border)',
                      transition: 'background-color 0.15s',
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--color-surface-hover)')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                  >
                    <td style={{ padding: '12px 16px' }}>
                      <strong style={{ color: 'var(--color-text)' }}>{t.label}</strong>
                      <div style={{ fontSize: '11px', color: 'var(--color-text-dim)' }}>key: {t.name}</div>
                    </td>
                    <td style={{ padding: '12px 16px', color: 'var(--color-text-muted)' }}>
                      {t.description || '—'}
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                      {t.needs_balance ? (
                        <span style={{ color: 'var(--color-success)', fontWeight: 600 }}>Yes</span>
                      ) : (
                        <span style={{ color: 'var(--color-text-dim)' }}>No</span>
                      )}
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                      {t.attachment_allowed ? (
                        <span style={{ color: 'var(--color-success)', fontWeight: 600 }}>Yes</span>
                      ) : (
                        <span style={{ color: 'var(--color-text-dim)' }}>No</span>
                      )}
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'center', fontWeight: 600 }}>
                      {t.minimum_notice_days} days
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: 'var(--radius-sm)',
                          backgroundColor: t.is_active ? 'var(--color-success-bg)' : 'rgba(255,255,255,0.08)',
                          color: t.is_active ? 'var(--color-success)' : 'var(--color-text-dim)',
                        }}
                      >
                        {t.is_active ? 'ACTIVE' : 'INACTIVE'}
                      </span>
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                      <Button variant="outline" size="sm" onClick={() => handleOpenEdit(t)}>
                        <Edit2 size={13} style={{ marginRight: '4px' }} />
                        Edit
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Type Modal */}
      {modalOpen && (
        <Modal
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          title={editingType ? `Edit Leave Type - ${editingType.label}` : 'New Leave Type'}
          maxWidth="520px"
        >
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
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

            {!editingType && (
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  Identifier Key <span style={{ color: 'var(--color-primary)' }}>*</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. study or compassionate"
                  value={name}
                  onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))}
                  required
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    backgroundColor: 'var(--color-input-bg)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-md)',
                    outline: 'none',
                    fontSize: '14px',
                  }}
                />
              </div>
            )}

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                Display Label <span style={{ color: 'var(--color-primary)' }}>*</span>
              </label>
              <input
                type="text"
                placeholder="e.g. Study Leave"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                required
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  backgroundColor: 'var(--color-input-bg)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  outline: 'none',
                  fontSize: '14px',
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                Description
              </label>
              <textarea
                rows={2}
                placeholder="Brief description of leave criteria..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  backgroundColor: 'var(--color-input-bg)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  outline: 'none',
                  fontSize: '14px',
                  resize: 'vertical',
                }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  Minimum Notice (Days)
                </label>
                <input
                  type="number"
                  min="0"
                  max="90"
                  value={minimumNoticeDays}
                  onChange={(e) => setMinimumNoticeDays(Number(e.target.value))}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    backgroundColor: 'var(--color-input-bg)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-md)',
                    outline: 'none',
                    fontSize: '14px',
                  }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '6px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '14px' }}>
                <input
                  type="checkbox"
                  checked={needsBalance}
                  onChange={(e) => setNeedsBalance(e.target.checked)}
                />
                Requires Balance Entitlement (deducts from yearly balance)
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '14px' }}>
                <input
                  type="checkbox"
                  checked={attachmentAllowed}
                  onChange={(e) => setAttachmentAllowed(e.target.checked)}
                />
                Allow Document Attachments (JPG, PNG, PDF up to 5MB)
              </label>

              {editingType && (
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '14px' }}>
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                  />
                  Active (available for guards to select)
                </label>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
              <Button variant="outline" type="button" onClick={() => setModalOpen(false)} disabled={isSubmitting}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" disabled={isSubmitting}>
                {isSubmitting ? 'Saving...' : 'Save Leave Type'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
