import React, { useState, useEffect } from 'react';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';
import { AlertCircle, Plus, Trash2, CheckCircle2, Clock } from 'lucide-react';
import type { OccurrenceHandoverTemplate } from '../types';

interface BranchOption {
  id: string;
  name: string;
}

interface CreateHandoverModalProps {
  isOpen: boolean;
  onClose: () => void;
  branches: BranchOption[];
  initialBranchId?: string;
  checklistTemplates: OccurrenceHandoverTemplate[];
  defaultTimeoutMinutes?: number;
  onSubmit: (payload: any) => Promise<void>;
  isSubmitting?: boolean;
}

export const CreateHandoverModal: React.FC<CreateHandoverModalProps> = ({
  isOpen,
  onClose,
  branches,
  initialBranchId,
  checklistTemplates,
  defaultTimeoutMinutes = 60,
  onSubmit,
  isSubmitting = false,
}) => {
  const [branchId, setBranchId] = useState(initialBranchId || '');
  const [notes, setNotes] = useState('');
  const [ackDeadlineMinutes, setAckDeadlineMinutes] = useState(defaultTimeoutMinutes);
  const [checklist, setChecklist] = useState<
    { id: string; title: string; completed: boolean; notes: string }[]
  >([]);
  const [outstandingActions, setOutstandingActions] = useState<
    { id: string; description: string; priority: 'low' | 'medium' | 'high' }[]
  >([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (initialBranchId) {
      setBranchId(initialBranchId);
    } else if (branches.length > 0) {
      setBranchId((prev) => prev || branches[0].id);
    }
  }, [isOpen, branches, initialBranchId]);

  useEffect(() => {
    if (checklistTemplates.length > 0) {
      setChecklist(
        checklistTemplates
          .filter((t) => t.is_active)
          .map((t) => ({
            id: t.id,
            title: t.title,
            completed: false,
            notes: '',
          }))
      );
    }
  }, [checklistTemplates]);

  const toggleChecklistItem = (index: number) => {
    setChecklist((prev) =>
      prev.map((item, i) => (i === index ? { ...item, completed: !item.completed } : item))
    );
  };

  const handleChecklistNote = (index: number, val: string) => {
    setChecklist((prev) =>
      prev.map((item, i) => (i === index ? { ...item, notes: val } : item))
    );
  };

  const addAction = () => {
    setOutstandingActions((prev) => [
      ...prev,
      { id: `act-${Date.now()}`, description: '', priority: 'medium' },
    ]);
  };

  const removeAction = (index: number) => {
    setOutstandingActions((prev) => prev.filter((_, i) => i !== index));
  };

  const updateAction = (index: number, field: 'description' | 'priority', val: any) => {
    setOutstandingActions((prev) =>
      prev.map((item, i) => (i === index ? { ...item, [field]: val } : item))
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) {
      setError('Please select a branch.');
      return;
    }

    try {
      setError(null);
      const payload = {
        branch_id: branchId,
        notes: notes.trim() || undefined,
        ack_deadline_minutes: ackDeadlineMinutes,
        checklist: checklist.map((c) => ({
          title: c.title,
          completed: c.completed,
          notes: c.notes || undefined,
        })),
        outstanding_actions: outstandingActions
          .filter((a) => a.description.trim().length > 0)
          .map((a) => ({
            description: a.description.trim(),
            priority: a.priority,
          })),
        request_id: `req-ho-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      };

      await onSubmit(payload);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to initiate shift handover');
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Initiate Shift Handover" maxWidth="700px">
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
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

        {/* Branch & Deadline */}
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '14px' }}>
          <div>
            <label style={{ display: 'block', marginBottom: '6px', fontSize: '13px', color: 'var(--color-text-muted)' }}>
              Branch / Site *
            </label>
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              required
              style={{
                width: '100%',
                padding: '9px 12px',
                backgroundColor: 'var(--color-input-bg)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--color-text)',
                outline: 'none',
              }}
            >
              <option value="">Select Branch</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ display: 'block', marginBottom: '6px', fontSize: '13px', color: 'var(--color-text-muted)' }}>
              Ack Deadline (Minutes) *
            </label>
            <input
              type="number"
              min={5}
              max={1440}
              value={ackDeadlineMinutes}
              onChange={(e) => setAckDeadlineMinutes(Number(e.target.value))}
              required
              style={{
                width: '100%',
                padding: '9px 12px',
                backgroundColor: 'var(--color-input-bg)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--color-text)',
                outline: 'none',
              }}
            />
          </div>
        </div>

        {/* Handover briefing notes */}
        <div>
          <label style={{ display: 'block', marginBottom: '6px', fontSize: '13px', color: 'var(--color-text-muted)' }}>
            General Shift Briefing Notes
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            placeholder="Key updates, deliveries expected, active contractor zones, client requests..."
            style={{
              width: '100%',
              padding: '10px 12px',
              backgroundColor: 'var(--color-input-bg)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
              color: 'var(--color-text)',
              outline: 'none',
              resize: 'vertical',
            }}
          />
        </div>

        {/* Handover Checklist Items */}
        <div>
          <label style={{ display: 'block', marginBottom: '8px', fontSize: '13px', fontWeight: 600, color: 'var(--color-text)' }}>
            Site Handover Checklist
          </label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {checklist.map((item, idx) => (
              <div
                key={item.id}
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
                <input
                  type="checkbox"
                  checked={item.completed}
                  onChange={() => toggleChecklistItem(idx)}
                  style={{ width: '18px', height: '18px', marginTop: '2px', accentColor: 'var(--color-primary)' }}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: '13px', fontWeight: 500, color: 'var(--color-text)' }}>
                    {item.title}
                  </div>
                  <input
                    type="text"
                    value={item.notes}
                    onChange={(e) => handleChecklistNote(idx, e.target.value)}
                    placeholder="Optional note / observation for this checklist item..."
                    style={{
                      width: '100%',
                      marginTop: '6px',
                      padding: '5px 8px',
                      backgroundColor: 'var(--color-input-bg)',
                      border: '1px solid var(--color-border)',
                      borderRadius: 'var(--radius-sm)',
                      color: 'var(--color-text)',
                      fontSize: '12px',
                      outline: 'none',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Outstanding Shift Actions */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
            <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text)' }}>
              Outstanding Actions for Next Guard
            </label>
            <Button variant="outline" size="sm" type="button" onClick={addAction}>
              <Plus size={14} style={{ marginRight: '4px' }} />
              Add Action
            </Button>
          </div>

          {outstandingActions.length === 0 ? (
            <div
              style={{
                padding: '12px',
                textAlign: 'center',
                backgroundColor: 'var(--color-surface)',
                borderRadius: 'var(--radius-md)',
                border: '1px dashed var(--color-border)',
                fontSize: '12px',
                color: 'var(--color-text-muted)',
              }}
            >
              No outstanding action items logged. Click "+ Add Action" if tasks must carry over to the incoming shift.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {outstandingActions.map((act, idx) => (
                <div
                  key={act.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '8px 10px',
                    backgroundColor: 'var(--color-surface)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <input
                    type="text"
                    value={act.description}
                    onChange={(e) => updateAction(idx, 'description', e.target.value)}
                    placeholder="Describe outstanding task or pending follow-up..."
                    required
                    style={{
                      flex: 1,
                      padding: '6px 10px',
                      backgroundColor: 'var(--color-input-bg)',
                      border: '1px solid var(--color-border)',
                      borderRadius: 'var(--radius-sm)',
                      color: 'var(--color-text)',
                      fontSize: '13px',
                      outline: 'none',
                    }}
                  />
                  <select
                    value={act.priority}
                    onChange={(e) => updateAction(idx, 'priority', e.target.value)}
                    style={{
                      padding: '6px 10px',
                      backgroundColor: 'var(--color-input-bg)',
                      border: '1px solid var(--color-border)',
                      borderRadius: 'var(--radius-sm)',
                      color: 'var(--color-text)',
                      fontSize: '12px',
                      outline: 'none',
                    }}
                  >
                    <option value="low">Low Priority</option>
                    <option value="medium">Medium Priority</option>
                    <option value="high">High Priority</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => removeAction(idx)}
                    style={{ color: 'var(--color-danger)', padding: '4px', cursor: 'pointer' }}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
          <Button variant="outline" type="button" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" isLoading={isSubmitting}>
            Submit Handover
          </Button>
        </div>
      </form>
    </Modal>
  );
};
