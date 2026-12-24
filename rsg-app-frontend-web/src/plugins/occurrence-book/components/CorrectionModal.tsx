import React, { useState } from 'react';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';
import { Upload, X, AlertCircle, FileText, Image as ImageIcon } from 'lucide-react';
import type { OccurrenceEntry, OccurrenceEntryType } from '../types';
import {
  extractBranchTimeZone,
  formatZoneDisplay,
  isoToZonedDateTimeLocal,
  zonedDateTimeLocalToIso,
} from '../../../utils/timezone';

interface CorrectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  entry: OccurrenceEntry | null;
  entryTypes: OccurrenceEntryType[];
  onSubmit: (entryId: string, formData: FormData) => Promise<void>;
  isSubmitting?: boolean;
}

export const CorrectionModal: React.FC<CorrectionModalProps> = ({
  isOpen,
  onClose,
  entry,
  entryTypes,
  onSubmit,
  isSubmitting = false,
}) => {
  const entryTz = extractBranchTimeZone(entry);
  const [correctionReason, setCorrectionReason] = useState('');
  const [narrative, setNarrative] = useState(entry?.narrative || '');
  const [type, setType] = useState(entry?.type || '');
  const [timeOfEvent, setTimeOfEvent] = useState(
    entry?.time_of_event ? isoToZonedDateTimeLocal(entry.time_of_event, extractBranchTimeZone(entry)) : ''
  );
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);

  React.useEffect(() => {
    if (entry) {
      setNarrative(entry.narrative);
      setType(entry.type);
      setTimeOfEvent(isoToZonedDateTimeLocal(entry.time_of_event, extractBranchTimeZone(entry)));
      setCorrectionReason('');
      setFiles([]);
      setError(null);
    }
  }, [entry]);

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
      setError('You can attach a maximum of 5 files per version.');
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
    if (!entry) return;

    if (!correctionReason.trim() || correctionReason.trim().length < 3) {
      setError('Please provide a mandatory reason for correction (min 3 characters).');
      return;
    }

    try {
      setError(null);
      const fd = new FormData();
      fd.append('correction_reason', correctionReason.trim());
      fd.append('narrative', narrative.trim());
      fd.append('type', type);
      if (timeOfEvent) {
        const isoTime = zonedDateTimeLocalToIso(timeOfEvent, entryTz);
        if (!isoTime) {
          setError('Please enter a valid time of event.');
          return;
        }
        fd.append('time_of_event', isoTime);
      }
      fd.append('request_id', `req-corr-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`);

      files.forEach((f) => {
        fd.append('files', f);
      });

      await onSubmit(entry.id, fd);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to record correction');
    }
  };

  if (!entry) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Submit Correction — Entry ${entry.entry_number} (Creates v${entry.version + 1})`}
      maxWidth="700px"
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div
          style={{
            padding: '10px 14px',
            backgroundColor: 'var(--color-primary-muted)',
            border: '1px solid var(--color-primary-border)',
            borderRadius: 'var(--radius-md)',
            fontSize: '13px',
            color: 'var(--color-text)',
          }}
        >
          <strong>Immutability Notice:</strong> Occurrence entries can never be deleted. Your correction will be saved
          as <strong>Version {entry.version + 1}</strong>. The previous version remains permanently in the chronological
          audit history.
        </div>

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

        {/* Reason for correction (Mandatory) */}
        <div>
          <label style={{ display: 'block', marginBottom: '6px', fontSize: '13px', fontWeight: 600, color: 'var(--color-text)' }}>
            Reason for Correction *
          </label>
          <input
            type="text"
            required
            value={correctionReason}
            onChange={(e) => setCorrectionReason(e.target.value)}
            placeholder="e.g. Corrected contractor company name from Acme to Apex Security after verifying badge"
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

        {/* Type & Time */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
          <div>
            <label style={{ display: 'block', marginBottom: '6px', fontSize: '13px', color: 'var(--color-text-muted)' }}>
              Event Type
            </label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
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

          <div>
            <label style={{ display: 'block', marginBottom: '6px', fontSize: '13px', color: 'var(--color-text-muted)' }}>
              Time of Event
            </label>
            <input
              type="datetime-local"
              value={timeOfEvent}
              onChange={(e) => setTimeOfEvent(e.target.value)}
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
            <div style={{ marginTop: '4px', fontSize: '12px', color: 'var(--color-text-muted)' }}>
              Times are in {formatZoneDisplay(entryTz)}
            </div>
          </div>
        </div>

        {/* Updated narrative */}
        <div>
          <label style={{ display: 'block', marginBottom: '6px', fontSize: '13px', color: 'var(--color-text-muted)' }}>
            Updated Narrative Description *
          </label>
          <textarea
            value={narrative}
            onChange={(e) => setNarrative(e.target.value)}
            rows={4}
            required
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

        {/* Additional attachments */}
        <div>
          <label style={{ display: 'block', marginBottom: '6px', fontSize: '13px', color: 'var(--color-text-muted)' }}>
            Additional Attachments for Version {entry.version + 1} (Optional)
          </label>
          <div
            style={{
              border: '2px dashed var(--color-border)',
              borderRadius: 'var(--radius-md)',
              padding: '14px',
              textAlign: 'center',
              backgroundColor: 'var(--color-bg-darker)',
              cursor: 'pointer',
            }}
            onClick={() => document.getElementById('corr-file-input')?.click()}
          >
            <Upload size={20} style={{ color: 'var(--color-text-muted)', marginBottom: '4px' }} />
            <p style={{ fontSize: '12px', color: 'var(--color-text-muted)', margin: 0 }}>
              Click to add corrected or additional supporting documents (JPG, PNG, PDF up to 5MB)
            </p>
            <input
              id="corr-file-input"
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.pdf"
              style={{ display: 'none' }}
              onChange={handleFileChange}
            />
          </div>

          {files.length > 0 && (
            <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {files.map((file, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '5px 10px',
                    backgroundColor: 'var(--color-surface)',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--color-border)',
                    fontSize: '12px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {file.name.toLowerCase().endsWith('.pdf') ? (
                      <FileText size={14} style={{ color: 'var(--color-danger)' }} />
                    ) : (
                      <ImageIcon size={14} style={{ color: 'var(--color-info)' }} />
                    )}
                    <span>
                      {file.name} ({(file.size / 1024).toFixed(0)} KB)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeFile(idx)}
                    style={{ color: 'var(--color-text-muted)', cursor: 'pointer' }}
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px' }}>
          <Button variant="outline" type="button" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" isLoading={isSubmitting}>
            Submit Correction (v{entry.version + 1})
          </Button>
        </div>
      </form>
    </Modal>
  );
};
