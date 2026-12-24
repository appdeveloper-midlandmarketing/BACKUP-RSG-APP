import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  Calendar,
  Clock,
  UserCheck,
  FileSpreadsheet,
  Download,
  Upload,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Users,
  ChevronLeft,
  ChevronRight,
  User,
  CalendarDays,
  LayoutList,
  Trash2,
  UserMinus,
  History,
  X,
  HeartPulse,
  Edit2,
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
  addDaysPlainDate,
  extractBranchTimeZone,
  formatShiftRangeInZone,
  formatZoneDisplay,
} from '../utils/timezone';

const toIsoDateString = (d: Date): string => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getMondayOfWeek = (date: Date): Date => {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d;
};

const isAssignmentActiveOnDate = (assignment: any, dateStr: string, dayOfWeek: number): boolean => {
  const start = String(assignment.start_date || '').slice(0, 10);
  const end = assignment.end_date ? String(assignment.end_date).slice(0, 10) : null;
  if (!start || dateStr < start) return false;
  if (end && dateStr > end) return false;
  if (assignment.excluded_dates && Array.isArray(assignment.excluded_dates) && assignment.excluded_dates.includes(dateStr)) {
    return false;
  }
  if (assignment.days_of_week && Array.isArray(assignment.days_of_week) && assignment.days_of_week.length > 0) {
    return assignment.days_of_week.includes(dayOfWeek);
  }
  return true;
};

