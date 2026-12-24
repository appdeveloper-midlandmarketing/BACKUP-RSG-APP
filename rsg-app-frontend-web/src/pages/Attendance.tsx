import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Clock,
  Download,
  PlusCircle,
  LogOut,
  Trash2,
  Calendar,
  AlertCircle,
  CheckCircle2,
  Camera,
  HeartPulse,
  ChevronDown,
  ChevronUp,
  Lock,
  Unlock,
} from 'lucide-react';
import { api, apiFetch } from '../api/client';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { Table } from '../components/common/Table';
import type { Column } from '../components/common/Table';
import { Modal } from '../components/common/Modal';
import { ErrorBanner } from '../components/common/ErrorBanner';
import {
  extractBranchTimeZone,
  formatDateInZone,
  formatDateTimeInZone,
  formatShiftRangeInZone,
  formatTimeInZone,
  formatUtcTooltip,
  formatZoneDisplay,
  zonedDateTimeLocalToIso,
} from '../utils/timezone';

const AttendanceWelfareSubRow: React.FC<{
  attendanceId: string;
  attendanceIds?: string[];
  shiftName?: string;
  branchTimeZone?: string | null;
}> = ({ attendanceId, attendanceIds, shiftName, branchTimeZone }) => {
  const ids = attendanceIds && attendanceIds.length > 0 ? attendanceIds : [attendanceId];
  const { data: checks, isLoading, error } = useQuery({
    queryKey: ['welfareChecksForAttendance', ids.join(',')],
    queryFn: async () => {
      const results = await Promise.all(
        ids.map((id) => apiFetch<any[]>(`/welfare-check/attendance/${id}`))
      );
      return results.flat().sort((a, b) =>
        new Date(a.scheduled_time).getTime() - new Date(b.scheduled_time).getTime()
      );
    },
  });

  return (
    <div
      style={{
        padding: '16px 20px',
        backgroundColor: 'var(--color-bg-darker)',
        borderTop: '1px solid var(--color-border)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
        <HeartPulse size={16} style={{ color: 'var(--color-primary)' }} />
        <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-text)' }}>
          Welfare Safety Checks for {shiftName || 'Shift'}
        </span>
        <span style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
          ({checks?.length ?? 0} recorded)
        </span>
      </div>

      {isLoading ? (
        <div style={{ fontSize: '12px', color: 'var(--color-text-dim)', padding: '6px 0' }}>
          Loading welfare checks...
        </div>
      ) : error ? (
        <div style={{ fontSize: '12px', color: 'var(--color-danger)', padding: '6px 0' }}>
          Could not load welfare checks.
        </div>
      ) : !checks || checks.length === 0 ? (
        <div style={{ fontSize: '12px', color: 'var(--color-text-dim)', padding: '6px 0' }}>
          No welfare checks recorded for this attendance session (welfare check disabled or ended before interval).
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
            gap: '10px',
          }}
        >
          {checks.map((check: any, idx: number) => {
            const tz = check.branchTimeZone || branchTimeZone;
            return (
              <div
                key={check.id || idx}
                style={{
                  backgroundColor: 'var(--color-surface)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                  fontSize: '12px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 600, color: 'var(--color-text-muted)' }}>
                    Check #{idx + 1}
                  </span>
                  {check.status === 'answered' ? (
                    <span className="badge badge-success" style={{ fontSize: '10px' }}>Answered Safe</span>
                  ) : check.status === 'missed' ? (
                    <span className="badge badge-danger" style={{ fontSize: '10px' }}>Missed (Alert)</span>
                  ) : (
                    <span className="badge badge-warning" style={{ fontSize: '10px' }}>Pending</span>
                  )}
                </div>
                <div
                  style={{ fontFamily: 'monospace', color: 'var(--color-text)' }}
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
                  <div style={{ color: 'var(--color-text-dim)', fontSize: '11px', fontFamily: 'monospace' }}>
                    GPS: {Number(check.lat).toFixed(4)}, {Number(check.lng).toFixed(4)}
                  </div>
                )}
                {check.resolution_note && (
                  <div style={{ marginTop: '4px', color: 'var(--color-text-dim)', fontSize: '11px', fontStyle: 'italic' }}>
                    Note: "{check.resolution_note}"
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

export const Attendance: React.FC = () => {
  const queryClient = useQueryClient();
  const [branchFilter, setBranchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [deleteConfirmIds, setDeleteConfirmIds] = useState<string[] | null>(null);
  const [previewPhotoRow, setPreviewPhotoRow] = useState<any | null>(null);
  const [expandedAttendanceIds, setExpandedAttendanceIds] = useState<string[]>([]);

  const toggleExpand = (id: string) => {
    setExpandedAttendanceIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // Manual attendance form states
  const [manualUserId, setManualUserId] = useState('');
  const [manualShiftId, setManualShiftId] = useState('');
  const [manualCheckIn, setManualCheckIn] = useState(new Date().toISOString().slice(0, 16));
  const [manualCheckOut, setManualCheckOut] = useState(
    new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 16)
  );
  const [manualStatus, setManualStatus] = useState('present');
  const [manualNotes, setManualNotes] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);

  // Load branches & employees & shifts for dropdowns
  const { data: branchesData } = useQuery({
    queryKey: ['branchesList'],
    queryFn: () => api.getBranches({ limit: 100 }),
  });
  // Backend returns { items: [...], pagination: {...} }
  const allBranches = branchesData?.items ?? [];

  const { data: employeesData } = useQuery({
    queryKey: ['employeesListAll'],
    queryFn: () => api.getEmployees({ limit: 100 }),
  });
  const allEmployees = employeesData?.items ?? [];

  const { data: shiftsData } = useQuery({
    queryKey: ['shiftsListAll'],
    queryFn: () => api.getShifts({}),
  });
  const allShifts = shiftsData?.items ?? [];

  // Attendance query — backend returns { items: [...], pagination: {...} }
  const { data, isLoading, error: queryError } = useQuery({
    queryKey: ['attendance', page, branchFilter, statusFilter, startDate, endDate],
    queryFn: () =>
      api.getAttendance({
        page,
        limit: 10,
        branch_id: branchFilter || undefined,
        status: statusFilter || undefined,
        start_date: startDate || undefined,
        end_date: endDate || undefined,
        group_by_day: true,
      }),
  });

  const attendanceList = data?.items ?? [];
  const pagination = data?.pagination;

  const manualMutation = useMutation({
    mutationFn: (body: any) => api.createManualAttendance(body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['attendance'] });
      setManualModalOpen(false);
      setManualError(null);
    },
    onError: (err: any) => setManualError(err.message),
  });

  const forceCheckoutMutation = useMutation({
    mutationFn: (id: string) => api.forceCheckout(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['attendance'] }),
  });

  const unlockCheckinMutation = useMutation({
    mutationFn: (id: string) => api.unlockCheckin(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['attendance'] });
      queryClient.invalidateQueries({ queryKey: ['helpSupportRequests'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      for (const id of ids) {
        await api.deleteAttendance(id);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['attendance'] });
      setDeleteConfirmIds(null);
    },
  });

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualUserId || !manualShiftId) {
      setManualError('Officer and Shift are required.');
      return;
    }
    setManualError(null);
    const selectedShift = allShifts.find((s: any) => s.id === manualShiftId);
    const shiftTz = selectedShift ? extractBranchTimeZone(selectedShift) : undefined;
    manualMutation.mutate({
      user_id: manualUserId,
      shift_id: manualShiftId,
      check_in_at: shiftTz
        ? zonedDateTimeLocalToIso(manualCheckIn, shiftTz)
        : new Date(manualCheckIn).toISOString(),
      check_out_at: manualCheckOut
        ? shiftTz
          ? zonedDateTimeLocalToIso(manualCheckOut, shiftTz)
          : new Date(manualCheckOut).toISOString()
        : undefined,
      status: manualStatus,
      notes: manualNotes,
      request_id: `manual-ui-${Date.now()}`,
    });
  };

  const handleExportExcel = () => {
    // Generate CSV / Excel from current view
    if (attendanceList.length === 0) {
      alert('No attendance records to export.');
      return;
    }
    const headers = ['Officer', 'Branch', 'Time Zone', 'Shift', 'Clock In (Branch Time)', 'Clock Out (Branch Time)', 'Clock In (UTC)', 'Clock Out (UTC)', 'Check-Ins', 'Check-Outs', 'Hours', 'OT Hours', 'Break (m)', 'Status'];
    const rows = attendanceList.map((r: any) => {
      const tz = extractBranchTimeZone(r);
      return [
        r.user?.name || '',
        r.shift?.branch?.name || '',
        tz,
        r.shift?.name || '',
        r.check_in_at ? formatDateTimeInZone(r.check_in_at, tz) : '',
        r.check_out_at ? formatDateTimeInZone(r.check_out_at, tz) : '',
        r.check_in_at ? new Date(r.check_in_at).toISOString() : '',
        r.check_out_at ? new Date(r.check_out_at).toISOString() : '',
        r.check_in_count ?? (r.check_in_at ? 1 : 0),
        r.check_out_count ?? (r.check_out_at ? 1 : 0),
        r.hours_worked ?? '',
        r.overtime_hours ?? '',
        r.break_minutes ?? 0,
        r.status,
      ];
    });

    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((e: any[]) => e.map((val) => `"${val}"`).join(','))].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `rsg-attendance-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const formatSeconds = (totalSeconds: number) => {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    if (hrs > 0) return `${hrs}h ${mins}m`;
    if (mins > 0) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
    return `${secs}s`;
  };

  const formatBreakDuration = (row: any) => {
    let totalSeconds = Number(row.break_seconds || 0);
    if (row.is_on_break && row.break_started_at) {
      const elapsed = Math.max(
        0,
        Math.floor((Date.now() - new Date(row.break_started_at).getTime()) / 1000)
      );
      totalSeconds += elapsed;
    }
    if (totalSeconds > 0) {
      return formatSeconds(totalSeconds);
    }
    const mins = Number(row.break_minutes || 0);
    return `${mins}m`;
  };

  const columns: Column<any>[] = [
    {
      key: 'officer',
      header: 'Officer',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 600, color: 'var(--color-text)' }}>{row.user?.name}</div>
          <div style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>{row.user?.email}</div>
        </div>
      ),
    },
    {
      key: 'branch',
      header: 'Branch Hub',
      render: (row) => row.shift?.branch?.name || 'N/A',
    },
    {
      key: 'shift',
      header: 'Shift & Type',
      render: (row) => (
        <div>
          <div>{row.shift?.name || 'Unassigned Shift'}</div>
          <div style={{ fontSize: '11px', color: 'var(--color-text-dim)', textTransform: 'uppercase' }}>
            {row.method} Check
          </div>
        </div>
      ),
    },
    {
      key: 'times',
      header: 'Clock in (branch time)',
      render: (row) => {
        const tz = extractBranchTimeZone(row);
        return (
          <div style={{ fontFamily: 'monospace', fontSize: '12px' }}>
            <div title={formatUtcTooltip(row.check_in_at)}>
              In: {row.check_in_at ? formatDateTimeInZone(row.check_in_at, tz) : 'Pending'}
            </div>
            <div
              style={{ color: 'var(--color-text-muted)' }}
              title={formatUtcTooltip(row.check_out_at)}
            >
              Out: {row.check_out_at ? formatDateTimeInZone(row.check_out_at, tz) : 'Active'}
            </div>
          </div>
        );
      },
    },
    {
      key: 'checkin_checkout_count',
      header: 'Check-Ins / Outs',
      render: (row) => {
        const inCount = row.check_in_count ?? (row.check_in_at ? 1 : 0);
        const outCount = row.check_out_count ?? (row.check_out_at ? 1 : 0);
        return (
          <div style={{ fontSize: '12px' }}>
            <div style={{ fontWeight: 600, color: 'var(--color-text)' }}>In: {inCount}</div>
            <div style={{ color: 'var(--color-text-muted)' }}>Out: {outCount}</div>
          </div>
        );
      },
    },
    {
      key: 'payroll',
      header: 'Duration & Rules',
      render: (row) => {
        let totalHours = Number(row.hours_worked ?? 0);
        const activeStart = row.active_check_in_at || (row.status === 'checked_in' ? row.check_in_at : null);
        if (row.status === 'checked_in' && activeStart) {
          const elapsedSec = Math.max(0, Math.floor((Date.now() - new Date(activeStart).getTime()) / 1000));
          let activeBreakSec = Number(row.active_break_seconds ?? row.break_seconds ?? 0);
          if (row.is_on_break && row.break_started_at) {
            activeBreakSec += Math.max(0, Math.floor((Date.now() - new Date(row.break_started_at).getTime()) / 1000));
          }
          const netActiveSec = Math.max(0, elapsedSec - activeBreakSec);
          totalHours += netActiveSec / 3600;
        }
        const hasHours = row.hours_worked != null || (row.status === 'checked_in' && activeStart);
        return (
          <div style={{ fontSize: '12px' }}>
            <div>
              <strong>{hasHours ? `${Number(totalHours.toFixed(2))}h` : '-'}</strong> worked
            </div>
            <div style={{ color: 'var(--color-text-muted)' }}>
              OT: {row.overtime_hours ? `${Number(Number(row.overtime_hours).toFixed(2))}h` : '0h'}
            </div>
          </div>
        );
      },
    },
    {
      key: 'break_time',
      header: 'Break Time',
      render: (row) => {
        const shiftLunch = row.shift?.lunch_deduction_minutes;
        const allowedBreak =
          row.allowed_break_minutes ??
          (shiftLunch != null && shiftLunch > 0 ? shiftLunch : null);
        const usedBreak = row.break_minutes || 0;
        const dailySecondsBase = Number(row.daily_break_seconds ?? row.break_seconds ?? 0);
        const activeElapsed =
          row.is_on_break && row.break_started_at
            ? Math.max(0, Math.floor((Date.now() - new Date(row.break_started_at).getTime()) / 1000))
            : 0;
        const dailyTotalSeconds = dailySecondsBase + activeElapsed;
        const dailyBreakMins = Math.round(dailyTotalSeconds / 60);
        const hasOtherBreaksToday = dailySecondsBase > Number(row.break_seconds || 0);
        const breakExceeded =
          allowedBreak != null && (usedBreak > allowedBreak || dailyBreakMins > allowedBreak);
        const formatted = formatBreakDuration(row);
        return (
          <div style={{ fontSize: '12px' }}>
            <div
              style={{
                fontWeight: 700,
                color: breakExceeded ? 'var(--color-warning)' : 'var(--color-text)',
              }}
            >
              {formatted}
              {allowedBreak != null ? (
                <span style={{ fontWeight: 400, color: 'var(--color-text-muted)' }}>
                  {' '}/ {allowedBreak}m
                </span>
              ) : null}
            </div>
            {hasOtherBreaksToday ? (
              <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', marginTop: '2px' }}>
                Day total: {formatSeconds(dailyTotalSeconds)}
              </div>
            ) : null}
            {row.is_on_break ? (
              <span className="badge badge-warning" style={{ marginTop: '4px', display: 'inline-block' }}>
                On Break
              </span>
            ) : breakExceeded ? (
              <span style={{ fontSize: '11px', color: 'var(--color-warning)' }}>Exceeded</span>
            ) : null}
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => {
        const statusMap: Record<string, string> = {
          checked_in: 'badge-info',
          present: 'badge-success',
          late: 'badge-warning',
          absent: 'badge-danger',
          half_day: 'badge-warning',
        };
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
            <span className={`badge ${statusMap[row.status] || 'badge-neutral'}`}>{row.status}</span>
            {row.is_checkin_locked && (
              <span className="badge badge-danger" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '10px' }}>
                <Lock size={10} /> Check-In Locked
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'photo',
      header: 'Check-In Photo',
      render: (row) =>
        row.check_in_photo_url ? (
          <button
            type="button"
            onClick={() => setPreviewPhotoRow(row)}
            title="View live check-in photo"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '4px 8px 4px 4px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-bg-darker)',
              color: 'var(--color-text)',
            }}
          >
            <img
              src={row.check_in_photo_url}
              alt={`${row.user?.name || 'Officer'} check-in`}
              style={{
                width: '34px',
                height: '34px',
                borderRadius: 'var(--radius-sm)',
                objectFit: 'cover',
                border: '1px solid var(--color-primary-border)',
              }}
            />
            <span style={{ fontSize: '11px', fontWeight: 600, color: row.liveness_verified ? 'var(--color-success)' : 'var(--color-text-muted)' }}>
              {row.liveness_verified ? 'Blink Verified' : 'Photo'}
            </span>
          </button>
        ) : (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: 'var(--color-text-dim)' }}>
            <Camera size={13} />
            No Photo
          </span>
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', alignItems: 'center' }}>
          <Button
            size="sm"
            variant={expandedAttendanceIds.includes(row.id) ? 'primary' : 'secondary'}
            onClick={() => toggleExpand(row.id)}
            title="Expand Welfare Checks"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
          >
            <HeartPulse size={13} />
            <span style={{ fontSize: '11px' }}>Welfare</span>
            {expandedAttendanceIds.includes(row.id) ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </Button>

          {row.is_checkin_locked && (
            <Button
              size="sm"
              variant="outline"
              style={{ color: 'var(--color-success)', borderColor: 'rgba(16, 185, 129, 0.45)' }}
              onClick={() => unlockCheckinMutation.mutate(row.id)}
              isLoading={unlockCheckinMutation.isPending && unlockCheckinMutation.variables === row.id}
              leftIcon={<Unlock size={13} />}
              title="Unlock guard check-in for this shift"
            >
              Unlock Check-In
            </Button>
          )}

          {row.status === 'checked_in' && (
            <Button
              size="sm"
              variant="outline"
              style={{ color: 'var(--color-warning)', borderColor: 'rgba(245, 158, 11, 0.4)' }}
              onClick={() => forceCheckoutMutation.mutate(row.active_attendance_id || row.id)}
              leftIcon={<LogOut size={13} />}
            >
              Force Out
            </Button>
          )}

          <Button
            size="sm"
            variant="ghost"
            style={{ color: 'var(--color-danger)' }}
            onClick={() =>
              setDeleteConfirmIds(
                Array.isArray(row.attendance_ids) && row.attendance_ids.length > 0
                  ? row.attendance_ids
                  : [row.id]
              )
            }
          >
            <Trash2 size={15} />
          </Button>
        </div>
      ),
    },
  ];

  const getAllowedBreakMinutes = (r: any): number | null => {
    if (r.allowed_break_minutes != null && r.allowed_break_minutes > 0) {
      return r.allowed_break_minutes;
    }
    if (r.shift?.lunch_deduction_minutes != null && r.shift.lunch_deduction_minutes > 0) {
      return r.shift.lunch_deduction_minutes;
    }
    return null;
  };

  const exceededBreakRecords = attendanceList.filter((r: any) => {
    const allowed = getAllowedBreakMinutes(r);
    return allowed != null && (r.break_minutes || 0) > allowed;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <ErrorBanner message={queryError ? (queryError as any).message : null} />
      {exceededBreakRecords.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            padding: '12px 16px',
            backgroundColor: 'var(--color-warning-bg)',
            border: '1px solid var(--color-warning)',
            borderRadius: 'var(--radius-md)',
            color: 'var(--color-warning)',
          }}
        >
          <AlertCircle size={18} style={{ flexShrink: 0 }} />
          <div style={{ fontSize: '13px', fontWeight: 600 }}>
            Break Time Warning: {exceededBreakRecords.length} attendance record
            {exceededBreakRecords.length > 1 ? 's' : ''} exceeded the shift&apos;s break allowance (
            {exceededBreakRecords
              .slice(0, 3)
              .map((r: any) => `${r.user?.name || 'Officer'}: ${r.break_minutes || 0}m/${getAllowedBreakMinutes(r)}m`)
              .join(', ')}
            {exceededBreakRecords.length > 3 ? ` +${exceededBreakRecords.length - 3} more` : ''}).
          </div>
        </div>
      )}
      {/* Header */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
        }}
      >
        <div>
          <h1 style={{ fontSize: '24px', fontWeight: 800, margin: '0 0 4px 0' }}>
            Attendance & Clock Records
          </h1>
          <p style={{ color: 'var(--color-text-muted)', margin: 0, fontSize: '14px' }}>
            5-minute clock rounding, automated lunch deduction, overtime calculation, and manual adjustments.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px' }}>
          <Button
            variant="secondary"
            leftIcon={<Download size={16} />}
            onClick={handleExportExcel}
          >
            Export Sheet
          </Button>
          <Button
            variant="primary"
            leftIcon={<PlusCircle size={16} />}
            onClick={() => setManualModalOpen(true)}
          >
            Manual Entry
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <Card>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '14px' }}>
          <select
            value={branchFilter}
            onChange={(e) => {
              setBranchFilter(e.target.value);
              setPage(1);
            }}
            style={{
              height: '40px',
              backgroundColor: 'var(--color-bg-darker)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
              color: 'var(--color-text)',
              padding: '0 12px',
              fontSize: '14px',
            }}
          >
            <option value="">All Branches</option>
            {allBranches.map((b: any) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            style={{
              height: '40px',
              backgroundColor: 'var(--color-bg-darker)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
              color: 'var(--color-text)',
              padding: '0 12px',
              fontSize: '14px',
            }}
          >
            <option value="">All Statuses</option>
            <option value="checked_in">Checked In (Active)</option>
            <option value="present">Present (Completed)</option>
            <option value="late">Late Arrival</option>
            <option value="absent">Absent</option>
          </select>

          <Input
            type="date"
            placeholder="From Date"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setPage(1);
            }}
          />

          <Input
            type="date"
            placeholder="To Date"
            value={endDate}
            onChange={(e) => {
              setEndDate(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </Card>

      {/* Attendance Grid Table */}
      <Table
        columns={columns}
        data={attendanceList}
        keyExtractor={(item) => item.id}
        isLoading={isLoading}
        emptyMessage="No attendance records match your active query."
        expandedRowKeys={expandedAttendanceIds}
        renderExpandedRow={(row) => (
          <AttendanceWelfareSubRow
            attendanceId={row.id}
            attendanceIds={row.attendance_ids}
            shiftName={row.shift?.name}
            branchTimeZone={extractBranchTimeZone(row)}
          />
        )}
        pagination={
          pagination
            ? {
                currentPage: pagination.page,
                totalPages: pagination.totalPages,
                onPageChange: (p) => setPage(p),
              }
            : undefined
        }
      />

      {/* Manual Entry Modal */}
      <Modal
        isOpen={manualModalOpen}
        onClose={() => setManualModalOpen(false)}
        title="Manual Attendance Entry (Audited)"
      >
        <form onSubmit={handleManualSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {manualError && (
            <div style={{ padding: '10px', backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: 'var(--radius-md)', fontSize: '13px' }}>
              {manualError}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-muted)' }}>
              Security Officer
            </label>
            <select
              value={manualUserId}
              onChange={(e) => setManualUserId(e.target.value)}
              required
              style={{
                height: '40px',
                backgroundColor: 'var(--color-bg-darker)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--color-text)',
                padding: '0 12px',
                fontSize: '14px',
              }}
            >
              <option value="">Select Officer...</option>
              {allEmployees.map((e: any) => (
                <option key={e.id} value={e.id}>
                  {e.name} ({e.email})
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-muted)' }}>
              Shift
            </label>
            <select
              value={manualShiftId}
              onChange={(e) => setManualShiftId(e.target.value)}
              required
              style={{
                height: '40px',
                backgroundColor: 'var(--color-bg-darker)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--color-text)',
                padding: '0 12px',
                fontSize: '14px',
              }}
            >
              <option value="">Select Shift...</option>
              {allShifts.map((s: any) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({formatShiftRangeInZone(s.start_time, s.end_time, extractBranchTimeZone(s))})
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <Input
              label="Check In Time"
              type="datetime-local"
              value={manualCheckIn}
              onChange={(e) => setManualCheckIn(e.target.value)}
              required
            />
            <Input
              label="Check Out Time"
              type="datetime-local"
              value={manualCheckOut}
              onChange={(e) => setManualCheckOut(e.target.value)}
            />
          </div>
          {manualShiftId && (() => {
            const s = allShifts.find((item: any) => item.id === manualShiftId);
            if (!s) return null;
            return (
              <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginTop: '-8px' }}>
                Times are in {formatZoneDisplay(extractBranchTimeZone(s))}
              </div>
            );
          })()}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-muted)' }}>
              Status
            </label>
            <select
              value={manualStatus}
              onChange={(e) => setManualStatus(e.target.value)}
              style={{
                height: '40px',
                backgroundColor: 'var(--color-bg-darker)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--color-text)',
                padding: '0 12px',
                fontSize: '14px',
              }}
            >
              <option value="present">Present (Completed)</option>
              <option value="late">Late</option>
              <option value="half_day">Half Day</option>
              <option value="absent">Absent</option>
            </select>
          </div>

          <Input
            label="Manager Notes"
            placeholder="Reason for manual entry..."
            value={manualNotes}
            onChange={(e) => setManualNotes(e.target.value)}
          />

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
            <Button type="button" variant="secondary" onClick={() => setManualModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={manualMutation.isPending}>
              Record Entry
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={!!deleteConfirmIds}
        onClose={() => setDeleteConfirmIds(null)}
        title="Confirm Record Deletion"
        maxWidth="420px"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <p style={{ color: 'var(--color-text-muted)', margin: 0, fontSize: '14px' }}>
            {deleteConfirmIds && deleteConfirmIds.length > 1
              ? `Delete all ${deleteConfirmIds.length} attendance records for this day? This will be logged in the audit trail.`
              : 'Delete this attendance record? This will be logged in the audit trail.'}
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
            <Button variant="secondary" onClick={() => setDeleteConfirmIds(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              isLoading={deleteMutation.isPending}
              onClick={() => deleteConfirmIds && deleteMutation.mutate(deleteConfirmIds)}
            >
              Confirm Delete
            </Button>
          </div>
        </div>
      </Modal>

      {/* Check-In Photo Preview Modal */}
      <Modal
        isOpen={!!previewPhotoRow}
        onClose={() => setPreviewPhotoRow(null)}
        title="Live Check-In Verification Photo"
        maxWidth="460px"
      >
        {previewPhotoRow && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div
              style={{
                borderRadius: 'var(--radius-lg)',
                overflow: 'hidden',
                border: '1px solid var(--color-border)',
                backgroundColor: 'var(--color-bg-darker)',
              }}
            >
              <img
                src={previewPhotoRow.check_in_photo_url}
                alt={`${previewPhotoRow.user?.name || 'Officer'} check-in verification`}
                style={{
                  width: '100%',
                  maxHeight: '380px',
                  objectFit: 'contain',
                  display: 'block',
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: '15px', color: 'var(--color-text)' }}>
                  {previewPhotoRow.user?.name || 'Officer'}
                </div>
                <div
                  style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}
                  title={formatUtcTooltip(previewPhotoRow.check_in_at)}
                >
                  {previewPhotoRow.shift?.branch?.name || 'N/A'} •{' '}
                  {previewPhotoRow.check_in_at
                    ? formatDateTimeInZone(previewPhotoRow.check_in_at, extractBranchTimeZone(previewPhotoRow))
                    : 'Pending'}
                </div>
              </div>
              <span className={`badge ${previewPhotoRow.liveness_verified ? 'badge-success' : 'badge-neutral'}`}>
                {previewPhotoRow.liveness_verified ? 'Blink Verified' : 'Captured'}
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button variant="secondary" onClick={() => setPreviewPhotoRow(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
