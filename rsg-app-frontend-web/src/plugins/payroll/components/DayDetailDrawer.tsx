import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Clock,
  HelpCircle,
  MessageSquareWarning,
  Plus,
  X,
} from 'lucide-react';
import { api } from '../../../api/client';
import { Button } from '../../../components/common/Button';
import { SkeletonBox } from './PayrollSkeleton';
import {
  formatMinutesAsHours,
  formatMoneyPence,
  formatShortDayDate,
  getDayStatusBadgeClass,
  getDayStatusLabel,
  getExceptionLabel,
  getTicketCategoryLabel,
  getTicketStatusBadgeClass,
  getTicketStatusLabel,
  isPeriodApprovedFrozen,
} from '../utils';
import {
  extractBranchTimeZone,
  formatDateTimeInZone,
  formatUtcTooltip,
} from '../../../utils/timezone';
import type {
  PayrollDailyPayRecord,
  PayrollExceptionRecord,
  PayrollPeriod,
  PayrollStoredLine,
  PayrollTicket,
} from '../types';

interface DayDetailDrawerProps {
  isOpen: boolean;
  period: PayrollPeriod;
  userId: string;
  userName: string;
  workDate: string;
  currency: string;
  dailyRecord: PayrollDailyPayRecord | null;
  runLines: PayrollStoredLine[];
  exceptions: PayrollExceptionRecord[];
  tickets: PayrollTicket[];
  onClose: () => void;
  onResolveException: (ex: PayrollExceptionRecord) => void;
  onAddAdjustment: (userId: string, workDate: string) => void;
}

function addDaysYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