export const Shifts: React.FC = () => {
  const queryClient = useQueryClient();
  const [branchFilter, setBranchFilter] = useState('');
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'rota' | 'table'>('rota');
  const [weekStartDate, setWeekStartDate] = useState<Date>(() => getMondayOfWeek(new Date()));

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editModalShift, setEditModalShift] = useState<any | null>(null);
  const [assignModalShift, setAssignModalShift] = useState<any | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);

  // Form states for Shift Creation
  const [name, setName] = useState('');
  const [branchId, setBranchId] = useState('');
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('16:00');
  const [overtimeEnabled, setOvertimeEnabled] = useState(true);
  const [overtimeLimit, setOvertimeLimit] = useState('4');
  const [lunchDeduction, setLunchDeduction] = useState('30');
  const [shiftFormError, setShiftFormError] = useState<string | null>(null);

  // Form states for Shift Editing
  const [editName, setEditName] = useState('');
  const [editBranchId, setEditBranchId] = useState('');
  const [editStartTime, setEditStartTime] = useState('08:00');
  const [editEndTime, setEditEndTime] = useState('16:00');
  const [editOvertimeEnabled, setEditOvertimeEnabled] = useState(false);
  const [editOvertimeLimit, setEditOvertimeLimit] = useState('4');
  const [editLunchDeduction, setEditLunchDeduction] = useState('0');
  const [editFormError, setEditFormError] = useState<string | null>(null);

  // Welfare Check form states
  const [welfareEnabled, setWelfareEnabled] = useState(false);
  const [welfareInterval, setWelfareInterval] = useState('60');
  const [customWelfareInterval, setCustomWelfareInterval] = useState('');

  // Form states for Shift Assignment
  const [assignType, setAssignType] = useState<'single' | 'all'>('single');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [startDate, setStartDate] = useState(toIsoDateString(new Date()));
  const [endDate, setEndDate] = useState(
    toIsoDateString(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000))
  );
  const [selectedDays, setSelectedDays] = useState<number[]>([1, 2, 3, 4, 5, 6, 0]);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [assignSuccess, setAssignSuccess] = useState<string | null>(null);

  const navigate = useNavigate();

  // Remove Employee from Shift state
  const [removeModalData, setRemoveModalData] = useState<{
    shift: any;
    assignment: any;
    date: string;
  } | null>(null);
  const [removeScope, setRemoveScope] = useState<'single_day' | 'future_days'>('single_day');
  const [removeReason, setRemoveReason] = useState('');
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [removeSuccess, setRemoveSuccess] = useState<string | null>(null);

  // Delete Shift Modal state
  const [deleteModalShift, setDeleteModalShift] = useState<any | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteSuccess, setDeleteSuccess] = useState<string | null>(null);

  // Excel import state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [importReport, setImportReport] = useState<any | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // Fetch branches for selectors
  const { data: branchesData } = useQuery({
    queryKey: ['branchesList'],
    queryFn: () => api.getBranches({ limit: 100 }),
  });
  const allBranches = branchesData?.items ?? [];

  // Fetch all active employees for assignment dropdown (regardless of company or branch)
  const { data: employeesData } = useQuery({
    queryKey: ['allActiveEmployeesList'],
    queryFn: () =>
      api.getEmployees({
        status: 'active',
        limit: 100,
      }),
  });
  const allActiveEmployees = employeesData?.items ?? [];

  // Fetch permission / overtime cover requests for weekly roster cells
  const { data: permissionsList = [] } = useQuery({
    queryKey: ['rosterPermissions'],
    queryFn: async () => {
      try {
        const res = await apiFetch<{ requests: any[] }>('/permissions/requests?limit=200');
        return Array.isArray(res?.requests) ? res.requests : [];
      } catch {
        return [];
      }
    },
  });

  // Fetch approved leave calendar entries for the Assign Shift modal date range
  const { data: assignLeaveCalendar = [] } = useQuery({
    queryKey: ['assignShiftLeaveCalendar', !!assignModalShift, startDate, endDate],
    enabled: !!assignModalShift && !!startDate && !!endDate && startDate <= endDate,
    queryFn: async () => {
      const [sy, sm] = startDate.split('-').map(Number);
      const [ey, em] = endDate.split('-').map(Number);
      const months: { year: number; month: number }[] = [];
      let y = sy;
      let m = sm;
      while (y < ey || (y === ey && m <= em)) {
        months.push({ year: y, month: m });
        m += 1;
        if (m > 12) {
          m = 1;
          y += 1;
        }
        if (months.length >= 12) break;
      }
      const results = await Promise.all(
        months.map(({ year, month }) =>
          apiFetch(`/leave/calendar?year=${year}&month=${month}`)
            .then((res: any) => (Array.isArray(res?.data) ? res.data : []))
            .catch(() => [])
        )
      );
      return results.flat();
    },
  });

  const usersOnLeaveInRange = useMemo(() => {
    const set = new Set<string>();
    if (!startDate || !endDate) return set;
    for (const entry of assignLeaveCalendar as any[]) {
      if (entry.status === 'approved' && entry.start_date <= endDate && entry.end_date >= startDate) {
        set.add(entry.user_id);
      }
    }
    return set;
  }, [assignLeaveCalendar, startDate, endDate]);

  const availableEmployeesForAssign = useMemo(
    () => allActiveEmployees.filter((e: any) => !usersOnLeaveInRange.has(e.id)),
    [allActiveEmployees, usersOnLeaveInRange]
  );

  // Shifts list query — backend returns { items: [...], pagination: {...} }
  const { data: shiftsData, isLoading, error: shiftsError } = useQuery({
    queryKey: ['shifts', branchFilter, search],
    queryFn: () =>
      api.getShifts({
        branch_id: branchFilter || undefined,
        search: search || undefined,
      }),
  });
  const shifts = shiftsData?.items ?? [];

  const createShiftMutation = useMutation({
    mutationFn: (newShift: any) => api.createShift(newShift),
    onSuccess: async (res: any) => {
      if (welfareEnabled && res?.id) {
        try {
          const intervalMins =
            welfareInterval === 'custom'
              ? Number(customWelfareInterval) || 60
              : Number(welfareInterval) || 60;
          await apiFetch(`/welfare-check/shifts/${res.id}/settings`, {
            method: 'PUT',
            body: JSON.stringify({
              enabled: true,
              interval_minutes: intervalMins,
            }),
          });
        } catch (err) {
          console.error('Failed to configure welfare settings for shift:', err);
        }
      }
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
      setCreateModalOpen(false);
      setName('');
      setWelfareEnabled(false);
      setWelfareInterval('60');
      setCustomWelfareInterval('');
      setShiftFormError(null);
    },
    onError: (err: any) => setShiftFormError(err.message),
  });

  const updateShiftMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => api.updateShift(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
      setEditModalShift(null);
      setEditFormError(null);
    },
    onError: (err: any) => setEditFormError(err.message || 'Failed to update shift'),
  });

  const assignMutation = useMutation({
    mutationFn: ({ shiftId, data }: { shiftId: string; data: any }) =>
      api.assignShift(shiftId, data),
    onSuccess: (res: any) => {
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
      const assignedCount = res.assignments?.length || 1;
      setAssignSuccess(
        `Shift assigned to ${assignedCount} ${assignedCount === 1 ? 'guard' : 'guards'}.`
      );
      setAssignError(null);
      setTimeout(() => {
        setAssignModalShift(null);
        setAssignSuccess(null);
        setSelectedUserId('');
      }, 1500);
    },
    onError: (err: any) => {
      setAssignError(err.message);
      setAssignSuccess(null);
    },
  });

  const disableMutation = useMutation({
    mutationFn: (id: string) => api.disableShift(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['shifts'] }),
  });

  const enableMutation = useMutation({
    mutationFn: (id: string) => api.enableShift(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['shifts'] }),
  });

  const importMutation = useMutation({
    mutationFn: (file: File) => api.importShiftsExcel(file),
    onSuccess: (data: any) => {
      setImportReport(data);
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
    },
    onError: (err: any) => setImportError(err.message),
  });

  const removeAssignmentMutation = useMutation({
    mutationFn: ({
      shiftId,
      assignmentId,
      data,
    }: {
      shiftId: string;
      assignmentId: string;
      data: any;
    }) => api.removeAssignment(shiftId, assignmentId, data),
    onSuccess: (res: any) => {
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
      queryClient.invalidateQueries({ queryKey: ['shiftHistory'] });
      setRemoveSuccess(res.message || 'Guard removed successfully');
      setRemoveError(null);
      setTimeout(() => {
        setRemoveModalData(null);
        setRemoveSuccess(null);
        setRemoveReason('');
      }, 1200);
    },
    onError: (err: any) => {
      setRemoveError(err.message || 'Failed to remove guard');
      setRemoveSuccess(null);
    },
  });

  const deleteShiftMutation = useMutation({
    mutationFn: ({ shiftId, reason }: { shiftId: string; reason?: string }) =>
      api.deleteShift(shiftId, { reason }),
    onSuccess: (res: any) => {
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
      queryClient.invalidateQueries({ queryKey: ['shiftHistory'] });
      setDeleteSuccess(res.message || 'Shift deleted and moved to Shift History');
      setDeleteError(null);
      setTimeout(() => {
        setDeleteModalShift(null);
        setDeleteSuccess(null);
        setDeleteReason('');
      }, 1200);
    },
    onError: (err: any) => {
      setDeleteError(err.message || 'Failed to delete shift');
      setDeleteSuccess(null);
    },
  });

  const assignedToDeletedShift = useMemo(() => {
    if (!deleteModalShift) return [];
    const assignments = deleteModalShift.shift_assignments || [];
    const map = new Map<string, string>();
    for (const a of assignments) {
      if (a.user?.name) {
        map.set(a.user.id || a.user.name, a.user.name);
      }
    }
    return Array.from(map.values());
  }, [deleteModalShift]);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) {
      setShiftFormError('Please select an operational branch');
      return;
    }
    setShiftFormError(null);
    createShiftMutation.mutate({
      name,
      branch_id: branchId,
      start_time: startTime,
      end_time: endTime,
      overtime_enabled: overtimeEnabled,
      overtime_limit_hours: overtimeEnabled ? Number(overtimeLimit) : 0,
      lunch_deduction_minutes: Number(lunchDeduction),
      is_active: true,
    });
  };

  const openEditModal = (shift: any) => {
    setEditModalShift(shift);
    setEditName(shift.name || '');
    setEditBranchId(shift.branch_id || shift.branch?.id || '');
    setEditStartTime(shift.start_time || '08:00');
    setEditEndTime(shift.end_time || '16:00');
    setEditLunchDeduction(String(shift.lunch_deduction_minutes ?? 0));
    setEditOvertimeEnabled(Boolean(shift.overtime_enabled));
    setEditOvertimeLimit(
      shift.overtime_limit_hours && shift.overtime_limit_hours > 0
        ? String(shift.overtime_limit_hours)
        : '4'
    );
    setEditFormError(null);
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModalShift) return;
    if (!editBranchId) {
      setEditFormError('Please select an operational branch');
      return;
    }
    const lunchMins = Number(editLunchDeduction);
    if (!Number.isInteger(lunchMins) || lunchMins < 0 || lunchMins > 180) {
      setEditFormError('Lunch deduction must be a whole number between 0 and 180 minutes');
      return;
    }
    setEditFormError(null);
    updateShiftMutation.mutate({
      id: editModalShift.id,
      data: {
        name: editName,
        branch_id: editBranchId,
        start_time: editStartTime,
        end_time: editEndTime,
        overtime_enabled: editOvertimeEnabled,
        overtime_limit_hours: editOvertimeEnabled ? Number(editOvertimeLimit) : 0,
        lunch_deduction_minutes: lunchMins,
      },
    });
  };

  const openAssignModal = (shift: any, prefillDate?: string) => {
    setAssignModalShift(shift);
    if (prefillDate) {
      setStartDate(prefillDate);
      setEndDate(addDaysPlainDate(prefillDate, 30));
    } else {
      const baseToday = toIsoDateString(new Date());
      setStartDate(baseToday);
      setEndDate(addDaysPlainDate(baseToday, 30));
    }
    setSelectedDays([1, 2, 3, 4, 5, 6, 0]);
    setSelectedUserId('');
    setAssignError(null);
    setAssignSuccess(null);
  };

  const handleAssignSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignModalShift) return;
    setAssignError(null);
    setAssignSuccess(null);

    const payload: any = {
      start_date: startDate,
      end_date: endDate,
      days_of_week: selectedDays.length === 7 ? null : selectedDays,
    };

    if (assignType === 'all') {
      payload.assign_all_branch = true;
    } else {
      if (!selectedUserId) {
        setAssignError('Please select an employee');
        return;
      }
      payload.user_id = selectedUserId;
    }

    assignMutation.mutate({
      shiftId: assignModalShift.id,
      data: payload,
    });
  };

  const handleDownloadTemplate = async () => {
    try {
      const blob = await api.downloadShiftTemplate();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'rsg-shifts-template.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      alert(`Download failed: ${err.message}`);
    }
  };

  // Week navigation helpers
  const weekDays = useMemo(() => {
    const days: Date[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(weekStartDate);
      d.setDate(weekStartDate.getDate() + i);
      days.push(d);
    }
    return days;
  }, [weekStartDate]);

  const weekRangeLabel = useMemo(() => {
    if (weekDays.length === 0) return '';
    const start = weekDays[0].toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    const end = weekDays[6].toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    return `${start} — ${end}`;
  }, [weekDays]);

  const prevWeek = () => {
    setWeekStartDate((prev) => {
      const next = new Date(prev);
      next.setDate(prev.getDate() - 7);
      return next;
    });
  };

  const nextWeek = () => {
    setWeekStartDate((prev) => {
      const next = new Date(prev);
      next.setDate(prev.getDate() + 7);
      return next;
    });
  };

  const goToToday = () => {
    setWeekStartDate(getMondayOfWeek(new Date()));
  };

  const todayStr = useMemo(() => toIsoDateString(new Date()), []);

  const columns: Column<any>[] = [
    {
      key: 'name',
      header: 'Shift Name & Site',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 600, color: 'var(--color-text)' }}>{row.name}</div>
          <div style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
            {row.branch?.name}
          </div>
        </div>
      ),
    },
    {
      key: 'schedule',
      header: 'Time Window',
      render: (row) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Clock size={14} style={{ color: 'var(--color-primary)' }} />
          <span style={{ fontFamily: 'monospace', fontWeight: 600, fontSize: '13px' }}>
            {formatShiftRangeInZone(row.start_time, row.end_time, extractBranchTimeZone(row))}
          </span>
        </div>
      ),
    },
    {
      key: 'assigned_guards',
      header: 'Assigned Employees',
      render: (row) => {
        const assignments = (row.shift_assignments || []).filter((a: any) => {
          const excluded = Array.isArray(a.excluded_dates) ? a.excluded_dates : [];
          return !excluded.includes(todayStr);
        });
        if (assignments.length === 0) {
          return (
            <span style={{ color: 'var(--color-text-dim)', fontSize: '12px', fontStyle: 'italic' }}>
              No guards assigned
            </span>
          );
        }
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {assignments.map((a: any) => (
              <div
                key={a.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12px',
                }}
              >
                <span
                  style={{
                    backgroundColor: 'rgba(59, 130, 246, 0.15)',
                    color: 'var(--color-primary)',
                    padding: '2px 8px',
                    borderRadius: 'var(--radius-sm)',
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <UserCheck size={12} />
                  {a.user?.name || 'Guard'}
                  <button
                    type="button"
                    onClick={() => {
                      setRemoveModalData({ shift: row, assignment: a, date: todayStr });
                      setRemoveScope('single_day');
                      setRemoveReason('');
                      setRemoveError(null);
                      setRemoveSuccess(null);
                    }}
                    title={`Remove ${a.user?.name || 'guard'} from shift`}
                    style={{
                      border: 'none',
                      background: 'none',
                      padding: '0 2px',
                      cursor: 'pointer',
                      color: 'var(--color-text-dim)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      marginLeft: '2px',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.color = 'var(--color-danger)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.color = 'var(--color-text-dim)';
                    }}
                  >
                    <X size={11} />
                  </button>
                </span>
                <span style={{ fontSize: '11px', color: 'var(--color-text-dim)' }}>
                  {String(a.start_date).slice(0, 10)}
                  {a.end_date ? ` to ${String(a.end_date).slice(0, 10)}` : ' (Ongoing)'}
                </span>
              </div>
            ))}
          </div>
        );
      },
    },
    {
      key: 'rules',
      header: 'Rules',
      render: (row) => (
        <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
          <div>Lunch: {row.lunch_deduction_minutes}m • OT: {row.overtime_enabled ? `${row.overtime_limit_hours}h max` : 'Disabled'}</div>
        </div>
      ),
    },
    {
      key: 'is_active',
      header: 'Status',
      render: (row) => (
        <span className={`badge ${row.is_active ? 'badge-success' : 'badge-danger'}`}>
          {row.is_active ? 'Active' : 'Disabled'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
          <Button
            size="sm"
            variant="primary"
            onClick={() => openAssignModal(row)}
            leftIcon={<UserCheck size={14} />}
          >
            Assign
          </Button>

          <Button
            size="sm"
            variant="secondary"
            onClick={() => openEditModal(row)}
            leftIcon={<Edit2 size={13} />}
          >
            Edit
          </Button>

          {row.is_active ? (
            <Button
              size="sm"
              variant="outline"
              style={{ color: 'var(--color-danger)', borderColor: 'rgba(239, 68, 68, 0.4)' }}
              onClick={() => disableMutation.mutate(row.id)}
              leftIcon={<Ban size={13} />}
            >
              Disable
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              style={{ color: 'var(--color-success)', borderColor: 'rgba(16, 185, 129, 0.4)' }}
              onClick={() => enableMutation.mutate(row.id)}
              leftIcon={<CheckCircle2 size={13} />}
            >
              Enable
            </Button>
          )}

          <Button
            size="sm"
            variant="outline"
            style={{ color: 'var(--color-danger)', borderColor: 'rgba(239, 68, 68, 0.4)' }}
            onClick={() => {
              setDeleteModalShift(row);
              setDeleteReason('');
              setDeleteError(null);
              setDeleteSuccess(null);
            }}
            leftIcon={<Trash2 size={13} />}
          >
            Delete
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <ErrorBanner message={shiftsError ? (shiftsError as any).message : null} />

      {/* Page Header */}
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
            Shifts & Rota Scheduling
          </h1>
          <p style={{ color: 'var(--color-text-muted)', margin: 0, fontSize: '14px' }}>
            Assign active employees to shifts across all sites, view the weekly rota schedule, and manage rosters.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          {/* View Switcher Toggle */}
          <div
            style={{
              display: 'flex',
              backgroundColor: 'var(--color-bg-darker)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
              padding: '3px',
              gap: '4px',
            }}
          >
            <button
              type="button"
              onClick={() => setViewMode('rota')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: 'var(--radius-sm)',
                border: 'none',
                backgroundColor: viewMode === 'rota' ? 'var(--color-primary)' : 'transparent',
                color: viewMode === 'rota' ? 'var(--color-text-on-primary)' : 'var(--color-text-muted)',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <CalendarDays size={14} />
              Weekly Rota
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: 'var(--radius-sm)',
                border: 'none',
                backgroundColor: viewMode === 'table' ? 'var(--color-primary)' : 'transparent',
                color: viewMode === 'table' ? 'var(--color-text-on-primary)' : 'var(--color-text-muted)',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <LayoutList size={14} />
              Shift List
            </button>
          </div>

          <Button
            variant="secondary"
            leftIcon={<History size={16} />}
            onClick={() => navigate('/shifts/history')}
          >
            Shift History
          </Button>
          <Button
            variant="secondary"
            leftIcon={<FileSpreadsheet size={16} />}
            onClick={() => setImportModalOpen(true)}
          >
            Import Excel
          </Button>
          <Button
            variant="primary"
            leftIcon={<Plus size={16} />}
            onClick={() => setCreateModalOpen(true)}
          >
            Create Shift
          </Button>
        </div>
      </div>

      {/* Filter / Search Bar & Week Navigation */}
      <Card>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ flex: 2, minWidth: '220px' }}>
              <Input
                placeholder="Search shifts by name..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div style={{ flex: 1, minWidth: '180px' }}>
              <select
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                style={{
                  width: '100%',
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
            </div>
          </div>

          {/* Week Navigator for Weekly Rota */}
          {viewMode === 'rota' && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingTop: '12px',
                borderTop: '1px solid var(--color-border)',
                flexWrap: 'wrap',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Button size="sm" variant="secondary" onClick={prevWeek} leftIcon={<ChevronLeft size={14} />}>
                  Previous
                </Button>
                <Button size="sm" variant="secondary" onClick={nextWeek} rightIcon={<ChevronRight size={14} />}>
                  Next
                </Button>
                <Button size="sm" variant="outline" onClick={goToToday}>
                  Today
                </Button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Calendar size={16} style={{ color: 'var(--color-primary)' }} />
                <span style={{ fontWeight: 700, fontSize: '15px', color: 'var(--color-text)' }}>
                  {weekRangeLabel}
                </span>
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* Main Content Area */}
      {viewMode === 'rota' ? (
        /* ─── WEEKLY ROTA SCHEDULE GRID ──────────────────────────────────── */
        <Card>
          {isLoading ? (
            <div style={{ padding: '40px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
              Loading rota schedule...
            </div>
          ) : shifts.length === 0 ? (
            <div style={{ padding: '40px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
              No shifts found. Click 'Create Shift' to set up your rota.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  minWidth: '950px',
                  fontSize: '13px',
                }}
              >
                <thead>
                  <tr style={{ borderBottom: '2px solid var(--color-border)' }}>
                    <th
                      style={{
                        padding: '12px 14px',
                        textAlign: 'left',
                        fontWeight: 700,
                        color: 'var(--color-text-muted)',
                        width: '240px',
                        backgroundColor: 'var(--color-bg-darker)',
                      }}
                    >
                      Shift & Site
                    </th>
                    {weekDays.map((dayDate) => {
                      const dStr = toIsoDateString(dayDate);
                      const isCurrentDay = dStr === todayStr;
                      const dayName = dayDate.toLocaleDateString('en-GB', { weekday: 'short' });
                      const dayNum = dayDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
                      return (
                        <th
                          key={dStr}
                          style={{
                            padding: '10px 8px',
                            textAlign: 'center',
                            fontWeight: 700,
                            backgroundColor: isCurrentDay
                              ? 'rgba(59, 130, 246, 0.12)'
                              : 'var(--color-bg-darker)',
                            borderLeft: '1px solid var(--color-border)',
                            color: isCurrentDay ? 'var(--color-primary)' : 'var(--color-text)',
                          }}
                        >
                          <div style={{ textTransform: 'uppercase', fontSize: '11px', letterSpacing: '0.5px' }}>
                            {dayName}
                          </div>
                          <div style={{ fontSize: '14px', fontWeight: 800, marginTop: '2px' }}>
                            {dayNum}
                          </div>
                          {isCurrentDay && (
                            <span
                              style={{
                                display: 'inline-block',
                                fontSize: '9px',
                                fontWeight: 800,
                                backgroundColor: 'var(--color-primary)',
                                color: 'var(--color-text-on-primary)',
                                padding: '1px 5px',
                                borderRadius: '4px',
                                marginTop: '2px',
                                letterSpacing: '0.5px',
                              }}
                            >
                              TODAY
                            </span>
                          )}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {shifts.map((shift: any) => (
                    <tr
                      key={shift.id}
                      style={{
                        borderBottom: '1px solid var(--color-border)',
                        transition: 'background 0.15s ease',
                      }}
                    >
                      {/* Shift Details Column */}
                      <td
                        style={{
                          padding: '12px 14px',
                          verticalAlign: 'top',
                          backgroundColor: 'var(--color-bg-darker)',
                        }}
                      >
                        <div style={{ fontWeight: 700, color: 'var(--color-text)', fontSize: '14px' }}>
                          {shift.name}
                        </div>
                        <div style={{ fontSize: '12px', color: 'var(--color-text-dim)', marginTop: '2px' }}>
                          {shift.branch?.name}
                        </div>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            fontSize: '12px',
                            color: 'var(--color-primary)',
                            marginTop: '4px',
                            fontFamily: 'monospace',
                            fontWeight: 600,
                          }}
                        >
                          <Clock size={12} />
                          <span>
                            {formatShiftRangeInZone(shift.start_time, shift.end_time, extractBranchTimeZone(shift))}
                          </span>
                        </div>
                        <div style={{ marginTop: '8px', display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={() => openAssignModal(shift)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '3px 8px',
                              fontSize: '11px',
                              fontWeight: 600,
                              borderRadius: 'var(--radius-sm)',
                              border: '1px solid var(--color-primary)',
                              backgroundColor: 'rgba(59, 130, 246, 0.08)',
                              color: 'var(--color-primary)',
                              cursor: 'pointer',
                            }}
                          >
                            <Plus size={11} />
                            Assign Guard
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(shift)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '3px 8px',
                              fontSize: '11px',
                              fontWeight: 600,
                              borderRadius: 'var(--radius-sm)',
                              border: '1px solid var(--color-border)',
                              backgroundColor: 'var(--color-surface)',
                              color: 'var(--color-text)',
                              cursor: 'pointer',
                            }}
                            title="Edit shift"
                          >
                            <Edit2 size={11} />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteModalShift(shift);
                              setDeleteReason('');
                              setDeleteError(null);
                              setDeleteSuccess(null);
                            }}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '3px 8px',
                              fontSize: '11px',
                              fontWeight: 600,
                              borderRadius: 'var(--radius-sm)',
                              border: '1px solid rgba(239, 68, 68, 0.4)',
                              backgroundColor: 'rgba(239, 68, 68, 0.08)',
                              color: 'var(--color-danger)',
                              cursor: 'pointer',
                            }}
                            title="Delete shift"
                          >
                            <Trash2 size={11} />
                            Delete
                          </button>
                        </div>
                      </td>

                      {/* 7 Day Columns */}
                      {weekDays.map((dayDate) => {
                        const dStr = toIsoDateString(dayDate);
                        const dayOfWeek = dayDate.getDay();
                        const isCurrentDay = dStr === todayStr;
                        const activeAssignments = (shift.shift_assignments || []).filter((a: any) =>
                          isAssignmentActiveOnDate(a, dStr, dayOfWeek)
                        );
                        const cellPermissions = (permissionsList as any[]).filter(
                          (p) =>
                            p.permission_date === dStr &&
                            p.status !== 'cancelled' &&
                            p.status !== 'rejected' &&
                            (p.shift_id === shift.id ||
                              (!p.shift_id &&
                                p.branch_id === shift.branch_id &&
                                activeAssignments.some((a: any) => a.user_id === p.user_id)))
                        );
                        const cellOvertimeCovers = (permissionsList as any[]).filter(
                          (p) =>
                            p.permission_date === dStr &&
                            p.status === 'assigned' &&
                            p.shift_id !== shift.id &&
                            activeAssignments.some((a: any) => a.user_id === p.assigned_guard_id)
                        );

                        return (
                          <td
                            key={dStr}
                            style={{
                              padding: '8px 6px',
                              verticalAlign: 'top',
                              borderLeft: '1px solid var(--color-border)',
                              backgroundColor: isCurrentDay ? 'rgba(59, 130, 246, 0.03)' : 'transparent',
                              minWidth: '100px',
                            }}
                          >
                            {activeAssignments.length > 0 ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                {activeAssignments.map((a: any) => (
                                  <div
                                    key={a.id}
                                    style={{
                                      backgroundColor: 'var(--color-bg-darker)',
                                      border: '1px solid var(--color-primary)',
                                      borderLeft: '3px solid var(--color-primary)',
                                      borderRadius: 'var(--radius-sm)',
                                      padding: '6px 8px',
                                      fontSize: '12px',
                                      color: 'var(--color-text)',
                                      boxShadow: '0 1px 3px rgba(0,0,0,0.15)',
                                    }}
                                    title={`${a.user?.name || 'Assigned Officer'} (${a.user?.email || ''})`}
                                  >
                                    <div
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: '4px',
                                      }}
                                    >
                                      <div
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: '5px',
                                          fontWeight: 700,
                                          color: 'var(--color-text)',
                                          overflow: 'hidden',
                                        }}
                                      >
                                        <User size={13} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />
                                        <span
                                          style={{
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            whiteSpace: 'nowrap',
                                          }}
                                        >
                                          {a.user?.name || 'Assigned Officer'}
                                        </span>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setRemoveModalData({ shift, assignment: a, date: dStr });
                                          setRemoveScope('single_day');
                                          setRemoveReason('');
                                          setRemoveError(null);
                                          setRemoveSuccess(null);
                                        }}
                                        title={`Remove ${a.user?.name || 'guard'} from shift`}
                                        style={{
                                          border: 'none',
                                          background: 'none',
                                          color: 'var(--color-text-dim)',
                                          cursor: 'pointer',
                                          padding: '1px 3px',
                                          borderRadius: '3px',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          transition: 'all 0.15s ease',
                                        }}
                                        onMouseEnter={(e) => {
                                          e.currentTarget.style.color = 'var(--color-danger)';
                                          e.currentTarget.style.backgroundColor = 'rgba(239, 68, 68, 0.15)';
                                        }}
                                        onMouseLeave={(e) => {
                                          e.currentTarget.style.color = 'var(--color-text-dim)';
                                          e.currentTarget.style.backgroundColor = 'transparent';
                                        }}
                                      >
                                        <X size={12} />
                                      </button>
                                    </div>
                                    <div
                                      style={{
                                        fontSize: '10px',
                                        color: 'var(--color-text-dim)',
                                        marginTop: '2px',
                                        fontFamily: 'monospace',
                                      }}
                                    >
                                      {formatShiftRangeInZone(shift.start_time, shift.end_time, extractBranchTimeZone(shift))}
                                    </div>
                                  </div>
                                ))}
                                {cellPermissions.map((p: any) => {
                                  const isAssigned = p.status === 'assigned';
                                  const isNeedsAdmin = p.status === 'needs_admin';
                                  const isResolved = p.status === 'resolved';
                                  const badgeColor = isAssigned
                                    ? 'var(--color-success)'
                                    : isNeedsAdmin
                                    ? 'var(--color-danger)'
                                    : isResolved
                                    ? 'var(--color-info)'
                                    : 'var(--color-warning)';
                                  const badgeBg = isAssigned
                                    ? 'var(--color-success-bg)'
                                    : isNeedsAdmin
                                    ? 'var(--color-danger-bg)'
                                    : isResolved
                                    ? 'var(--color-info-bg)'
                                    : 'var(--color-warning-bg)';
                                  return (
                                    <div
                                      key={`perm-${p.id}`}
                                      onClick={() => navigate('/permissions')}
                                      title={`Permission (${p.request_number}): ${p.reason}`}
                                      style={{
                                        backgroundColor: badgeBg,
                                        border: `1px solid ${badgeColor}`,
                                        borderRadius: 'var(--radius-sm)',
                                        padding: '4px 6px',
                                        fontSize: '10px',
                                        color: badgeColor,
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                        lineHeight: 1.35,
                                      }}
                                    >
                                      <div>
                                        Perm {formatShiftRangeInZone(p.start_time, p.end_time, extractBranchTimeZone(shift))} ({p.hours}h)
                                      </div>
                                      <div style={{ color: 'var(--color-text)' }}>
                                        {isAssigned
                                          ? `Cover: ${p.assigned_guard_name || 'Assigned'}${
                                              p.assignment_source === 'guard_accepted' ? ' (OT)' : ''
                                            }`
                                          : isNeedsAdmin
                                          ? 'Needs Admin Assign'
                                          : isResolved
                                          ? 'Resolved by Admin'
                                          : 'Awaiting Guard'}
                                      </div>
                                    </div>
                                  );
                                })}
                                {cellOvertimeCovers.map((p: any) => (
                                  <div
                                    key={`ot-${p.id}`}
                                    onClick={() => navigate('/permissions')}
                                    title={`Overtime cover for ${p.guard_name} (${p.request_number})`}
                                    style={{
                                      backgroundColor: 'var(--color-success-bg)',
                                      border: '1px solid var(--color-success)',
                                      borderRadius: 'var(--radius-sm)',
                                      padding: '4px 6px',
                                      fontSize: '10px',
                                      color: 'var(--color-success)',
                                      fontWeight: 600,
                                      cursor: 'pointer',
                                      lineHeight: 1.35,
                                    }}
                                  >
                                    <div>
                                      OT Cover {formatShiftRangeInZone(p.start_time, p.end_time, extractBranchTimeZone(shift))}
                                    </div>
                                    <div style={{ color: 'var(--color-text)' }}>
                                      For: {p.guard_name}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div
                                onClick={() => openAssignModal(shift, dStr)}
                                style={{
                                  height: '50px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  borderRadius: 'var(--radius-sm)',
                                  border: '1px dashed transparent',
                                  cursor: 'pointer',
                                  color: 'var(--color-text-dim)',
                                  transition: 'all 0.15s ease',
                                }}
                                onMouseEnter={(e) => {
                                  e.currentTarget.style.borderColor = 'var(--color-border)';
                                  e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.02)';
                                }}
                                onMouseLeave={(e) => {
                                  e.currentTarget.style.borderColor = 'transparent';
                                  e.currentTarget.style.backgroundColor = 'transparent';
                                }}
                                title={`Click to assign guard on ${dStr}`}
                              >
                                <span style={{ fontSize: '11px', opacity: 0.5 }}>—</span>
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        /* ─── SHIFTS TABLE VIEW ───────────────────────────────────────────── */
        <Table
          columns={columns}
          data={shifts}
          keyExtractor={(item) => item.id}
          isLoading={isLoading}
          emptyMessage="No shifts found. Click 'Create Shift' to set up your rota."
        />
      )}

      {/* Create Shift Modal */}
      <Modal
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        title="Create Operational Shift"
      >
        <form onSubmit={handleCreateSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {shiftFormError && (
            <div style={{ padding: '10px', backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: 'var(--radius-md)', fontSize: '13px' }}>
              {shiftFormError}
            </div>
          )}

          <Input
            label="Shift Name"
            placeholder="e.g. Night Gate Patrol 8h"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-muted)' }}>
              Operational Branch
            </label>
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              required
              style={{
                width: '100%',
                height: '40px',
                backgroundColor: 'var(--color-bg-darker)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--color-text)',
                padding: '0 12px',
                fontSize: '14px',
              }}
            >
              <option value="">Select Branch...</option>
              {allBranches.map((b: any) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <Input
              label="Start Time (HH:mm)"
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              required
            />
            <Input
              label="End Time (HH:mm)"
              type="time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              required
            />
          </div>
          {branchId && (() => {
            const selectedBranch = allBranches.find((b: any) => b.id === branchId);
            if (!selectedBranch) return null;
            return (
              <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginTop: '-8px' }}>
                Times are in {formatZoneDisplay(extractBranchTimeZone(selectedBranch))}
              </div>
            );
          })()}

          <Input
            label="Lunch Deduction (min)"
            type="number"
            value={lunchDeduction}
            onChange={(e) => setLunchDeduction(e.target.value)}
            required
          />

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="checkbox"
              id="otEnabled"
              checked={overtimeEnabled}
              onChange={(e) => setOvertimeEnabled(e.target.checked)}
              style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)' }}
            />
            <label htmlFor="otEnabled" style={{ fontSize: '13px', color: 'var(--color-text)' }}>
              Overtime Enabled
            </label>
          </div>

          {overtimeEnabled && (
            <Input
              label="Overtime Limit (1-50 Hours)"
              type="number"
              min="1"
              max="50"
              value={overtimeLimit}
              onChange={(e) => setOvertimeLimit(e.target.value)}
              required
            />
          )}

          {/* Welfare Check Setting */}
          <div
            style={{
              padding: '12px 14px',
              backgroundColor: 'var(--color-bg-darker)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input
                  type="checkbox"
                  id="welfareEnabled"
                  checked={welfareEnabled}
                  onChange={(e) => setWelfareEnabled(e.target.checked)}
                  style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)', cursor: 'pointer' }}
                />
                <label
                  htmlFor="welfareEnabled"
                  style={{
                    fontSize: '13px',
                    fontWeight: 600,
                    color: 'var(--color-text)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <HeartPulse size={15} style={{ color: 'var(--color-primary)' }} />
                  Welfare Safety Checks
                </label>
              </div>
              <span style={{ fontSize: '11px', color: 'var(--color-text-dim)' }}>
                10m response window
              </span>
            </div>

            {welfareEnabled && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: welfareInterval === 'custom' ? '1fr 1fr' : '1fr',
                  gap: '10px',
                  marginTop: '2px',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
                    Check Interval
                  </label>
                  <select
                    value={welfareInterval}
                    onChange={(e) => setWelfareInterval(e.target.value)}
                    style={{
                      height: '38px',
                      backgroundColor: 'var(--color-surface)',
                      border: '1px solid var(--color-border)',
                      borderRadius: 'var(--radius-md)',
                      color: 'var(--color-text)',
                      padding: '0 10px',
                      fontSize: '13px',
                    }}
                  >
                    <option value="30">Every 30 Minutes</option>
                    <option value="60">Every 60 Minutes (1 Hour)</option>
                    <option value="90">Every 90 Minutes (1.5 Hours)</option>
                    <option value="120">Every 120 Minutes (2 Hours)</option>
                    <option value="custom">Custom Interval...</option>
                  </select>
                </div>

                {welfareInterval === 'custom' && (
                  <Input
                    label="Custom Interval (Minutes)"
                    type="number"
                    min="5"
                    max="720"
                    placeholder="e.g. 45"
                    value={customWelfareInterval}
                    onChange={(e) => setCustomWelfareInterval(e.target.value)}
                    required
                  />
                )}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
            <Button type="button" variant="secondary" onClick={() => setCreateModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={createShiftMutation.isPending}>
              Create Shift
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Shift Modal */}
      <Modal
        isOpen={!!editModalShift}
        onClose={() => setEditModalShift(null)}
        title={`Edit Shift: ${editModalShift?.name || ''}`}
      >
        <form onSubmit={handleEditSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {editFormError && (
            <div style={{ padding: '10px', backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: 'var(--radius-md)', fontSize: '13px' }}>
              {editFormError}
            </div>
          )}

          <Input
            label="Shift Name"
            placeholder="e.g. Night Gate Patrol 8h"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            required
          />

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-muted)' }}>
              Operational Branch
            </label>
            <select
              value={editBranchId}
              onChange={(e) => setEditBranchId(e.target.value)}
              required
              style={{
                width: '100%',
                height: '40px',
                backgroundColor: 'var(--color-bg-darker)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--color-text)',
                padding: '0 12px',
                fontSize: '14px',
              }}
            >
              <option value="">Select Branch...</option>
              {allBranches.map((b: any) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <Input
              label="Start Time (HH:mm)"
              type="time"
              value={editStartTime}
              onChange={(e) => setEditStartTime(e.target.value)}
              required
            />
            <Input
              label="End Time (HH:mm)"
              type="time"
              value={editEndTime}
              onChange={(e) => setEditEndTime(e.target.value)}
              required
            />
          </div>
          {editBranchId && (() => {
            const selectedBranch =
              allBranches.find((b: any) => b.id === editBranchId) || editModalShift?.branch;
            if (!selectedBranch) return null;
            return (
              <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginTop: '-8px' }}>
                Times are in {formatZoneDisplay(extractBranchTimeZone(selectedBranch))}
              </div>
            );
          })()}

          <Input
            label="Lunch Deduction (min)"
            type="number"
            min="0"
            max="180"
            value={editLunchDeduction}
            onChange={(e) => setEditLunchDeduction(e.target.value)}
            required
          />

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="checkbox"
              id="editOtEnabled"
              checked={editOvertimeEnabled}
              onChange={(e) => setEditOvertimeEnabled(e.target.checked)}
              style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)' }}
            />
            <label htmlFor="editOtEnabled" style={{ fontSize: '13px', color: 'var(--color-text)' }}>
              Overtime Enabled
            </label>
          </div>

          {editOvertimeEnabled && (
            <Input
              label="Overtime Limit (1-50 Hours)"
              type="number"
              min="1"
              max="50"
              value={editOvertimeLimit}
              onChange={(e) => setEditOvertimeLimit(e.target.value)}
              required
            />
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
            <Button type="button" variant="secondary" onClick={() => setEditModalShift(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={updateShiftMutation.isPending}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Assign Shift Modal */}
      <Modal
        isOpen={!!assignModalShift}
        onClose={() => setAssignModalShift(null)}
        title={`Assign Shift: ${assignModalShift?.name}`}
      >
        <form onSubmit={handleAssignSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {assignError && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px', backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: 'var(--radius-md)', fontSize: '13px' }}>
              <AlertTriangle size={16} />
              <span>{assignError}</span>
            </div>
          )}

          {assignSuccess && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px', backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)', borderRadius: 'var(--radius-md)', fontSize: '13px' }}>
              <CheckCircle2 size={16} />
              <span>{assignSuccess}</span>
            </div>
          )}

          <div style={{ display: 'flex', gap: '12px' }}>
            <Button
              type="button"
              variant={assignType === 'single' ? 'primary' : 'secondary'}
              size="sm"
              style={{ flex: 1 }}
              onClick={() => setAssignType('single')}
            >
              Single Employee
            </Button>
            <Button
              type="button"
              variant={assignType === 'all' ? 'primary' : 'secondary'}
              size="sm"
              style={{ flex: 1 }}
              onClick={() => setAssignType('all')}
            >
              All Branch Guards
            </Button>
          </div>

          {assignType === 'single' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-muted)' }}>
                Select Employee *
              </label>
              <select
                value={usersOnLeaveInRange.has(selectedUserId) ? '' : selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                required
                style={{
                  width: '100%',
                  height: '40px',
                  backgroundColor: 'var(--color-bg-darker)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  color: 'var(--color-text)',
                  padding: '0 12px',
                  fontSize: '14px',
                }}
              >
                <option value="">Select Employee...</option>
                {availableEmployeesForAssign.map((e: any) => (
                  <option key={e.id} value={e.id}>
                    {e.name} ({e.email})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div style={{ padding: '12px', backgroundColor: 'var(--color-bg-darker)', borderRadius: 'var(--radius-md)', fontSize: '13px', color: 'var(--color-text-muted)' }}>
              Will assign this shift to all active guards assigned to branch <strong>{assignModalShift?.branch?.name}</strong>.
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <Input
              label="Start Date"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              required
            />
            <Input
              label="End Date"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              required
            />
          </div>

          {assignModalShift && (
            <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginTop: '-8px' }}>
              Shift window: <strong>{formatShiftRangeInZone(assignModalShift.start_time, assignModalShift.end_time, extractBranchTimeZone(assignModalShift))}</strong>{' '}
              — Times are in {formatZoneDisplay(extractBranchTimeZone(assignModalShift))}
            </div>
          )}

          {/* Days of Week Selector */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-muted)' }}>
                Days of Week
              </label>
              <button
                type="button"
                onClick={() => setSelectedDays([1, 2, 3, 4, 5, 6, 0])}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--color-primary)',
                  fontSize: '11px',
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                Select All 7 Days
              </button>
            </div>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {[
                { label: 'Mon', value: 1 },
                { label: 'Tue', value: 2 },
                { label: 'Wed', value: 3 },
                { label: 'Thu', value: 4 },
                { label: 'Fri', value: 5 },
                { label: 'Sat', value: 6 },
                { label: 'Sun', value: 0 },
              ].map((day) => {
                const isSelected = selectedDays.includes(day.value);
                return (
                  <button
                    key={day.value}
                    type="button"
                    onClick={() => {
                      if (isSelected) {
                        if (selectedDays.length > 1) {
                          setSelectedDays(selectedDays.filter((d) => d !== day.value));
                        }
                      } else {
                        setSelectedDays([...selectedDays, day.value]);
                      }
                    }}
                    style={{
                      flex: 1,
                      minWidth: '40px',
                      padding: '8px 4px',
                      borderRadius: 'var(--radius-md)',
                      border: isSelected ? '1px solid var(--color-primary)' : '1px solid var(--color-border)',
                      backgroundColor: isSelected ? 'var(--color-primary)' : 'var(--color-bg-darker)',
                      color: isSelected ? 'var(--color-text-on-primary)' : 'var(--color-text)',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    {day.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
            <Button type="button" variant="secondary" onClick={() => setAssignModalShift(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={assignMutation.isPending}>
              Confirm Assignment
            </Button>
          </div>
        </form>
      </Modal>

      {/* Excel Import Modal */}
      <Modal
        isOpen={importModalOpen}
        onClose={() => {
          setImportModalOpen(false);
          setImportReport(null);
          setImportError(null);
        }}
        title="Import Rota from Excel (.xlsx)"
        maxWidth="600px"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div
            style={{
              padding: '16px',
              backgroundColor: 'var(--color-bg-darker)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div>
              <div style={{ fontWeight: 600 }}>Download Demo Template</div>
              <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
                Pre-formatted workbook with valid column headers
              </div>
            </div>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<Download size={14} />}
              onClick={handleDownloadTemplate}
            >
              Template (.xlsx)
            </Button>
          </div>

          <div
            style={{
              border: '2px dashed var(--color-border)',
              borderRadius: 'var(--radius-lg)',
              padding: '32px 16px',
              textAlign: 'center',
            }}
          >
            <Upload size={32} style={{ color: 'var(--color-primary)', margin: '0 auto 8px auto' }} />
            <div style={{ fontWeight: 600, marginBottom: '4px' }}>Choose your .xlsx spreadsheet</div>
            <input
              type="file"
              accept=".xlsx,.xls"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              style={{ marginTop: '8px' }}
            />
          </div>

          {importError && (
            <div style={{ padding: '10px', backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: 'var(--radius-md)', fontSize: '13px' }}>
              {importError}
            </div>
          )}

          {importReport && (
            <div style={{ padding: '16px', backgroundColor: 'var(--color-bg-darker)', borderRadius: 'var(--radius-md)', fontSize: '13px' }}>
              <div style={{ fontWeight: 600, marginBottom: '6px', color: 'var(--color-success)' }}>
                Import Completed: {importReport.importedCount} created / {importReport.failedCount} failed
              </div>
              {importReport.warnings?.length > 0 && (
                <div
                  style={{
                    marginTop: '8px',
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-warning-bg)',
                    border: '1px solid var(--color-warning)',
                    color: 'var(--color-warning)',
                    fontSize: '12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                  }}
                >
                  {importReport.warnings.map((warning: string, idx: number) => (
                    <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600 }}>
                      <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                      <span>{warning}</span>
                    </div>
                  ))}
                </div>
              )}
              {importReport.errors?.length > 0 && (
                <div style={{ marginTop: '8px', color: 'var(--color-danger)' }}>
                  <strong>Errors report:</strong>
                  {importReport.errors.map((err: any, idx: number) => (
                    <div key={idx} style={{ marginTop: '4px', fontSize: '12px' }}>
                      Row {err.row}: {err.errors.join(', ')}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setImportModalOpen(false);
                setImportReport(null);
                setImportError(null);
              }}
            >
              Close
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={!selectedFile}
              isLoading={importMutation.isPending}
              onClick={() => selectedFile && importMutation.mutate(selectedFile)}
            >
              Upload & Import
            </Button>
          </div>
        </div>
      </Modal>

      {/* ─── REMOVE GUARD FROM SHIFT MODAL ──────────────────────────── */}
      <Modal
        isOpen={Boolean(removeModalData)}
        onClose={() => {
          setRemoveModalData(null);
          setRemoveError(null);
          setRemoveSuccess(null);
          setRemoveReason('');
        }}
        title="Remove Guard from Shift"
        maxWidth="500px"
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <Button
              variant="ghost"
              onClick={() => {
                setRemoveModalData(null);
                setRemoveError(null);
                setRemoveSuccess(null);
                setRemoveReason('');
              }}
              disabled={removeAssignmentMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="outline"
              style={{
                color: 'var(--color-danger)',
                borderColor: 'var(--color-danger)',
                backgroundColor: 'rgba(239, 68, 68, 0.1)',
              }}
              isLoading={removeAssignmentMutation.isPending}
              onClick={() => {
                if (!removeModalData) return;
                removeAssignmentMutation.mutate({
                  shiftId: removeModalData.shift.id,
                  assignmentId: removeModalData.assignment.id,
                  data: {
                    scope: removeScope,
                    date: removeModalData.date,
                    reason: removeReason.trim() || null,
                  },
                });
              }}
            >
              Remove Guard
            </Button>
          </div>
        }
      >
        {removeModalData && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {removeError && (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid var(--color-danger)',
                  color: 'var(--color-danger)',
                  fontSize: '13px',
                }}
              >
                {removeError}
              </div>
            )}

            {removeSuccess && (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'rgba(16, 185, 129, 0.12)',
                  border: '1px solid var(--color-success)',
                  color: 'var(--color-success)',
                  fontSize: '13px',
                }}
              >
                {removeSuccess}
              </div>
            )}

            <div style={{ fontSize: '15px', color: 'var(--color-text)', lineHeight: 1.5 }}>
              Remove <strong>{removeModalData.assignment.user?.name || 'this guard'}</strong> from{' '}
              <strong>{removeModalData.shift.name}</strong>?
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '13px',
                color: 'var(--color-text-dim)',
                backgroundColor: 'var(--color-bg-darker)',
                padding: '8px 12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--color-border)',
              }}
            >
              <Calendar size={14} style={{ color: 'var(--color-primary)' }} />
              <span>
                Selected Date: <strong>{removeModalData.date}</strong>
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text)' }}>
                Select Removal Option:
              </div>

              {/* Option 1: Only this day */}
              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                  padding: '12px',
                  borderRadius: 'var(--radius-md)',
                  border: `1px solid ${removeScope === 'single_day' ? 'var(--color-primary)' : 'var(--color-border)'}`,
                  backgroundColor: removeScope === 'single_day' ? 'rgba(59, 130, 246, 0.08)' : 'var(--color-bg-darker)',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="radio"
                  name="removeScope"
                  value="single_day"
                  checked={removeScope === 'single_day'}
                  onChange={() => setRemoveScope('single_day')}
                  style={{ marginTop: '3px' }}
                />
                <div>
                  <div style={{ fontWeight: 600, fontSize: '13px', color: 'var(--color-text)' }}>
                    Only this day ({removeModalData.date})
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--color-text-dim)', marginTop: '2px' }}>
                    Removes the guard from the rota for this specific day only. Past days and other scheduled days remain intact.
                  </div>
                </div>
              </label>

              {/* Option 2: This day and all coming days */}
              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                  padding: '12px',
                  borderRadius: 'var(--radius-md)',
                  border: `1px solid ${removeScope === 'future_days' ? 'var(--color-primary)' : 'var(--color-border)'}`,
                  backgroundColor: removeScope === 'future_days' ? 'rgba(59, 130, 246, 0.08)' : 'var(--color-bg-darker)',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="radio"
                  name="removeScope"
                  value="future_days"
                  checked={removeScope === 'future_days'}
                  onChange={() => setRemoveScope('future_days')}
                  style={{ marginTop: '3px' }}
                />
                <div>
                  <div style={{ fontWeight: 600, fontSize: '13px', color: 'var(--color-text)' }}>
                    This day and all coming days (From {removeModalData.date} onwards)
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--color-text-dim)', marginTop: '2px' }}>
                    Removes the guard starting today into all upcoming days. Past days are kept as they are.
                  </div>
                </div>
              </label>
            </div>

            <Input
              label="Reason for removal (optional)"
              placeholder="e.g., Guard unavailable, reassigned, personal leave..."
              value={removeReason}
              onChange={(e) => setRemoveReason(e.target.value)}
            />
          </div>
        )}
      </Modal>

      {/* ─── DELETE SHIFT MODAL ─────────────────────────────────────── */}
      <Modal
        isOpen={Boolean(deleteModalShift)}
        onClose={() => {
          setDeleteModalShift(null);
          setDeleteError(null);
          setDeleteSuccess(null);
          setDeleteReason('');
        }}
        title="Delete Shift"
        maxWidth="500px"
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <Button
              variant="ghost"
              onClick={() => {
                setDeleteModalShift(null);
                setDeleteError(null);
                setDeleteSuccess(null);
                setDeleteReason('');
              }}
              disabled={deleteShiftMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="outline"
              style={{
                color: 'var(--color-danger)',
                borderColor: 'var(--color-danger)',
                backgroundColor: 'rgba(239, 68, 68, 0.1)',
              }}
              isLoading={deleteShiftMutation.isPending}
              onClick={() => {
                if (!deleteModalShift) return;
                deleteShiftMutation.mutate({
                  shiftId: deleteModalShift.id,
                  reason: deleteReason.trim() || undefined,
                });
              }}
            >
              Delete Shift
            </Button>
          </div>
        }
      >
        {deleteModalShift && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {deleteError && (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid var(--color-danger)',
                  color: 'var(--color-danger)',
                  fontSize: '13px',
                }}
              >
                {deleteError}
              </div>
            )}

            {deleteSuccess && (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'rgba(16, 185, 129, 0.12)',
                  border: '1px solid var(--color-success)',
                  color: 'var(--color-success)',
                  fontSize: '13px',
                }}
              >
                {deleteSuccess}
              </div>
            )}

            <div style={{ fontSize: '15px', color: 'var(--color-text)', lineHeight: 1.5 }}>
              Are you sure you want to delete shift <strong>'{deleteModalShift.name}'</strong>?
            </div>

            <div style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
              This shift will not be deleted from the database. It will be marked as deleted, hidden from the rota and the mobile app, and preserved in the Shift History page where it can be restored anytime.
            </div>

            {/* Warning if guards are assigned */}
            {assignedToDeletedShift.length > 0 && (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--color-warning-bg)',
                  border: '1px solid var(--color-warning)',
                  color: 'var(--color-warning)',
                  fontSize: '13px',
                  lineHeight: 1.5,
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '8px',
                }}
              >
                <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>
                  <strong>Warning:</strong> The following {assignedToDeletedShift.length === 1 ? 'guard is' : 'guards are'} currently assigned to this shift:{' '}
                  <strong>{assignedToDeletedShift.join(', ')}</strong>. Deleting this shift will remove it from the rota and their mobile app.
                </div>
              </div>
            )}

            <Input
              label="Reason for deletion (optional)"
              placeholder="e.g., Client cancelled contract, site maintenance..."
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
            />
          </div>
        )}
      </Modal>
    </div>
  );
};
