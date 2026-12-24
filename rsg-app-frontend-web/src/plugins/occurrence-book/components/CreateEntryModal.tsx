import React, { useState, useEffect } from 'react';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';
import { Upload, X, AlertCircle, FileText, Image as ImageIcon } from 'lucide-react';
import type { OccurrenceEntryType } from '../types';
import {
  extractBranchTimeZone,
  formatZoneDisplay,
  isoToZonedDateTimeLocal,
  zonedDateTimeLocalToIso,
} from '../../../utils/timezone';

interface BranchOption {
  id: string;
  name: string;
  timeZone?: string | null;
  timezone?: string | null;
}

interface CreateEntryModalProps {
  isOpen: boolean;
  onClose: () => void;
  branches: BranchOption[];
  initialBranchId?: string;
  entryTypes: OccurrenceEntryType[];
  onSubmit: (formData: FormData) => Promise<void>;
  isSubmitting?: boolean;
}

export const CreateEntryModal: React.FC<CreateEntryModalProps> = ({
  isOpen,
  onClose,
  branches,
  initialBranchId,
  entryTypes,
  onSubmit,
  isSubmitting = false,
}) => {
  const [branchId, setBranchId] = useState(initialBranchId || '');
  const selectedBranch = branches.find((b) => b.id === branchId);
  const selectedBranchTz = extractBranchTimeZone(selectedBranch);

  const [type, setType] = useState('');
  const [timeOfEvent, setTimeOfEvent] = useState(() =>
    isoToZonedDateTimeLocal(new Date(), extractBranchTimeZone(branches.find((b) => b.id === (initialBranchId || ''))))
  );
  const [narrative, setNarrative] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const nextBranchId = initialBranchId || (branches.length > 0 ? branches[0].id : '');
    if (nextBranchId) {
      setBranchId((prev) => (initialBranchId ? initialBranchId : prev || nextBranchId));
    }
    const targetBranch = branches.find((b) => b.id === (initialBranchId || branchId || nextBranchId));
    setTimeOfEvent(isoToZonedDateTimeLocal(new Date(), extractBranchTimeZone(targetBranch)));
  }, [isOpen, branches, initialBranchId]);

  useEffect(() => {
    if (entryTypes.length > 0 && !type) {
      setType(entryTypes[0].key);
    }
  }, [entryTypes, type]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    const selected = Array.from(e.target.files);
    const valid: File[] = [];

    for (const f of selected) {
      const ext = f.name.toLowerCase();
      if (!ext.endsWith('.jpg') && !ext.endsWith('.jpeg') && !ext.endsWith('.png') && !ext.endsWith('.pdf')) {
        setError(`File "${f.name}" is not supported. Only JPG, PNG, and PDF files are allowed.`);
        return;
      }
      if (f.size > 5 * 1024 * 1024) {
        setError(`File "${f.name}" exceeds 5 MB limit.`);
        return;
      }
      valid.push(f);
    }

    if (files.length + valid.length > 5) {
      setError('You can attach a maximum of 5 files per occurrence entry.');
      return;
    }

    setError(null);
    setFiles((prev) => [...prev, ...valid]);
  };

  const removeFile = (index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) {
      setError('Please select a branch.');
      return;
    }
    if (!type) {
      setError('Please choose an occurrence type.');
      return;
    }
    if (!narrative.trim() || narrative.trim().length < 3) {
      setError('Narrative description must be at least 3 characters.');
      return;
    }

    try {
      setError(null);
      const fd = new FormData();
      fd.append('branch_id', branchId);
      fd.append('type', type);
      const isoTime = zonedDateTimeLocalToIso(timeOfEvent, selectedBranchTz);
      if (!isoTime) {
        setError('Please enter a valid time of event.');
        return;
      }
      fd.append('time_of_event', isoTime);
      fd.append('narrative', narrative.trim());
      fd.append('request_id', `req-ob-web-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`);

      files.forEach((f) => {
        fd.append('files', f);
      });

      await onSubmit(fd);
      // Reset form
      setNarrative('');
      setFiles([]);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to record occurrence entry');
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Log Site Occurrence Entry" maxWidth="700px">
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

        {/* Branch & Type Row */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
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
              Event Type *
            </label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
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
              {entryTypes.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Time of event */}
        <div>
          <label style={{ display: 'block', marginBottom: '6px', fontSize: '13px', color: 'var(--color-text-muted)' }}>
            Time of Event *
          </label>
          <input
            type="datetime-local"
            value={timeOfEvent}
            onChange={(e) => setTimeOfEvent(e.target.value)}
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
          {selectedBranch && (
            <div style={{ marginTop: '4px', fontSize: '12px', color: 'var(--color-text-muted)' }}>
              Times are in {formatZoneDisplay(selectedBranchTz)}
            </div>
          )}
        </div>

        {/* Narrative */}
        <div>
          <label style={{ display: 'block', marginBottom: '6px', fontSize: '13px', color: 'var(--color-text-muted)' }}>
            Narrative / Occurrence Details *
          </label>
          <textarea
            value={narrative}
            onChange={(e) => setNarrative(e.target.value)}
            rows={5}
            required
            placeholder="Record key details (visitors, passes, vehicle registrations, alarms, inspections, contractors)..."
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

        {/* Attachments Section */}
        <div>
          <label style={{ display: 'block', marginBottom: '6px', fontSize: '13px', color: 'var(--color-text-muted)' }}>
            Attachments (Optional — JPG, PNG, PDF up to 5 MB each, max 5 files)
          </label>
          <div
            style={{
              border: '2px dashed var(--color-border)',
              borderRadius: 'var(--radius-md)',
              padding: '18px',
              textAlign: 'center',
              backgroundColor: 'var(--color-bg-darker)',
              cursor: 'pointer',
            }}
            onClick={() => document.getElementById('ob-file-input')?.click()}
          >
            <Upload size={24} style={{ color: 'var(--color-text-muted)', marginBottom: '8px' }} />
            <p style={{ fontSize: '13px', color: 'var(--color-text-muted)', margin: 0 }}>
              Click to select files or drag and drop here
            </p>
            <input
              id="ob-file-input"
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.pdf"
              style={{ display: 'none' }}
              onChange={handleFileChange}
            />
          </div>

          {files.length > 0 && (
            <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {files.map((file, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 12px',
                    backgroundColor: 'var(--color-surface)',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--color-border)',
                    fontSize: '13px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden' }}>
                    {file.name.toLowerCase().endsWith('.pdf') ? (
                      <FileText size={16} style={{ color: 'var(--color-danger)' }} />
                    ) : (
                      <ImageIcon size={16} style={{ color: 'var(--color-info)' }} />
                    )}
                    <span style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap', maxWidth: '380px' }}>
                      {file.name} ({(file.size / 1024).toFixed(0)} KB)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeFile(idx);
                    }}
                    style={{ color: 'var(--color-text-muted)', padding: '2px', cursor: 'pointer' }}
                  >
                    <X size={16} />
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
            Log Entry
          </Button>
        </div>
      </form>
    </Modal>
  );
};
