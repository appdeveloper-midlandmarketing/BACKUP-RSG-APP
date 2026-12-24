import React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  HeartPulse,
  CheckCircle2,
  AlertTriangle,
  Clock,
  MapPin,
  FileCheck,
} from 'lucide-react';
import { welfareApi } from '../api';
import {
  extractBranchTimeZone,
  formatDateInZone,
  formatTimeInZone,
  formatUtcTooltip,
} from '../../../utils/timezone';

interface AttendanceWelfareRowProps {
  attendanceId: string;
  shiftName?: string;
}

export const AttendanceWelfareRow: React.FC<AttendanceWelfareRowProps> = ({
  attendanceId,
  shiftName,
}) => {
  const { data: checks, isLoading, error } = useQuery({
    queryKey: ['attendanceWelfareChecks', attendanceId],
    queryFn: () => welfareApi.getAttendanceWelfareChecks(attendanceId),
  });

  return (
    <div
      style={{
        padding: '16px 20px',
        backgroundColor: 'var(--color-bg-darker)',
        borderTop: '1px solid var(--color-border)',
        borderBottom: '1px solid var(--color-border)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          marginBottom: '12px',
        }}
      >
        <HeartPulse size={16} style={{ color: 'var(--color-primary)' }} />
        <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-text)' }}>
          Welfare Safety Checks for {shiftName || 'Shift'}
        </span>
        <span style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
          ({checks?.length ?? 0} check{checks?.length === 1 ? '' : 's'} recorded)
        </span>
      </div>

      {isLoading ? (
        <div style={{ fontSize: '13px', color: 'var(--color-text-dim)', padding: '12px 0' }}>
          Loading welfare safety log...
        </div>
      ) : error ? (
        <div style={{ fontSize: '13px', color: 'var(--color-danger)', padding: '8px 0' }}>
          Could not load welfare checks.
        </div>
      ) : !checks || checks.length === 0 ? (
        <div style={{ fontSize: '13px', color: 'var(--color-text-dim)', padding: '8px 0' }}>
          No welfare checks recorded for this attendance session (shift welfare check was disabled or session ended before first interval).
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
            gap: '12px',
          }}
        >
          {checks.map((check, idx) => {
            const tz = extractBranchTimeZone(check);
            return (
              <div
                key={check.id}
                style={{
                  backgroundColor: 'var(--color-surface)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  padding: '12px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  fontSize: '12px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 600, color: 'var(--color-text-muted)' }}>
                    Check #{idx + 1}
                  </span>
                  {check.status === 'answered' ? (
                    <span
                      className="badge badge-success"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px' }}
                    >
                      <CheckCircle2 size={11} /> Answered Safe
                    </span>
                  ) : check.status === 'missed' ? (
                    <span
                      className="badge badge-danger"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px' }}
                    >
                      <AlertTriangle size={11} /> Missed (Alert)
                    </span>
                  ) : (
                    <span
                      className="badge badge-warning"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px' }}
                    >
                      <Clock size={11} /> Pending
                    </span>
                  )}
                </div>

                <div
                  style={{ color: 'var(--color-text)', fontFamily: 'monospace' }}
                  title={formatUtcTooltip(check.scheduled_time)}
                >
                  Due: {formatTimeInZone(check.scheduled_time, tz)} ({formatDateInZone(check.scheduled_time, tz)})
                </div>

                {check.answered_at && (
                  <div
                    style={{ color: 'var(--color-success)', fontSize: '11px' }}
                    title={formatUtcTooltip(check.answered_at)}
                  >
                    Answered: {formatTimeInZone(check.answered_at, tz, { includeSeconds: true })}
                  </div>
                )}

                {check.lat != null && check.lng != null && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--color-text-dim)', fontSize: '11px', fontFamily: 'monospace' }}>
                    <MapPin size={11} style={{ color: 'var(--color-primary)' }} />
                    {check.lat.toFixed(5)}, {check.lng.toFixed(5)}
                    {check.accuracy_m != null && ` (±${Math.round(check.accuracy_m)}m)`}
                  </div>
                )}

                {check.resolution_note && (
                  <div style={{ marginTop: '4px', borderTop: '1px dashed var(--color-border)', paddingTop: '4px', color: 'var(--color-text-muted)', fontSize: '11px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--color-success)', fontWeight: 600 }}>
                      <FileCheck size={11} /> Verification Note:
                    </div>
                    <div style={{ fontStyle: 'italic', color: 'var(--color-text)' }}>
                      "{check.resolution_note}"
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
