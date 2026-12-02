import React, { useState, useEffect } from 'react';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';
import { Upload, X, AlertCircle, AlertTriangle } from 'lucide-react';
import type { LeaveType, ClashingShiftInfo, AvailableGuard, ShiftReplacementInput } from '../types';
import { leaveApi } from '../api';

interface GuardOption {
  id: string;
  name: string;
  email: string;
  branch_id?: string | null;
}

interface AddLeaveModalProps {
  isOpen: boolean;
  onClose: () => void;
  leaveTypes: LeaveType[];
  guards: GuardOption[];
  selectedBranchId?: string;
  onSubmit: (formData: FormData) => Promise<void>;
  isSubmitting?: boolean;
}

export const AddLeaveModal: React.FC<AddLeaveModalProps> = ({
  isOpen,
  onClose,
  leaveTypes,
  guards,
  selectedBranchId,
  onSubmit,
  isSubmitting = false,
}) => {
  const [userId, setUserId] = useState('');
  const [leaveTypeId, setLeaveTypeId] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(new Date().toISOString().slice(0, 10));
  const [isHalfDay, setIsHalfDay] = useState(false);
  const [halfDayPeriod, setHalfDayPeriod] = useState<'morning' | 'afternoon'>('morning');
  const [reason, setReason] = useState('');
  const [managerNote, setManagerNote] = useState('');
  const [preApproved, setPreApproved] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [clashingShifts, setClashingShifts] = useState<ClashingShiftInfo[]>([]);
  const [availableByDate, setAvailableByDate] = useState<Record<string, AvailableGuard[]>>({});
  const [loadingClashes, setLoadingClashes] = useState(false);
  const [selectedReplacements, setSelectedReplacements] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isOpen || !userId || !startDate || !endDate || startDate > endDate) {
      setClashingShifts([]);
      setAvailableByDate({});
      setSelectedReplacements({});
      return;
    }

    let cancelled = false;
    setLoadingClashes(true);
    setSelectedReplacements({});

    leaveApi
      .checkClashes({ user_id: userId, start_date: startDate, end_date: endDate })
      .then(async (clashes) => {
        if (cancelled) return;
        setClashingShifts(clashes || []);
        if (!clashes || clashes.length === 0) {
          setAvailableByDate({});
          setLoadingClashes(false);
          return;
        }
        const uniqueDates = Array.from(new Set(clashes.map((c) => c.date)));
        const entries = await Promise.all(
          uniqueDates.map(async (d) => {
            try {
              const list = await leaveApi.getAvailableGuards({
                date: d,
                branch_id: selectedBranchId || undefined,
                exclude_user_id: userId,
              });
              return [d, list] as const;
            } catch {
              return [d, []] as const;
            }
          })
        );
        if (cancelled) return;
        const map: Record<string, AvailableGuard[]> = {};
        for (const [d, list] of entries) {
          map[d] = list as AvailableGuard[];
        }
        setAvailableByDate(map);
        setLoadingClashes(false);
      })
      .catch(() => {
        if (!cancelled) {
          setClashingShifts([]);
          setLoadingClashes(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, userId, startDate, endDate, selectedBranchId]);

  const filteredGuards = selectedBranchId
    ? guards.filter((g) => !g.branch_id || g.branch_id === selectedBranchId)
    : guards;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const selected = e.target.files[0];
    const ext = selected.name.toLowerCase();
    if (!ext.endsWith('.jpg') && !ext.endsWith('.jpeg') && !ext.endsWith('.png') && !ext.endsWith('.pdf')) {
      setError(`File "${selected.name}" is not supported. Only JPG, PNG, and PDF files are allowed.`);
      return;
    }
    if (selected.size > 5 * 1024 * 1024) {
      setError(`File "${selected.name}" exceeds 5 MB.`);
      return;
    }
    setError(null);
    setFile(selected);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) {
      setError('Please select an employee.');
      return;
    }
    if (!leaveTypeId) {
      setError('Please select a leave type.');
      return;
    }
    if (!startDate || !endDate) {
      setError('Start date and end date are required.');
      return;
    }
    if (startDate > endDate) {
      setError('Start date cannot be after end date.');
      return;
    }
    if (isHalfDay && startDate !== endDate) {
      setError('Half day leave must be for a single date.');
      return;
    }

    try {
      setError(null);
      const fd = new FormData();
      fd.append('user_id', userId);
      fd.append('leave_type_id', leaveTypeId);
      fd.append('start_date', startDate);
      fd.append('end_date', endDate);
      fd.append('is_half_day', String(isHalfDay));
      if (isHalfDay) {
        fd.append('half_day_period', halfDayPeriod);
      }
      if (reason.trim()) fd.append('reason', reason.trim());
      if (managerNote.trim()) fd.append('manager_note', managerNote.trim());
      fd.append('pre_approved', String(preApproved));
      if (file) {
        fd.append('file', file);
      }
      if (preApproved && clashingShifts.length > 0) {
        const replacements: ShiftReplacementInput[] = [];
        for (const c of clashingShifts) {
          const key = `${c.assignment_id}::${c.date}`;
          const repUserId = selectedReplacements[key];
          if (repUserId) {
            replacements.push({
              assignment_id: c.assignment_id,
              shift_id: c.shift_id,
              date: c.date,
              replacement_user_id: repUserId,
            });
          }
        }
        if (replacements.length > 0) {
          fd.append('replacements', JSON.stringify(replacements));
        }
      }

      await onSubmit(fd);
      onClose();
      // Reset
      setReason('');
      setManagerNote('');
      setFile(null);
      setSelectedReplacements({});
    } catch (err: any) {
      setError(err.message || 'Failed to create leave request');
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Add Leave for Guard (Manager Direct)" maxWidth="600px">
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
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

        {/* Guard Selector */}
        <div>
          <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
            Guard / Employee <span style={{ color: 'var(--color-primary)' }}>*</span>
          </label>
          <select
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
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
          >
            <option value="">-- Select Guard --</option>
            {filteredGuards.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.email})
              </option>
            ))}
          </select>
        </div>

        {/* Leave Type */}
        <div>
          <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
            Leave Type <span style={{ color: 'var(--color-primary)' }}>*</span>
          </label>
          <select
            value={leaveTypeId}
            onChange={(e) => setLeaveTypeId(e.target.value)}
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
          >
            <option value="">-- Select Leave Type --</option>
            {leaveTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label} ({t.name}) - Notice: {t.minimum_notice_days}d
              </option>
            ))}
          </select>
        </div>

        {/* Date Ranges */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <div>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
              Start Date <span style={{ color: 'var(--color-primary)' }}>*</span>
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (isHalfDay) setEndDate(e.target.value);
              }}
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
              End Date <span style={{ color: 'var(--color-primary)' }}>*</span>
            </label>
            <input
              type="date"
              value={endDate}
              disabled={isHalfDay}
              onChange={(e) => setEndDate(e.target.value)}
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
                opacity: isHalfDay ? 0.6 : 1,
              }}
            />
          </div>
        </div>

        {/* Half Day Option */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '14px' }}>
            <input
              type="checkbox"
              checked={isHalfDay}
              onChange={(e) => {
                setIsHalfDay(e.target.checked);
                if (e.target.checked) setEndDate(startDate);
              }}
            />
            Half Day Only (0.5 days)
          </label>
          {isHalfDay && (
            <select
              value={halfDayPeriod}
              onChange={(e: any) => setHalfDayPeriod(e.target.value)}
              style={{
                padding: '4px 10px',
                backgroundColor: 'var(--color-input-bg)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                fontSize: '13px',
              }}
            >
              <option value="morning">Morning</option>
              <option value="afternoon">Afternoon</option>
            </select>
          )}
        </div>

        {/* Pre-approve & Clashing Shift Replacements */}
        <div>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '14px', marginBottom: '8px' }}>
            <input
              type="checkbox"
              checked={preApproved}
              onChange={(e) => setPreApproved(e.target.checked)}
            />
            Approve immediately (deducts balance & removes clashing shifts)
          </label>

          {loadingClashes && userId && (
            <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginTop: '4px' }}>
              Checking guard&apos;s scheduled shifts...
            </div>
          )}

          {!loadingClashes && preApproved && clashingShifts.length > 0 && (
            <div
              style={{
                backgroundColor: 'rgba(245, 158, 11, 0.12)',
                border: '1px solid rgba(245, 158, 11, 0.4)',
                borderRadius: 'var(--radius-md)',
                padding: '12px',
                marginTop: '8px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#fbbf24', fontWeight: 600, fontSize: '13px', marginBottom: '6px' }}>
                <AlertTriangle size={16} />
                <span>{clashingShifts.length} Clashing Shift(s) — Assign Replacement Guard</span>
              </div>
              <p style={{ fontSize: '12px', color: 'var(--color-text-muted)', margin: '0 0 8px' }}>
                Only guards with no shifts on that date are shown. Unassigned shifts will raise an uncovered shift alert.
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {clashingShifts.map((c, idx) => {
                  const key = `${c.assignment_id}::${c.date}`;
                  const selectedGuardId = selectedReplacements[key] || '';
                  const usedOnSameDate = new Set(
                    Object.entries(selectedReplacements)
                      .filter(([k, v]) => k !== key && k.endsWith(`::${c.date}`) && v)
                      .map(([, v]) => v)
                  );
                  const availableGuards = (availableByDate[c.date] || []).filter(
                    (g) => !usedOnSameDate.has(g.id)
                  );
                  return (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '5px',
                        padding: '8px 10px',
                        backgroundColor: 'rgba(0, 0, 0, 0.25)',
                        borderRadius: 'var(--radius-sm)',
                        fontSize: '12px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontWeight: 600 }}>{c.shift_name}</span>
                        <span style={{ color: 'var(--color-text-muted)' }}>{c.date}</span>
                        <span style={{ color: 'var(--color-text-dim)' }}>
                          {c.start_time} - {c.end_time}
                        </span>
                      </div>
                      <select
                        value={selectedGuardId}
                        onChange={(e) =>
                          setSelectedReplacements((prev) => ({
                            ...prev,
                            [key]: e.target.value,
                          }))
                        }
                        style={{
                          width: '100%',
                          padding: '6px 8px',
                          backgroundColor: 'var(--color-input-bg)',
                          color: 'var(--color-text)',
                          border: '1px solid var(--color-border)',
                          borderRadius: 'var(--radius-sm)',
                          fontSize: '12px',
                          outline: 'none',
                        }}
                      >
                        <option value="">
                          {availableGuards.length === 0
                            ? '-- No free guards available (leave uncovered) --'
                            : '-- Leave uncovered / Select free guard --'}
                        </option>
                        {availableGuards.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name} ({g.email})
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
            Reason (Optional)
          </label>
          <input
            type="text"
            placeholder="e.g. Guard called in sick with flu"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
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
            Manager Note
          </label>
          <textarea
            rows={2}
            placeholder="Internal managerial note"
            value={managerNote}
            onChange={(e) => setManagerNote(e.target.value)}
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

        {/* Attachment Upload */}
        <div>
          <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
            Supporting Document (Optional JPG, PNG, PDF up to 5MB)
          </label>
          <div
            style={{
              border: '1px dashed var(--color-border)',
              borderRadius: 'var(--radius-md)',
              padding: '14px',
              textAlign: 'center',
              backgroundColor: 'var(--color-input-bg)',
            }}
          >
            {file ? (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                <span style={{ fontSize: '13px' }}>{file.name}</span>
                <button
                  type="button"
                  onClick={() => setFile(null)}
                  style={{ background: 'none', border: 'none', color: 'var(--color-danger)', cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>
            ) : (
              <label style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                <Upload size={20} color="var(--color-text-muted)" />
                <span style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>Click to upload attachment</span>
                <input type="file" accept=".jpg,.jpeg,.png,.pdf" onChange={handleFileChange} style={{ display: 'none' }} />
              </label>
            )}
          </div>
        </div>

        {/* Buttons */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
          <Button variant="outline" type="button" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Submitting...' : 'Record Leave'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
