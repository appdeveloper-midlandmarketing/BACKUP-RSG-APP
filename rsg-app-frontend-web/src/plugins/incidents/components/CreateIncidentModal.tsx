import React, { useState } from 'react';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';
import { Upload, X, AlertCircle, FileText, Video, Image as ImageIcon } from 'lucide-react';
import type { IncidentCategory, IncidentSeverity } from '../types';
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

interface CreateIncidentModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: IncidentCategory[];
  branches: BranchOption[];
  onSubmit: (formData: FormData) => Promise<void>;
  isSubmitting?: boolean;
}

export const CreateIncidentModal: React.FC<CreateIncidentModalProps> = ({
  isOpen,
  onClose,
  categories,
  branches,
  onSubmit,
  isSubmitting = false,
}) => {
  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [branchId, setBranchId] = useState('');
  const selectedBranch = branches.find((b) => b.id === branchId);
  const selectedBranchTz = extractBranchTimeZone(selectedBranch);

  const [severity, setSeverity] = useState<IncidentSeverity>('medium');
  const [locationName, setLocationName] = useState('');
  const [lat, setLat] = useState<string>('');
  const [lng, setLng] = useState<string>('');
  const [timeOfEvent, setTimeOfEvent] = useState(() =>
    isoToZonedDateTimeLocal(new Date(), extractBranchTimeZone(branches[0]))
  );
  const [description, setDescription] = useState('');
  const [actionsTaken, setActionsTaken] = useState('');
  const [witnesses, setWitnesses] = useState('');
  const [status, setStatus] = useState<'draft' | 'submitted'>('submitted');
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Set default category when categories load
  React.useEffect(() => {
    if (categories.length > 0 && !categoryId) {
      setCategoryId(categories[0].id);
      setSeverity(categories[0].default_severity || 'medium');
    }
  }, [categories, categoryId]);

  // Set default branch when branches load
  React.useEffect(() => {
    if (branches.length > 0 && !branchId) {
      setBranchId(branches[0].id);
      setTimeOfEvent(isoToZonedDateTimeLocal(new Date(), extractBranchTimeZone(branches[0])));
    }
  }, [branches, branchId]);

  const handleCategoryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const catId = e.target.value;
    setCategoryId(catId);
    const cat = categories.find((c) => c.id === catId);
    if (cat?.default_severity) {
      setSeverity(cat.default_severity);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    const selected = Array.from(e.target.files);

    if (files.length + selected.length > 10) {
      setError('You can attach a maximum of 10 files per incident report.');
      return;
    }

    // Validate size and format (JPG, PNG, MP4, max 10MB)
    const validFiles: File[] = [];
    for (const file of selected) {
      if (file.size > 10 * 1024 * 1024) {
        setError(`File "${file.name}" exceeds the 10 MB size limit.`);
        return;
      }
      const ext = file.name.split('.').pop()?.toLowerCase();
      if (!['jpg', 'jpeg', 'png', 'mp4'].includes(ext || '')) {
        setError(`File "${file.name}" is not supported. Only JPG, PNG, and MP4 are permitted.`);
        return;
      }
      validFiles.push(file);
    }

    setError(null);
    setFiles((prev) => [...prev, ...validFiles]);
  };

  const handleRemoveFile = (index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Incident title is required.');
      return;
    }
    if (!categoryId) {
      setError('Incident category is required.');
      return;
    }
    if (!locationName.trim()) {
      setError('Incident location name is required.');
      return;
    }
    if (!description.trim()) {
      setError('Detailed description of the incident is required.');
      return;
    }
    if (!actionsTaken.trim()) {
      setError('Actions taken by the security personnel are required.');
      return;
    }

    const formData = new FormData();
    formData.append('title', title.trim());
    formData.append('category_id', categoryId);
    if (branchId) formData.append('branch_id', branchId);
    formData.append('severity', severity);
    formData.append('location_name', locationName.trim());
    if (lat) formData.append('lat', lat);
    if (lng) formData.append('lng', lng);
    const isoTime = zonedDateTimeLocalToIso(timeOfEvent, selectedBranchTz);
    if (!isoTime) {
      setError('Please enter a valid time of event.');
      return;
    }
    formData.append('time_of_event', isoTime);
    formData.append('description', description.trim());
    formData.append('actions_taken', actionsTaken.trim());
    if (witnesses.trim()) formData.append('witnesses', witnesses.trim());
    formData.append('status', status);

    files.forEach((file) => {
      formData.append('files', file);
    });

    try {
      await onSubmit(formData);
      resetForm();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to submit incident report');
    }
  };

  const resetForm = () => {
    setTitle('');
    setLocationName('');
    setLat('');
    setLng('');
    setDescription('');
    setActionsTaken('');
    setWitnesses('');
    setFiles([]);
    setStatus('submitted');
    setError(null);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        resetForm();
        onClose();
      }}
      title="Create Incident Report"
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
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

        {/* Title */}
        <div>
          <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px', color: 'var(--color-text)' }}>
            Incident Title *
          </label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Unauthorised entry attempt at perimeter fence"
            style={{
              width: '100%',
              padding: '8px 12px',
              backgroundColor: 'var(--color-input-bg)',
              border: '1px solid var(--color-border)',
              borderRadius: '6px',
              color: 'var(--color-text)',
              fontSize: '0.88rem',
              boxSizing: 'border-box',
            }}
          />
        </div>

        {/* Category & Severity */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px', color: 'var(--color-text)' }}>
              Category *
            </label>
            <select
              value={categoryId}
              onChange={handleCategoryChange}
              style={{
                width: '100%',
                padding: '8px 12px',
                backgroundColor: 'var(--color-input-bg)',
                border: '1px solid var(--color-border)',
                borderRadius: '6px',
                color: 'var(--color-text)',
                fontSize: '0.88rem',
                boxSizing: 'border-box',
              }}
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px', color: 'var(--color-text)' }}>
              Severity *
            </label>
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value as IncidentSeverity)}
              style={{
                width: '100%',
                padding: '8px 12px',
                backgroundColor: 'var(--color-input-bg)',
                border: '1px solid var(--color-border)',
                borderRadius: '6px',
                color: 'var(--color-text)',
                fontSize: '0.88rem',
                boxSizing: 'border-box',
              }}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </div>
        </div>

        {/* Branch & Time of Event */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px', color: 'var(--color-text)' }}>
              Branch Assignment
            </label>
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 12px',
                backgroundColor: 'var(--color-input-bg)',
                border: '1px solid var(--color-border)',
                borderRadius: '6px',
                color: 'var(--color-text)',
                fontSize: '0.88rem',
                boxSizing: 'border-box',
              }}
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px', color: 'var(--color-text)' }}>
              Time of Event *
            </label>
            <input
              type="datetime-local"
              required
              value={timeOfEvent}
              onChange={(e) => setTimeOfEvent(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 12px',
                backgroundColor: 'var(--color-input-bg)',
                border: '1px solid var(--color-border)',
                borderRadius: '6px',
                color: 'var(--color-text)',
                fontSize: '0.88rem',
                boxSizing: 'border-box',
              }}
            />
            {selectedBranch && (
              <div style={{ marginTop: '4px', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                Times are in {formatZoneDisplay(selectedBranchTz)}
              </div>
            )}
          </div>
        </div>

        {/* Location & GPS */}
        <div>
          <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px', color: 'var(--color-text)' }}>
            Location Name / Zone *
          </label>
          <input
            type="text"
            required
            value={locationName}
            onChange={(e) => setLocationName(e.target.value)}
            placeholder="e.g. Loading Dock B, North Perimeter Gate"
            style={{
              width: '100%',
              padding: '8px 12px',
              backgroundColor: 'var(--color-input-bg)',
              border: '1px solid var(--color-border)',
              borderRadius: '6px',
              color: 'var(--color-text)',
              fontSize: '0.88rem',
              boxSizing: 'border-box',
            }}
          />
        </div>

        {/* Lat / Lng Optional */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
              Latitude (Optional)
            </label>
            <input
              type="number"
              step="any"
              value={lat}
              onChange={(e) => setLat(e.target.value)}
              placeholder="e.g. 51.5074"
              style={{
                width: '100%',
                padding: '8px 12px',
                backgroundColor: 'var(--color-input-bg)',
                border: '1px solid var(--color-border)',
                borderRadius: '6px',
                color: 'var(--color-text)',
                fontSize: '0.85rem',
                boxSizing: 'border-box',
              }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
              Longitude (Optional)
            </label>
            <input
              type="number"
              step="any"
              value={lng}
              onChange={(e) => setLng(e.target.value)}
              placeholder="e.g. -0.1278"
              style={{
                width: '100%',
                padding: '8px 12px',
                backgroundColor: 'var(--color-input-bg)',
                border: '1px solid var(--color-border)',
                borderRadius: '6px',
                color: 'var(--color-text)',
                fontSize: '0.85rem',
                boxSizing: 'border-box',
              }}
            />
          </div>
        </div>

        {/* Description */}
        <div>
          <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px', color: 'var(--color-text)' }}>
            Description of Incident *
          </label>
          <textarea
            required
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Comprehensive description of what transpired..."
            style={{
              width: '100%',
              padding: '8px 12px',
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

        {/* Actions Taken */}
        <div>
          <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px', color: 'var(--color-text)' }}>
            Actions Taken *
          </label>
          <textarea
            required
            rows={2}
            value={actionsTaken}
            onChange={(e) => setActionsTaken(e.target.value)}
            placeholder="Immediate actions taken on scene (e.g. perimeter secured, suspect escorted off-site)..."
            style={{
              width: '100%',
              padding: '8px 12px',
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

        {/* Witnesses */}
        <div>
          <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px', color: 'var(--color-text)' }}>
            Witnesses (Optional)
          </label>
          <input
            type="text"
            value={witnesses}
            onChange={(e) => setWitnesses(e.target.value)}
            placeholder="Names, contact details, or statements of any witnesses..."
            style={{
              width: '100%',
              padding: '8px 12px',
              backgroundColor: 'var(--color-input-bg)',
              border: '1px solid var(--color-border)',
              borderRadius: '6px',
              color: 'var(--color-text)',
              fontSize: '0.88rem',
              boxSizing: 'border-box',
            }}
          />
        </div>

        {/* Photos & Videos Upload */}
        <div>
          <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px', color: 'var(--color-text)' }}>
            Photo & Video Evidence (JPG, PNG, MP4 up to 10 MB, max 10 files)
          </label>
          <div
            style={{
              border: '2px dashed var(--color-border)',
              borderRadius: '8px',
              padding: '16px',
              textAlign: 'center',
              backgroundColor: 'var(--color-bg-darker)',
              cursor: 'pointer',
              position: 'relative',
            }}
          >
            <input
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.mp4,image/jpeg,image/png,video/mp4"
              onChange={handleFileChange}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                opacity: 0,
                cursor: 'pointer',
                width: '100%',
              }}
            />
            <Upload size={24} color="var(--color-text-muted)" style={{ marginBottom: '6px' }} />
            <div style={{ fontSize: '0.85rem', color: 'var(--color-text)' }}>
              Click or drag files here to attach evidence
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', marginTop: '4px' }}>
              Supported: JPG, PNG, MP4 (Max 10 MB per file, max 10 files)
            </div>
          </div>

          {/* Attached Files List */}
          {files.length > 0 && (
            <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {files.map((file, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 10px',
                    backgroundColor: 'var(--color-surface)',
                    border: '1px solid var(--color-border)',
                    borderRadius: '4px',
                    fontSize: '0.82rem',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden' }}>
                    {file.type.startsWith('video') ? (
                      <Video size={16} color="var(--color-primary)" />
                    ) : (
                      <ImageIcon size={16} color="var(--color-primary)" />
                    )}
                    <span style={{ color: 'var(--color-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {file.name}
                    </span>
                    <span style={{ color: 'var(--color-text-muted)', fontSize: '0.75rem' }}>
                      ({(file.size / (1024 * 1024)).toFixed(2)} MB)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveFile(idx)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--color-text-muted)',
                      cursor: 'pointer',
                      padding: '2px',
                    }}
                  >
                    <X size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Initial Status Selection */}
        <div>
          <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px', color: 'var(--color-text)' }}>
            Submission Status
          </label>
          <div style={{ display: 'flex', gap: '16px' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem', cursor: 'pointer' }}>
              <input
                type="radio"
                name="status"
                value="submitted"
                checked={status === 'submitted'}
                onChange={() => setStatus('submitted')}
              />
              <span>Submit for Manager Review</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem', cursor: 'pointer' }}>
              <input
                type="radio"
                name="status"
                value="draft"
                checked={status === 'draft'}
                onChange={() => setStatus('draft')}
              />
              <span>Save as Draft</span>
            </label>
          </div>
        </div>

        {/* Footer Actions */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '12px' }}>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              resetForm();
              onClose();
            }}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={isSubmitting}>
            {isSubmitting ? 'Creating...' : status === 'draft' ? 'Save Draft' : 'Submit Incident Report'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
