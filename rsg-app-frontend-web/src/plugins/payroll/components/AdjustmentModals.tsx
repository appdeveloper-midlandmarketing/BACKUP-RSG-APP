import React, { useEffect, useState } from 'react';
import { AlertTriangle, Lock, RotateCcw } from 'lucide-react';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';
import { ErrorBanner } from '../../../components/common/ErrorBanner';
import { createRequestId, payrollApi } from '../api';
import {
  formatMoneyPence,
  formatPeriodRange,
  formatShortDayDate,
  getAdjustmentTypeLabel,
  signedPoundsToPence,
} from '../utils';
import type { PayrollAdjustmentRecord, PayrollAdjustmentType, PayrollPeriod } from '../types';

interface AddAdjustmentModalProps {
  isOpen: boolean;
  period: PayrollPeriod | null;
  employees: Array<{ id: string; name: string }>;
  defaultUserId?: string;
  defaultWorkDate?: string;
  defaultType?: PayrollAdjustmentType;
  defaultReason?: string;
  onClose: () => void;
  onCreated: (adj: PayrollAdjustmentRecord) => void;
}

export const AddAdjustmentModal: React.FC<AddAdjustmentModalProps> = ({
  isOpen,
  period,
  employees,
  defaultUserId,
  defaultWorkDate,
  defaultType = 'BONUS',
  defaultReason = '',
  onClose,
  onCreated,
}) => {
  const [userId, setUserId] = useState(defaultUserId || '');
  const [type, setType] = useState<PayrollAdjustmentType>(defaultType);
  const [workDate, setWorkDate] = useState(defaultWorkDate || period?.start_date || '');
  const [poundsStr, setPoundsStr] = useState('');
  const [minutesStr, setMinutesStr] = useState('');
  const [reason, setReason] = useState(defaultReason);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setUserId(defaultUserId || employees[0]?.id || '');
    setType(defaultType);
    setWorkDate(defaultWorkDate || period?.start_date || '');
    setPoundsStr('');
    setMinutesStr('');
    setReason(defaultReason);
  }, [isOpen, defaultUserId, defaultWorkDate, defaultType, defaultReason, period?.start_date, employees]);

  if (!isOpen) return null;

  const isLockedOrApproved = period?.status === 'LOCKED' || period?.status === 'APPROVED';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!userId) {
      setError('Please select a guard.');
      return;
    }
    if (reason.trim().length < 2) {
      setError('Reason is required (minimum 2 characters).');
      return;
    }

    const parsedAmount = poundsStr.trim() ? signedPoundsToPence(poundsStr) : null;
    if (poundsStr.trim() && parsedAmount === null) {
      setError('Amount must be a valid pounds value with up to 2 decimal places (e.g. 25.00).');
      return;
    }

    const parsedMinutes = minutesStr.trim() ? Number(minutesStr.trim()) : null;
    if (minutesStr.trim() && (!Number.isInteger(parsedMinutes) || Number.isNaN(parsedMinutes))) {
      setError('Minutes must be a whole integer.');
      return;
    }

    if (parsedAmount === null && parsedMinutes === null) {
      setError('Provide at least an amount (£) or minutes.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await payrollApi.createAdjustment({
        request_id: createRequestId('adj'),
        period_id: period?.id,
        user_id: userId,
        work_date: workDate || undefined,
        type,
        amount_pence: parsedAmount,
        minutes: parsedMinutes,
        reason: reason.trim(),
      });
      onCreated(created);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to create payroll adjustment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Add Payroll Adjustment"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSubmit} isLoading={submitting} disabled={submitting}>
            Save Adjustment
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <ErrorBanner message={error} onDismiss={() => setError(null)} />

        {isLockedOrApproved && period && (
          <div className="pr-banner pr-banner--warning">
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
              <Lock size={16} style={{ flexShrink: 0, marginTop: '2px', color: 'var(--color-warning)' }} />
              <div>
                <strong>Week is {period.status === 'LOCKED' ? 'locked' : 'approved'}.</strong>{' '}
                This adjustment cannot alter {formatPeriodRange(period.start_date, period.end_date)} and will automatically be placed in the <strong>next open pay period</strong>.
              </div>
            </div>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '13px', fontWeight: 600 }}>Guard *</label>
            <select
              className="pr-select"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              disabled={submitting || Boolean(defaultUserId)}
            >
              <option value="">Select guard...</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '13px', fontWeight: 600 }}>Adjustment type *</label>
            <select
              className="pr-select"
              value={type}
              onChange={(e) => setType(e.target.value as PayrollAdjustmentType)}
              disabled={submitting}
            >
              <option value="BONUS">Bonus (+)</option>
              <option value="DEDUCTION">Deduction (-)</option>
              <option value="TIME_CORRECTION">Time correction</option>
              <option value="PREVIOUS_PERIOD_CORRECTION">Correction of a previous period</option>
              <option value="ADVANCE_REPAYMENT">Advance repayment (-)</option>
            </select>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '13px', fontWeight: 600 }}>Work date</label>
            <input
              type="date"
              className="pr-input"
              value={workDate}
              onChange={(e) => setWorkDate(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '13px', fontWeight: 600 }}>Amount (£)</label>
            <input
              type="text"
              inputMode="decimal"
              className="pr-input"
              placeholder={type === 'DEDUCTION' ? '15.00' : '25.00'}
              value={poundsStr}
              onChange={(e) => setPoundsStr(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '13px', fontWeight: 600 }}>Minutes (optional)</label>
            <input
              type="number"
              step={1}
              className="pr-input"
              placeholder="e.g. 60"
              value={minutesStr}
              onChange={(e) => setMinutesStr(e.target.value)}
              disabled={submitting}
            />
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label style={{ fontSize: '13px', fontWeight: 600 }}>Reason *</label>
          <textarea
            className="pr-textarea"
            placeholder="Mandatory audit reason for this adjustment..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={submitting}
          />
        </div>

        <div style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
          Adjustments are immutable and can never be deleted. Mistakes are corrected by creating a linked reversal entry.
        </div>
      </form>
    </Modal>
  );
};

