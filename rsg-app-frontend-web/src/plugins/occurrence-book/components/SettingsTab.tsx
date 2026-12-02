import React, { useState } from 'react';
import { Button } from '../../../components/common/Button';
import { Modal } from '../../../components/common/Modal';
import { Plus, Edit2, Trash2, Check, X, AlertCircle } from 'lucide-react';
import type { OccurrenceEntryType, OccurrenceHandoverTemplate, OccurrenceConfig } from '../types';

interface SettingsTabProps {
  entryTypes: OccurrenceEntryType[];
  handoverTemplates: OccurrenceHandoverTemplate[];
  config: OccurrenceConfig;
  onRefresh: () => void;
  onCreateType: (payload: { key: string; label: string; description?: string; sort_order?: number }) => Promise<void>;
  onUpdateType: (id: string, payload: Partial<OccurrenceEntryType>) => Promise<void>;
  onCreateTemplate: (payload: { title: string; description?: string; is_required?: boolean; sort_order?: number }) => Promise<void>;
  onUpdateTemplate: (id: string, payload: Partial<OccurrenceHandoverTemplate>) => Promise<void>;
  onDeleteTemplate: (id: string) => Promise<void>;
  onUpdateConfig: (payload: OccurrenceConfig) => Promise<void>;
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  entryTypes,
  handoverTemplates,
  config,
  onRefresh,
  onCreateType,
  onUpdateType,
  onCreateTemplate,
  onUpdateTemplate,
  onDeleteTemplate,
  onUpdateConfig,
}) => {
  // Config state
  const [timeoutMinutes, setTimeoutMinutes] = useState(config.handover_ack_timeout_minutes || 60);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [configSuccess, setConfigSuccess] = useState(false);

  // Type modal state
  const [typeModalOpen, setTypeModalOpen] = useState(false);
  const [editingType, setEditingType] = useState<OccurrenceEntryType | null>(null);
  const [typeKey, setTypeKey] = useState('');
  const [typeLabel, setTypeLabel] = useState('');
  const [typeDesc, setTypeDesc] = useState('');
  const [typeSort, setTypeSort] = useState(0);
  const [isSubmittingType, setIsSubmittingType] = useState(false);
  const [typeError, setTypeError] = useState<string | null>(null);

  // Checklist modal state
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<OccurrenceHandoverTemplate | null>(null);
  const [tplTitle, setTplTitle] = useState('');
  const [tplDesc, setTplDesc] = useState('');
  const [tplRequired, setTplRequired] = useState(true);
  const [tplSort, setTplSort] = useState(0);
  const [isSubmittingTemplate, setIsSubmittingTemplate] = useState(false);
  const [templateError, setTemplateError] = useState<string | null>(null);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setIsSavingConfig(true);
      await onUpdateConfig({ handover_ack_timeout_minutes: timeoutMinutes });
      setConfigSuccess(true);
      setTimeout(() => setConfigSuccess(false), 3000);
    } finally {
      setIsSavingConfig(false);
    }
  };

  const openCreateType = () => {
    setEditingType(null);
    setTypeKey('');
    setTypeLabel('');
    setTypeDesc('');
    setTypeSort(entryTypes.length + 1);
    setTypeError(null);
    setTypeModalOpen(true);
  };

  const openEditType = (t: OccurrenceEntryType) => {
    setEditingType(t);
    setTypeKey(t.key);
    setTypeLabel(t.label);
    setTypeDesc(t.description || '');
    setTypeSort(t.sort_order);
    setTypeError(null);
    setTypeModalOpen(true);
  };

  const handleSaveType = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setIsSubmittingType(true);
      setTypeError(null);
      if (editingType) {
        await onUpdateType(editingType.id, {
          label: typeLabel.trim(),
          description: typeDesc.trim() || undefined,
          sort_order: typeSort,
        });
      } else {
        await onCreateType({
          key: typeKey.trim().toLowerCase().replace(/\s+/g, '_'),
          label: typeLabel.trim(),
          description: typeDesc.trim() || undefined,
          sort_order: typeSort,
        });
      }
      setTypeModalOpen(false);
      onRefresh();
    } catch (err: any) {
      setTypeError(err?.message || 'Failed to save entry type');
    } finally {
      setIsSubmittingType(false);
    }
  };

  const openCreateTemplate = () => {
    setEditingTemplate(null);
    setTplTitle('');
    setTplDesc('');
    setTplRequired(true);
    setTplSort(handoverTemplates.length + 1);
    setTemplateError(null);
    setTemplateModalOpen(true);
  };

  const openEditTemplate = (tpl: OccurrenceHandoverTemplate) => {
    setEditingTemplate(tpl);
    setTplTitle(tpl.title);
    setTplDesc(tpl.description || '');
    setTplRequired(tpl.is_required);
    setTplSort(tpl.sort_order);
    setTemplateError(null);
    setTemplateModalOpen(true);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setIsSubmittingTemplate(true);
      setTemplateError(null);
      if (editingTemplate) {
        await onUpdateTemplate(editingTemplate.id, {
          title: tplTitle.trim(),
          description: tplDesc.trim() || undefined,
          is_required: tplRequired,
          sort_order: tplSort,
        });
      } else {
        await onCreateTemplate({
          title: tplTitle.trim(),
          description: tplDesc.trim() || undefined,
          is_required: tplRequired,
          sort_order: tplSort,
        });
      }
      setTemplateModalOpen(false);
      onRefresh();
    } catch (err: any) {
      setTemplateError(err?.message || 'Failed to save checklist template');
    } finally {
      setIsSubmittingTemplate(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '32px' }}>
      {/* 1. Global Handover Alert Timeout */}
      <div
        style={{
          backgroundColor: 'var(--color-surface)',
          padding: '20px',
          borderRadius: 'var(--radius-lg)',
          border: '1px solid var(--color-border)',
        }}
      >
        <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--color-text)', marginBottom: '6px' }}>
          Shift Handover Unacknowledged Alert Timeout
        </h3>
        <p style={{ fontSize: '13px', color: 'var(--color-text-muted)', marginBottom: '16px' }}>
          If an incoming officer does not acknowledge a logged shift handover within this window, a high-severity alert
          is automatically dispatched to the Manager Alerts Queue.
        </p>

        <form onSubmit={handleSaveConfig} style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <label style={{ fontSize: '13px', color: 'var(--color-text)' }}>Alert Deadline:</label>
            <input
              type="number"
              min={5}
              max={1440}
              value={timeoutMinutes}
              onChange={(e) => setTimeoutMinutes(Number(e.target.value))}
              required
              style={{
                width: '100px',
                padding: '8px 12px',
                backgroundColor: 'var(--color-input-bg)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--color-text)',
                outline: 'none',
              }}
            />
            <span style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>minutes</span>
          </div>

          <Button variant="primary" type="submit" isLoading={isSavingConfig}>
            Save Timeout Setting
          </Button>

          {configSuccess && (
            <span style={{ color: 'var(--color-success)', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <Check size={16} /> Saved!
            </span>
          )}
        </form>
      </div>

      {/* 2. Occurrence Entry Types Table */}
      <div
        style={{
          backgroundColor: 'var(--color-surface)',
          padding: '20px',
          borderRadius: 'var(--radius-lg)',
          border: '1px solid var(--color-border)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
          <div>
            <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--color-text)' }}>
              Occurrence Log Entry Types
            </h3>
            <p style={{ fontSize: '13px', color: 'var(--color-text-muted)', marginTop: '2px' }}>
              Categories available for guards and managers to classify occurrences.
            </p>
          </div>
          <Button variant="primary" size="sm" onClick={openCreateType}>
            <Plus size={16} style={{ marginRight: '6px' }} />
            Add Entry Type
          </Button>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--color-border)', color: 'var(--color-text-muted)' }}>
                <th style={{ padding: '10px 12px' }}>Key</th>
                <th style={{ padding: '10px 12px' }}>Label</th>
                <th style={{ padding: '10px 12px' }}>Description</th>
                <th style={{ padding: '10px 12px' }}>Status</th>
                <th style={{ padding: '10px 12px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {entryTypes.map((t) => (
                <tr key={t.id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                  <td style={{ padding: '12px', fontFamily: 'monospace', color: 'var(--color-text-dim)' }}>
                    {t.key}
                  </td>
                  <td style={{ padding: '12px', fontWeight: 600, color: 'var(--color-text)' }}>
                    {t.label}
                  </td>
                  <td style={{ padding: '12px', color: 'var(--color-text-muted)', maxWidth: '300px' }}>
                    {t.description || '—'}
                  </td>
                  <td style={{ padding: '12px' }}>
                    <span
                      style={{
                        padding: '3px 8px',
                        borderRadius: 'var(--radius-full)',
                        fontSize: '11px',
                        fontWeight: 600,
                        backgroundColor: t.is_active ? 'var(--color-success-bg)' : 'var(--color-surface)',
                        color: t.is_active ? 'var(--color-success)' : 'var(--color-text-dim)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      {t.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td style={{ padding: '12px', textAlign: 'right' }}>
                    <Button variant="outline" size="sm" onClick={() => openEditType(t)}>
                      <Edit2 size={13} style={{ marginRight: '4px' }} />
                      Edit
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. Handover Checklist Items Table */}
      <div
        style={{
          backgroundColor: 'var(--color-surface)',
          padding: '20px',
          borderRadius: 'var(--radius-lg)',
          border: '1px solid var(--color-border)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
          <div>
            <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--color-text)' }}>
              Shift Handover Checklist Templates
            </h3>
            <p style={{ fontSize: '13px', color: 'var(--color-text-muted)', marginTop: '2px' }}>
              Standard site items each offgoing officer must inspect and verify during shift transition.
            </p>
          </div>
          <Button variant="primary" size="sm" onClick={openCreateTemplate}>
            <Plus size={16} style={{ marginRight: '6px' }} />
            Add Checklist Item
          </Button>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--color-border)', color: 'var(--color-text-muted)' }}>
                <th style={{ padding: '10px 12px' }}>Order</th>
                <th style={{ padding: '10px 12px' }}>Checklist Title</th>
                <th style={{ padding: '10px 12px' }}>Description</th>
                <th style={{ padding: '10px 12px' }}>Requirement</th>
                <th style={{ padding: '10px 12px' }}>Status</th>
                <th style={{ padding: '10px 12px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {handoverTemplates.map((tpl) => (
                <tr key={tpl.id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                  <td style={{ padding: '12px', color: 'var(--color-text-dim)' }}>{tpl.sort_order}</td>
                  <td style={{ padding: '12px', fontWeight: 600, color: 'var(--color-text)' }}>{tpl.title}</td>
                  <td style={{ padding: '12px', color: 'var(--color-text-muted)', maxWidth: '300px' }}>
                    {tpl.description || '—'}
                  </td>
                  <td style={{ padding: '12px' }}>
                    <span
                      style={{
                        padding: '3px 8px',
                        borderRadius: 'var(--radius-full)',
                        fontSize: '11px',
                        fontWeight: 600,
                        backgroundColor: tpl.is_required ? 'var(--color-primary-muted)' : 'var(--color-surface)',
                        color: tpl.is_required ? 'var(--color-text)' : 'var(--color-text-muted)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      {tpl.is_required ? 'Mandatory' : 'Optional'}
                    </span>
                  </td>
                  <td style={{ padding: '12px' }}>
                    <span
                      style={{
                        padding: '3px 8px',
                        borderRadius: 'var(--radius-full)',
                        fontSize: '11px',
                        fontWeight: 600,
                        backgroundColor: tpl.is_active ? 'var(--color-success-bg)' : 'var(--color-surface)',
                        color: tpl.is_active ? 'var(--color-success)' : 'var(--color-text-dim)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      {tpl.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td style={{ padding: '12px', textAlign: 'right' }}>
                    <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                      <Button variant="outline" size="sm" onClick={() => openEditTemplate(tpl)}>
                        <Edit2 size={13} style={{ marginRight: '4px' }} />
                        Edit
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={async () => {
                          if (confirm(`Delete checklist item "${tpl.title}"?`)) {
                            await onDeleteTemplate(tpl.id);
                            onRefresh();
                          }
                        }}
                      >
                        <Trash2 size={13} style={{ color: 'var(--color-danger)' }} />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Add/Edit Type */}
      <Modal
        isOpen={typeModalOpen}
        onClose={() => setTypeModalOpen(false)}
        title={editingType ? `Edit Entry Type: ${editingType.label}` : 'Add Occurrence Entry Type'}
      >
        <form onSubmit={handleSaveType} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {typeError && (
            <div style={{ padding: '8px 12px', backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: 'var(--radius-md)', fontSize: '13px' }}>
              {typeError}
            </div>
          )}

          {!editingType && (
            <div>
              <label style={{ display: 'block', marginBottom: '4px', fontSize: '13px', color: 'var(--color-text-muted)' }}>
                System Key * (lowercase, letters/numbers/underscore)
              </label>
              <input
                type="text"
                required
                value={typeKey}
                onChange={(e) => setTypeKey(e.target.value)}
                placeholder="e.g. key_audit"
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  backgroundColor: 'var(--color-input-bg)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  color: 'var(--color-text)',
                  outline: 'none',
                }}
              />
            </div>
          )}

          <div>
            <label style={{ display: 'block', marginBottom: '4px', fontSize: '13px', color: 'var(--color-text-muted)' }}>
              Display Label *
            </label>
            <input
              type="text"
              required
              value={typeLabel}
              onChange={(e) => setTypeLabel(e.target.value)}
              placeholder="e.g. Key Safe Audit"
              style={{
                width: '100%',
                padding: '8px 12px',
                backgroundColor: 'var(--color-input-bg)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--color-text)',
                outline: 'none',
              }}
            />
          </div>

          <div>
            <label style={{ display: 'block', marginBottom: '4px', fontSize: '13px', color: 'var(--color-text-muted)' }}>
              Description
            </label>
            <textarea
              rows={3}
              value={typeDesc}
              onChange={(e) => setTypeDesc(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 12px',
                backgroundColor: 'var(--color-input-bg)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--color-text)',
                outline: 'none',
              }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px' }}>
            <Button variant="outline" type="button" onClick={() => setTypeModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" isLoading={isSubmittingType}>
              Save Type
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Add/Edit Template */}
      <Modal
        isOpen={templateModalOpen}
        onClose={() => setTemplateModalOpen(false)}
        title={editingTemplate ? 'Edit Handover Checklist Item' : 'Add Handover Checklist Item'}
      >
        <form onSubmit={handleSaveTemplate} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {templateError && (
            <div style={{ padding: '8px 12px', backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: 'var(--radius-md)', fontSize: '13px' }}>
              {templateError}
            </div>
          )}

          <div>
            <label style={{ display: 'block', marginBottom: '4px', fontSize: '13px', color: 'var(--color-text-muted)' }}>
              Checklist Title *
            </label>
            <input
              type="text"
              required
              value={tplTitle}
              onChange={(e) => setTplTitle(e.target.value)}
              placeholder="e.g. Check perimeter fence sensor status"
              style={{
                width: '100%',
                padding: '8px 12px',
                backgroundColor: 'var(--color-input-bg)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--color-text)',
                outline: 'none',
              }}
            />
          </div>

          <div>
            <label style={{ display: 'block', marginBottom: '4px', fontSize: '13px', color: 'var(--color-text-muted)' }}>
              Description
            </label>
            <textarea
              rows={2}
              value={tplDesc}
              onChange={(e) => setTplDesc(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 12px',
                backgroundColor: 'var(--color-input-bg)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--color-text)',
                outline: 'none',
              }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="checkbox"
              id="chk-mandatory"
              checked={tplRequired}
              onChange={(e) => setTplRequired(e.target.checked)}
              style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)' }}
            />
            <label htmlFor="chk-mandatory" style={{ fontSize: '13px', color: 'var(--color-text)' }}>
              Mandatory item for all shift handovers
            </label>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px' }}>
            <Button variant="outline" type="button" onClick={() => setTemplateModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" isLoading={isSubmittingTemplate}>
              Save Item
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
