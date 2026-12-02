import React, { useState, useEffect } from 'react';
import { Button } from '../../../components/common/Button';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon, User, Building2 } from 'lucide-react';
import type { LeaveCalendarEntry } from '../types';

interface BranchOption {
  id: string;
  name: string;
}

interface CalendarTabProps {
  branches: BranchOption[];
  selectedBranchId: string;
  onBranchChange: (id: string) => void;
  entries: LeaveCalendarEntry[];
  loading: boolean;
  year: number;
  month: number; // 1-12
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onToday: () => void;
}

const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export const CalendarTab: React.FC<CalendarTabProps> = ({
  branches,
  selectedBranchId,
  onBranchChange,
  entries,
  loading,
  year,
  month,
  onPrevMonth,
  onNextMonth,
  onToday,
}) => {
  const [selectedEntry, setSelectedEntry] = useState<LeaveCalendarEntry | null>(null);

  // Calculate calendar grid days
  const firstDayOfMonth = new Date(Date.UTC(year, month - 1, 1));
  const lastDayOfMonth = new Date(Date.UTC(year, month, 0));
  const daysInMonth = lastDayOfMonth.getUTCDate();

  // Day of week for 1st of month: 0=Sun, 1=Mon, ..., 6=Sat.
  // We want Mon=0, Tue=1, ..., Sun=6:
  let startingDayOfWeek = firstDayOfMonth.getUTCDay() - 1;
  if (startingDayOfWeek === -1) startingDayOfWeek = 6;

  // Build grid of day numbers
  const calendarCells: Array<{ dayNumber: number | null; dateIso: string | null }> = [];
  for (let i = 0; i < startingDayOfWeek; i++) {
    calendarCells.push({ dayNumber: null, dateIso: null });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const mStr = String(month).padStart(2, '0');
    const dStr = String(d).padStart(2, '0');
    calendarCells.push({ dayNumber: d, dateIso: `${year}-${mStr}-${dStr}` });
  }

  // Helper: map leaves to dates
  const leavesByDate = new Map<string, LeaveCalendarEntry[]>();
  entries.forEach((entry) => {
    const [sy, sm, sd] = entry.start_date.split('-').map(Number);
    const [ey, em, ed] = entry.end_date.split('-').map(Number);
    const cur = new Date(Date.UTC(sy, sm - 1, sd));
    const end = new Date(Date.UTC(ey, em - 1, ed));

    while (cur <= end) {
      const iso = cur.toISOString().slice(0, 10);
      const list = leavesByDate.get(iso) || [];
      list.push(entry);
      leavesByDate.set(iso, list);
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
  });

  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <div>
      {/* Top Controls Toolbar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          marginBottom: '16px',
          padding: '14px',
          backgroundColor: 'var(--color-surface)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--color-border)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <select
            value={selectedBranchId}
            onChange={(e) => onBranchChange(e.target.value)}
            style={{
              padding: '7px 12px',
              backgroundColor: 'var(--color-input-bg)',
              color: 'var(--color-text)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-sm)',
              fontSize: '13px',
              outline: 'none',
            }}
          >
            <option value="">All Branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>

        {/* Month Navigation */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Button variant="outline" size="sm" onClick={onPrevMonth}>
            <ChevronLeft size={16} />
          </Button>
          <span style={{ fontSize: '16px', fontWeight: 700, minWidth: '150px', textAlign: 'center' }}>
            {MONTH_NAMES[month - 1]} {year}
          </span>
          <Button variant="outline" size="sm" onClick={onNextMonth}>
            <ChevronRight size={16} />
          </Button>
          <Button variant="outline" size="sm" onClick={onToday} style={{ marginLeft: '6px' }}>
            Today
          </Button>
        </div>
      </div>

      {/* Calendar Grid */}
      <div
        style={{
          backgroundColor: 'var(--color-surface)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--color-border)',
          overflow: 'hidden',
        }}
      >
        {/* Day headers */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(7, 1fr)',
            backgroundColor: 'rgba(0, 0, 0, 0.25)',
            borderBottom: '1px solid var(--color-border)',
            textAlign: 'center',
            fontSize: '12px',
            fontWeight: 700,
            color: 'var(--color-text-muted)',
            padding: '8px 0',
          }}
        >
          {DAYS_OF_WEEK.map((day) => (
            <div key={day}>{day}</div>
          ))}
        </div>

        {/* Days grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(7, 1fr)',
            minHeight: '520px',
          }}
        >
          {calendarCells.map((cell, idx) => {
            const isToday = cell.dateIso === todayIso;
            const dayLeaves = cell.dateIso ? leavesByDate.get(cell.dateIso) || [] : [];

            return (
              <div
                key={idx}
                style={{
                  borderRight: (idx + 1) % 7 !== 0 ? '1px solid var(--color-border)' : 'none',
                  borderBottom: '1px solid var(--color-border)',
                  minHeight: '90px',
                  padding: '6px',
                  backgroundColor: cell.dayNumber === null ? 'rgba(0, 0, 0, 0.15)' : 'transparent',
                  position: 'relative',
                }}
              >
                {cell.dayNumber !== null && (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                      <span
                        style={{
                          fontSize: '12px',
                          fontWeight: 700,
                          width: '24px',
                          height: '24px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          borderRadius: '50%',
                          backgroundColor: isToday ? 'var(--color-primary)' : 'transparent',
                          color: isToday ? '#ffffff' : 'var(--color-text)',
                        }}
                      >
                        {cell.dayNumber}
                      </span>
                      {dayLeaves.length > 0 && (
                        <span style={{ fontSize: '10px', color: 'var(--color-text-dim)' }}>
                          {dayLeaves.length} on leave
                        </span>
                      )}
                    </div>

                    {/* Leave Pills */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', overflowY: 'auto', maxHeight: '70px' }}>
                      {dayLeaves.map((entry, eIdx) => (
                        <div
                          key={eIdx}
                          onClick={() => setSelectedEntry(entry)}
                          style={{
                            fontSize: '11px',
                            padding: '2px 6px',
                            borderRadius: 'var(--radius-sm)',
                            backgroundColor: 'rgba(235, 5, 5, 0.14)',
                            borderLeft: '3px solid var(--color-primary)',
                            color: 'var(--color-text)',
                            cursor: 'pointer',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title={`${entry.user_name} (${entry.leave_type_label || entry.leave_type_name})`}
                        >
                          <strong>{entry.user_name}</strong> - {entry.leave_type_label || entry.leave_type_name}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Quick Detail Popover / Info if clicked */}
      {selectedEntry && (
        <div
          style={{
            marginTop: '16px',
            padding: '12px 16px',
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <CalendarIcon size={20} color="var(--color-primary)" />
            <div>
              <strong style={{ fontSize: '14px' }}>{selectedEntry.user_name}</strong>
              <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
                {selectedEntry.leave_type_label || selectedEntry.leave_type_name} &bull; {selectedEntry.start_date} to {selectedEntry.end_date} ({selectedEntry.days_count} days)
              </div>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => setSelectedEntry(null)}>
            Dismiss
          </Button>
        </div>
      )}
    </div>
  );
};