interface ReverseAdjustmentModalProps {
  adjustment: PayrollAdjustmentRecord | null;
  periodStatus?: string;
  onClose: () => void;
  onReversed: (rev: PayrollAdjustmentRecord) => void;
}

export const ReverseAdjustmentModal: React.FC<ReverseAdjustmentModalProps> = ({
  adjustment,
  periodStatus,
  onClose,
  onReversed,
}) => {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (adjustment) {
      setReason('');
      setError(null);
    }
  }, [adjustment]);

  if (!adjustment) return null;

  const isLocked = periodStatus === 'LOCKED' || periodStatus === 'APPROVED';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (reason.trim().length < 2) {
      setError('A reason is required to reverse an adjustment.');
      return;
    }
    setSubmitting(true);
    try {
      const rev = await payrollApi.reverseAdjustment(adjustment.id, {
        request_id: createRequestId('rev-adj'),
        reason: reason.trim(),
      });
      onReversed(rev);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to reverse adjustment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(adjustment)}
      onClose={onClose}
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
          <RotateCcw size={18} style={{ color: 'var(--color-danger)' }} />
          Reverse Adjustment
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button variant="danger" onClick={handleSubmit} isLoading={submitting} disabled={submitting}>
            Create Reversal Entry
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <ErrorBanner message={error} onDismiss={() => setError(null)} />

        {isLocked && (
          <div className="pr-banner pr-banner--warning">
            <AlertTriangle size={16} style={{ color: 'var(--color-warning)', flexShrink: 0 }} />
            <span>
              Because this week is {periodStatus?.toLowerCase()}, the opposite reversal entry will be placed in the <strong>next open period</strong>.
            </span>
          </div>
        )}

        <div className="pr-section-box">
          <div style={{ fontSize: '13px', fontWeight: 700 }}>
            Original: {getAdjustmentTypeLabel(adjustment.type)} • {adjustment.user_name || adjustment.user_id}
          </div>
          <div style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
            Date: {formatShortDayDate(adjustment.work_date, true)} • Amount:{' '}
            <strong>{formatMoneyPence(adjustment.amount_pence)}</strong>
            {adjustment.minutes !== null ? ` • Minutes: ${adjustment.minutes}m` : ''}
          </div>
          <div style={{ fontSize: '12.5px', color: 'var(--color-text-dim)' }}>
            Reason: {adjustment.reason}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label style={{ fontSize: '13px', fontWeight: 600 }}>Reversal reason *</label>
          <textarea
            className="pr-textarea"
            placeholder="Why is this adjustment being reversed?"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={submitting}
          />
        </div>
      </form>
    </Modal>
  );
};
