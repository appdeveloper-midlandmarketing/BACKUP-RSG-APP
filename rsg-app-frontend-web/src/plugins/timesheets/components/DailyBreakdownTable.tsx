import React from 'react';
import { AlertTriangle, Bot, CalendarOff, CheckCircle2, Edit3 } from 'lucide-react';
import type { TimesheetDay } from '../types';

function formatWeekday(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getUTCDay()];
}

export const DailyBreakdownTable: React.FC<{
  days: TimesheetDay[];
  branchTimezone: string;
}> = ({ days, branchTimezone }) => {
  return (
    <div
      style={{
        backgroundColor: 'var(--color-bg-darker)',
        padding: '16px 20px',
        borderTop: '1px solid var(--color-border)',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '12px',
          flexWrap: 'wrap',
          gap: '8px',
        }}
      >
        <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text)' }}>
          Daily Breakdown ({branchTimezone})
        </span>
        <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
          Dates in plain YYYY-MM-DD; shift & clock times in branch local timezone
        </span>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table
          style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: '13px',
            backgroundColor: 'var(--color-surface)',
            borderRadius: 'var(--radius-md)',
            overflow: 'hidden',
          }}
        >
          <thead>
            <tr
              style={{
                borderBottom: '1px solid var(--color-border)',
                backgroundColor: 'var(--color-bg-darker)',
                color: 'var(--color-text-muted)',
                fontSize: '11px',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              <th style={{ padding: '10px 12px', textAlign: 'left' }}>Date</th>
              <th style={{ padding: '10px 12px', textAlign: 'left' }}>Shift</th>
              <th style={{ padding: '10px 12px', textAlign: 'right' }}>Planned</th>
              <th style={{ padding: '10px 12px', textAlign: 'left' }}>In / Out</th>
              <th style={{ padding: '10px 12px', textAlign: 'right' }}>Break / Lunch</th>
              <th style={{ padding: '10px 12px', textAlign: 'right' }}>Actual</th>
              <th style={{ padding: '10px 12px', textAlign: 'right' }}>Overtime</th>
              <th style={{ padding: '10px 12px', textAlign: 'left' }}>Leave / Flags</th>
            </tr>
          </thead>
          <tbody>
            {days.map((day) => {
              const effIn = day.is_corrected ? day.corrected_check_in : day.actual_check_in;
              const effOut = day.is_corrected ? day.corrected_check_out : day.actual_check_out;
              const totalDedMins = day.break_minutes + day.lunch_deduction_minutes;

              return (
                <tr
                  key={day.id}
                  style={{
                    borderBottom: '1px solid var(--color-border)',
                    backgroundColor: day.is_missing_checkout
                      ? 'var(--color-danger-bg)'
                      : 'transparent',
                  }}
                >
                  <td style={{ padding: '10px 12px', fontWeight: 600, whiteSpace: 'nowrap' }}>
                    <span>{formatWeekday(day.work_date)}</span>{' '}
                    <span style={{ color: 'var(--color-text-muted)', fontWeight: 400 }}>
                      {day.work_date}
                    </span>
                  </td>

                  <td style={{ padding: '10px 12px' }}>
                    {day.shift_name ? (
                      <div>
                        <div style={{ fontWeight: 500 }}>{day.shift_name}</div>
                        <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
                          {day.shift_start_time} – {day.shift_end_time}
                        </div>
                      </div>
                    ) : (
                      <span style={{ color: 'var(--color-text-dim)' }}>—</span>
                    )}
                  </td>

                  <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 500 }}>
                    {day.planned_hours.toFixed(2)}h
                  </td>

                  <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                    {effIn || effOut ? (
                      <div>
                        <span style={{ fontWeight: 500 }}>
                          {effIn || '--:--'} – {effOut || 'MISSING'}
                        </span>
                        {day.is_corrected && (
                          <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
                            Orig: {day.actual_check_in || '--:--'} – {day.actual_check_out || '--:--'}
                          </div>
                        )}
                      </div>
                    ) : day.attendance_status === 'absent' ? (
                      <span className="badge badge-danger">Absent</span>
                    ) : (
                      <span style={{ color: 'var(--color-text-dim)' }}>—</span>
                    )}
                  </td>

                  <td
                    style={{
                      padding: '10px 12px',
                      textAlign: 'right',
                      color: 'var(--color-text-muted)',
                    }}
                  >
                    {totalDedMins > 0 ? `${totalDedMins}m` : '0m'}
                  </td>

                  <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 600 }}>
                    {day.actual_hours.toFixed(2)}h
                  </td>

                  <td
                    style={{
                      padding: '10px 12px',
                      textAlign: 'right',
                      fontWeight: 600,
                      color: day.overtime_hours > 0 ? 'var(--color-info)' : 'var(--color-text-dim)',
                    }}
                  >
                    {day.overtime_hours > 0 ? `+${day.overtime_hours.toFixed(2)}h` : '0.00h'}
                  </td>

                  <td style={{ padding: '10px 12px' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                      {day.is_missing_checkout && (
                        <span className="badge badge-danger">
                          <AlertTriangle size={11} />
                          Missing Check-out
                        </span>
                      )}
                      {day.is_system_generated_checkout && (
                        <span className="badge badge-warning">
                          <Bot size={11} />
                          System Auto Check-out
                        </span>
                      )}
                      {day.is_corrected && (
                        <span className="badge badge-info">
                          <Edit3 size={11} />
                          Corrected
                        </span>
                      )}
                      {day.is_leave_day && (
                        <span className="badge badge-success">
                          <CalendarOff size={11} />
                          {day.leave_type_name || day.leave_type || 'Leave'}
                          {day.leave_is_half_day ? ' (0.5d)' : ''}
                        </span>
                      )}
                      {!day.is_missing_checkout &&
                        !day.is_system_generated_checkout &&
                        !day.is_corrected &&
                        !day.is_leave_day &&
                        day.actual_hours > 0 && (
                          <span className="badge badge-neutral">
                            <CheckCircle2 size={11} />
                            Verified
                          </span>
                        )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
