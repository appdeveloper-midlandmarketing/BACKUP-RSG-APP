import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';
import { ErrorBanner } from '../../../components/common/ErrorBanner';
import { createRequestId, payrollApi } from '../api';
import { EXCEPTION_META, formatShortDayDate, getExceptionLabel } from '../utils';
import type { PayrollExceptionRecord, PayrollExceptionResolveAction } from '../types';
import {
  extractBranchTimeZone,
  formatZoneDisplay,
  zonedDateTimeLocalToIso,
} from '../../../utils/timezone';

interface ResolveExceptionModalProps {
  exception: PayrollExceptionRecord | null;
  branchTimeZone?: string | null;
  isPeriodLocked: boolean;
  onClose: () => void;
  onResolved: () => void;
}

export const ResolveExceptionModal: React.FC<ResolveExceptionModalProps> = ({
  exception,
  branchTimeZone,
  isPeriodLocked,
  onClose,
  onResolved,
}) => {
  const [action, setAction] = useState<PayrollExceptionResolveAction>('mark_unpaid');
  const [payableDate, setPayableDate] = useState('');
  const [payableTime, setPayableTime] = useState('20:00');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!exception) return;
    setError(null);
    setReason('');
    setPayableDate(exception.work_date);
    setPayableTime('20:00');

    if (
      exception.type === 'missing_clock_out' ||
      exception.type === 'system_generated_clock_out'
    ) {
      setAction('set_payable_time');
    } else if (
      exception.type === 'outside_geofence' ||
      exception.type === 'fraud_flag' ||
      exception.type === 'pending_sync_or_unverified' ||
      exception.type === 'overlapping_attendance'
    ) {
      setAction('approve');
    } else if (
      exception.type === 'extra_time_above_limit' ||
      exception.type === 'extra_time_not_allowed'
    ) {
      setAction('approve_overtime');
    } else if (exception.type === 'absent_without_leave') {
      setAction('confirm_unpaid');
    } else {
      setAction('mark_unpaid');
    }
  }, [exception]);

  if (!exception) return null;

  const meta = EXCEPTION_META[exception.type];
  const isClockOutType =
    exception.type === 'missing_clock_out' ||
    exception.type === 'system_generated_clock_out';
  const isExtraTimeType =
    exception.type === 'extra_time_above_limit' ||
    exception.type === 'extra_time_not_allowed';
  const isIntegrityType =
    exception.type === 'outside_geofence' ||
    exception.type === 'fraud_flag' ||
    exception.type === 'pending_sync_or_unverified' ||
    exception.type === 'overlapping_attendance';
  const isAbsentType = exception.type === 'absent_without_leave';
  const isNoRateType = exception.type === 'no_pay_rate';

  const resolvedTimeZone = extractBranchTimeZone(exception, branchTimeZone || undefined);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPeriodLocked) return;
    setError(null);

    if (reason.trim().length < 2) {
      setError('Please enter a reason (at least 2 characters).');
      return;
    }

    let payableEndIso: string | null = null;
    if (action === 'set_payable_time') {
      if (!payableDate || !/^\d{2}:\d{2}$/.test(payableTime)) {
        setError('Please enter a valid payable date and end time (HH:mm).');
        return;
      }
      const converted = zonedDateTimeLocalToIso(`${payableDate}T${payableTime}`, resolvedTimeZone);
      if (!converted) {
        setError('Invalid payable end date/time.');
        return;
      }
      payableEndIso = converted;
    }

    setSubmitting(true);
    try {
      await payrollApi.resolveException(exception.id, {
        request_id: createRequestId('resolve-ex'),
        action,
        payable_end_at: payableEndIso,
        reason: reason.trim(),
        resolution_note: reason.trim(),
      });
      onResolved();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to resolve exception.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(exception)}
      onClose={onClose}
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
          <AlertTriangle size={18} style={{ color: 'var(--color-warning)' }} />
          Resolve Exception — {getExceptionLabel(exception.type)}
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={handleSubmit}
            isLoading={submitting}
            disabled={submitting || isPeriodLocked}
            title={isPeriodLocked ? 'This approved week is frozen.' : undefined}
          >
            Confirm Resolution
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <ErrorBanner message={error} onDismiss={() => setError(null)} />

        <div className="pr-section-box">
          <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-text)' }}>
            {exception.user_name || exception.user_id} • {formatShortDayDate(exception.work_date, true)}
          </div>
          <div style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
            {exception.message}
          </div>
          {meta && (
            <div style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
              <strong>Why this blocks:</strong> {meta.whyBlocks}
            </div>
          )}
          <div style={{ fontSize: '12px', color: 'var(--color-info)' }}>
            Resolving creates a payroll adjustment or status decision — the source attendance record is never edited.
          </div>
        </div>

        {isNoRateType && (
          <div className="pr-banner pr-banner--info">
            <span>
              To pay this shift, add a rate card in{' '}
              <Link
                to="/payroll/rates-and-rules"
                style={{ fontWeight: 700, textDecoration: 'underline', color: 'var(--color-info)' }}
              >
                Rates and Rules
              </Link>{' '}
              and recalculate the week, or mark this day unpaid/ignored below.
            </span>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text)' }}>
            Resolution action
          </label>
          <select
            className="pr-select"
            value={action}
            onChange={(e) => setAction(e.target.value as PayrollExceptionResolveAction)}
            disabled={submitting || isPeriodLocked}
          >
            {isClockOutType && (
              <>
                <option value="set_payable_time">
                  Enter payable end time (creates Time Correction adjustment)
                </option>
                <option value="mark_unpaid">Mark unpaid (pay £0.00)</option>
                <option value="ignore">Ignore exception</option>
              </>
            )}
            {isIntegrityType && (
              <>
                <option value="approve">Approve attendance for pay</option>
                <option value="mark_unpaid">Mark unpaid (pay £0.00)</option>
                <option value="ignore">Ignore exception</option>
              </>
            )}
            {isExtraTimeType && (
              <>
                <option value="approve_overtime">
                  Approve extra time as overtime (creates adjustment)
                </option>
                <option value="ignore">Ignore extra time (do not pay)</option>
              </>
            )}
            {isAbsentType && (
              <>
                <option value="confirm_unpaid">Confirm unpaid absence (£0.00)</option>
                <option value="ignore">Ignore exception</option>
              </>
            )}
            {isNoRateType && (
              <>
                <option value="mark_unpaid">Mark unpaid (£0.00)</option>
                <option value="ignore">Ignore exception</option>
              </>
            )}
          </select>
        </div>

        {action === 'set_payable_time' && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text)' }}>
                Payable end date
              </label>
              <input
                type="date"
                className="pr-input"
                value={payableDate}
                onChange={(e) => setPayableDate(e.target.value)}
                disabled={submitting}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <Clock size={14} /> Payable end time (branch time)
                </span>
              </label>
              <input
                type="time"
                className="pr-input"
                value={payableTime}
                onChange={(e) => setPayableTime(e.target.value)}
                disabled={submitting}
              />
              <span style={{ fontSize: '11.5px', color: 'var(--color-text-muted)' }}>
                Times are in {formatZoneDisplay(resolvedTimeZone)}
              </span>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text)' }}>
            Reason / resolution note *
          </label>
          <textarea
            className="pr-textarea"
            placeholder="Explain why this resolution was chosen (saved to audit trail)..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={submitting || isPeriodLocked}
          />
        </div>

        {action === 'set_payable_time' && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              fontSize: '12.5px',
              color: 'var(--color-success)',
            }}
          >
            <CheckCircle2 size={15} />
            <span>After resolving, recalculate the week to include the new payable time.</span>
          </div>
        )}
      </form>
    </Modal>
  );
};