export const DayDetailDrawer: React.FC<DayDetailDrawerProps> = ({
  isOpen,
  period,
  userId,
  userName,
  workDate,
  currency,
  dailyRecord,
  runLines,
  exceptions,
  tickets,
  onClose,
  onResolveException,
  onAddAdjustment,
}) => {
  const [attendances, setAttendances] = useState<any[]>([]);
  const [attLoading, setAttLoading] = useState(false);

  const isLocked = isPeriodApprovedFrozen(period.status);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !userId || !workDate) return;
    let active = true;
    setAttLoading(true);
    api
      .getAttendance({
        user_id: userId,
        start_date: addDaysYmd(workDate, -1),
        end_date: addDaysYmd(workDate, 1),
        limit: 50,
      })
      .then((res: any) => {
        if (!active) return;
        const items: any[] = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
        const linkedIds = new Set<string>();
        for (const l of runLines) if (l.attendance_id) linkedIds.add(l.attendance_id);
        for (const ex of exceptions) if (ex.attendance_id) linkedIds.add(ex.attendance_id);
        for (const dl of dailyRecord?.lines || []) if (dl.attendance_id) linkedIds.add(dl.attendance_id);

        const matched =
          linkedIds.size > 0
            ? items.filter((a) => linkedIds.has(a.id))
            : items.filter((a) => {
                const ref = String(a.check_in_at || a.device_time || '').slice(0, 10);
                return ref === workDate;
              });
        setAttendances(matched);
      })
      .catch(() => {
        if (active) setAttendances([]);
      })
      .finally(() => {
        if (active) setAttLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, userId, workDate, runLines, exceptions, dailyRecord]);

  if (!isOpen) return null;

  const lines =
    runLines.length > 0
      ? runLines.map((l) => ({
          line_type: l.line_type,
          minutes: l.minutes,
          rate_pence: l.rate_pence,
          amount_pence: l.amount_pence,
          note: l.note,
          is_manual: l.is_manual,
        }))
      : (dailyRecord?.lines || []).map((l) => ({
          line_type: l.line_type,
          minutes: l.minutes,
          rate_pence: l.rate_pence,
          amount_pence: l.amount_pence,
          note: l.note,
          is_manual: l.is_manual,
        }));

  const status = dailyRecord?.status || (period.status === 'LOCKED' ? 'LOCKED' : period.status === 'APPROVED' ? 'APPROVED' : 'PROVISIONAL');
  const dayGrossPence = dailyRecord
    ? dailyRecord.total_gross_pence
    : lines.reduce((sum, l) => sum + Number(l.amount_pence || 0), 0);

  return (
    <div
      className="pr-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="pr-drawer">
        {/* Header */}
        <div className="pr-drawer__header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: 'var(--color-text)' }}>
                {userName}
              </h3>
              <span className={`badge ${getDayStatusBadgeClass(status)}`}>
                {getDayStatusLabel(status)}
              </span>
            </div>
            <div style={{ fontSize: '13px', color: 'var(--color-text-muted)', marginTop: '4px' }}>
              {formatShortDayDate(workDate, true)} • Day gross:{' '}
              <strong style={{ color: 'var(--color-text)' }}>
                {formatMoneyPence(dayGrossPence, currency)}
              </strong>
              {dailyRecord ? ` (${formatMinutesAsHours(dailyRecord.total_paid_minutes)})` : ''}
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close day detail"
            style={{
              color: 'var(--color-text-muted)',
              padding: '4px',
              display: 'inline-flex',
              alignItems: 'center',
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div className="pr-drawer__body">
          {/* Quick Actions */}
          {!isLocked && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<Plus size={14} />}
                onClick={() => onAddAdjustment(userId, workDate)}
                title="Add an adjustment for this guard and day"
              >
                Add adjustment
              </Button>
              {dailyRecord?.differs_from_calculation && (
                <span className="badge badge-warning">
                  Updated from earlier daily record
                </span>
              )}
            </div>
          )}

          {/* 1. Attendance Used */}
          <div className="pr-section-box">
            <h4 className="pr-section-title">
              <Clock size={15} /> Attendance used
            </h4>
            {attLoading ? (
              <SkeletonBox height="56px" />
            ) : attendances.length === 0 ? (
              <div style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
                No attendance record linked for this day (leave, absence, or manual adjustment only).
              </div>
            ) : (
              attendances.map((att) => (
                <div
                  key={att.id}
                  style={{
                    padding: '10px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-surface)',
                    border: '1px solid var(--color-border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                    fontSize: '12.5px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
                    <strong>
                      {att.shift?.name || 'Unscheduled shift'}{' '}
                      {att.shift?.branch?.name ? `• ${att.shift.branch.name}` : ''}
                    </strong>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <span className="badge badge-neutral">{att.method}</span>
                      {att.system_generated && (
                        <span className="badge badge-warning">system generated</span>
                      )}
                      {att.sync_status && att.sync_status !== 'synced' && (
                        <span className="badge badge-danger">{att.sync_status}</span>
                      )}
                    </div>
                  </div>
                  <div style={{ color: 'var(--color-text-muted)', display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
                    <span title={formatUtcTooltip(att.check_in_at)}>
                      Clock-in: <strong>{formatDateTimeInZone(att.check_in_at, extractBranchTimeZone(att))}</strong>
                    </span>
                    <span title={formatUtcTooltip(att.check_out_at)}>
                      Clock-out:{' '}
                      <strong>
                        {att.check_out_at
                          ? formatDateTimeInZone(att.check_out_at, extractBranchTimeZone(att))
                          : 'Missing'}
                      </strong>
                    </span>
                  </div>
                  {att.notes && (
                    <div style={{ color: 'var(--color-text-dim)' }}>Note: {att.notes}</div>
                  )}
                </div>
              ))
            )}
          </div>

          {/* 2. Pay Lines */}
          <div className="pr-section-box">
            <h4 className="pr-section-title">Pay lines</h4>
            {lines.length === 0 ? (
              <div style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
                No pay lines generated for this day.
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--color-border)', color: 'var(--color-text-muted)', textAlign: 'left' }}>
                      <th style={{ padding: '6px 4px' }}>Type</th>
                      <th style={{ padding: '6px 4px' }}>Time</th>
                      <th style={{ padding: '6px 4px' }}>Rate</th>
                      <th style={{ padding: '6px 4px', textAlign: 'right' }}>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l, idx) => (
                      <tr key={idx} style={{ borderBottom: '1px solid var(--color-border-light)' }}>
                        <td style={{ padding: '8px 4px' }}>
                          <div style={{ fontWeight: 600 }}>{l.line_type.replace(/_/g, ' ')}</div>
                          {l.note && (
                            <div style={{ fontSize: '11.5px', color: 'var(--color-text-dim)' }}>{l.note}</div>
                          )}
                        </td>
                        <td style={{ padding: '8px 4px', whiteSpace: 'nowrap' }}>
                          {formatMinutesAsHours(l.minutes)} ({l.minutes}m)
                        </td>
                        <td style={{ padding: '8px 4px', whiteSpace: 'nowrap' }}>
                          {l.rate_pence ? `${formatMoneyPence(l.rate_pence, currency)}/hr` : '—'}
                        </td>
                        <td style={{ padding: '8px 4px', textAlign: 'right', fontWeight: 700, whiteSpace: 'nowrap' }}>
                          {formatMoneyPence(l.amount_pence, currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 3. Why this amount */}
          <div className="pr-section-box">
            <h4 className="pr-section-title">
              <HelpCircle size={15} /> Why this amount
            </h4>
            {(!dailyRecord?.explanation || dailyRecord.explanation.length === 0) &&
            (!dailyRecord?.notes || dailyRecord.notes.length === 0) ? (
              <div style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
                No scheduled shift, attendance, leave, or adjustment recorded for this day.
              </div>
            ) : (
              <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px' }}>
                {(dailyRecord?.explanation || []).map((step, i) => (
                  <li key={`exp-${i}`} style={{ color: 'var(--color-text)' }}>
                    {step}
                  </li>
                ))}
                {(dailyRecord?.notes || []).map((note, i) => (
                  <li key={`note-${i}`} style={{ color: 'var(--color-text-muted)' }}>
                    {note}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* 4. Exceptions on this day */}
          <div className="pr-section-box">
            <h4 className="pr-section-title">
              <AlertTriangle size={15} style={{ color: 'var(--color-warning)' }} /> Exceptions ({exceptions.length})
            </h4>
            {exceptions.length === 0 ? (
              <div style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
                No exceptions on this day.
              </div>
            ) : (
              exceptions.map((ex) => (
                <div
                  key={ex.id}
                  style={{
                    padding: '10px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-surface)',
                    border: '1px solid var(--color-border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700, fontSize: '13px' }}>
                      {getExceptionLabel(ex.type)}
                    </span>
                    <span
                      className={`badge ${
                        ex.status === 'open'
                          ? 'badge-danger'
                          : ex.status === 'resolved'
                          ? 'badge-success'
                          : 'badge-neutral'
                      }`}
                    >
                      {ex.status}
                    </span>
                  </div>
                  <div style={{ fontSize: '12.5px', color: 'var(--color-text-muted)' }}>
                    {ex.message}
                  </div>
                  {ex.resolution_note && (
                    <div style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
                      Resolution: {ex.resolution_note}
                    </div>
                  )}
                  {ex.status === 'open' && !isLocked && (
                    <div>
                      <Button
                        size="sm"
                        variant="secondary"
                        title="Resolve this exception"
                        onClick={() => onResolveException(ex)}
                      >
                        Resolve
                      </Button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          {/* 5. Pay Queries about this day */}
          <div className="pr-section-box">
            <h4 className="pr-section-title">
              <MessageSquareWarning size={15} style={{ color: 'var(--color-info)' }} /> Pay queries ({tickets.length})
            </h4>
            {tickets.length === 0 ? (
              <div style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
                No pay queries raised for this day.
              </div>
            ) : (
              tickets.map((t) => (
                <div
                  key={t.id}
                  style={{
                    padding: '10px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-surface)',
                    border: '1px solid var(--color-border)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 700 }}>
                      {t.ticket_number} • {getTicketCategoryLabel(t.category)}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>{t.subject}</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span className={`badge ${getTicketStatusBadgeClass(t.status)}`}>
                      {getTicketStatusLabel(t.status)}
                    </span>
                    <Link
                      to={`/payroll/queries?ticket=${t.id}`}
                      style={{
                        fontSize: '12.5px',
                        fontWeight: 600,
                        color: 'var(--color-info)',
                        textDecoration: 'underline',
                      }}
                    >
                      Open query
                    </Link>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
