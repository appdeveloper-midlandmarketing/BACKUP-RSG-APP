import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CalendarDays,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileSpreadsheet,
  History,
  Lock,
  RefreshCw,
  Unlock,
} from 'lucide-react';
import { api } from '../../../api/client';
import { useAuth } from '../../../context/AuthContext';
import { Button } from '../../../components/common/Button';
import { Card } from '../../../components/common/Card';
import { ErrorBanner } from '../../../components/common/ErrorBanner';
import { Table, type Column } from '../../../components/common/Table';
import { timesheetsApi } from '../api';
import type {
  Timesheet,
  TimesheetCorrection,
  TimesheetHistoryEntry,
  TimesheetsListResponse,
} from '../types';
import { TimesheetStatusBadge } from '../components/StatusBadge';
import { DailyBreakdownTable } from '../components/DailyBreakdownTable';
import { HistoryModal } from '../components/HistoryModal';
import { UnlockModal } from '../components/UnlockModal';
import { CorrectionsTab } from '../components/CorrectionsTab';

function getMondayOfDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  const diff = dow === 0 ? 6 : dow - 1;
  dt.setUTCDate(dt.getUTCDate() - diff);
  return dt.toISOString().slice(0, 10);
}

function shiftPlainDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function getCurrentMonday(): string {
  return getMondayOfDate(new Date().toISOString().slice(0, 10));
}

export const TimesheetsPage: React.FC = () => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'timesheets' | 'corrections'>('timesheets');

  // Metadata
  const [branches, setBranches] = useState<{ id: string; name: string; timezone?: string }[]>([]);
  const [employees, setEmployees] = useState<
    { id: string; name: string; email: string; branch_id?: string | null }[]
  >([]);

  // Filters
  const [weekStart, setWeekStart] = useState<string>(getCurrentMonday());
  const [selectedBranchId, setSelectedBranchId] = useState<string>(user?.branch_id || '');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Timesheets data
  const [data, setData] = useState<TimesheetsListResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<string[]>([]);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [bulkApproving, setBulkApproving] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'csv' | 'xlsx' | null>(null);

  // Corrections data
  const [corrections, setCorrections] = useState<TimesheetCorrection[]>([]);
  const [correctionsLoading, setCorrectionsLoading] = useState(false);
  const [pendingCorrectionsCount, setPendingCorrectionsCount] = useState(0);
  const [correctionStatusFilter, setCorrectionStatusFilter] = useState<string>('pending');

  // Modals
  const [historyTarget, setHistoryTarget] = useState<Timesheet | null>(null);
  const [historyEntries, setHistoryEntries] = useState<TimesheetHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [unlockTarget, setUnlockTarget] = useState<Timesheet | null>(null);

  // Load branches & employees once
  useEffect(() => {
    const loadMeta = async () => {
      try {
        const bRes = await api.getBranches({ limit: 200 });
        const bList = Array.isArray(bRes) ? bRes : bRes?.items || bRes?.branches || [];
        setBranches(bList);
        if (!selectedBranchId && user?.branch_id) {
          setSelectedBranchId(user.branch_id);
        }
      } catch (err) {
        console.error('Failed to load branches', err);
      }

      try {
        const empRes = await api.getEmployees({ limit: 300, status: 'active' });
        const list =
          empRes?.items ||
          empRes?.employees ||
          empRes?.users ||
          (Array.isArray(empRes) ? empRes : []);
        setEmployees(list);
      } catch (err) {
        console.error('Failed to load employees', err);
      }
    };
    loadMeta();
  }, [user?.branch_id]);

  const filteredEmployees = useMemo(() => {
    if (!selectedBranchId) return employees;
    return employees.filter((e) => e.branch_id === selectedBranchId);
  }, [employees, selectedBranchId]);

  const loadTimesheets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await timesheetsApi.getTimesheets({
        week_start: weekStart,
        branch_id: selectedBranchId || undefined,
        user_id: selectedEmployeeId || undefined,
        status: statusFilter,
      });
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Failed to load weekly timesheets');
    } finally {
      setLoading(false);
    }
  }, [weekStart, selectedBranchId, selectedEmployeeId, statusFilter]);

  const loadCorrections = useCallback(async () => {
    setCorrectionsLoading(true);
    try {
      const [listRes, pendingRes] = await Promise.all([
        timesheetsApi.getCorrections({
          status: correctionStatusFilter,
          branch_id: selectedBranchId || undefined,
          limit: 100,
        }),
        timesheetsApi.getCorrections({
          status: 'pending',
          branch_id: selectedBranchId || undefined,
          limit: 1,
        }),
      ]);
      setCorrections(listRes.corrections || []);
      setPendingCorrectionsCount(pendingRes.total || 0);
    } catch (err: any) {
      setError(err.message || 'Failed to load correction requests');
    } finally {
      setCorrectionsLoading(false);
    }
  }, [correctionStatusFilter, selectedBranchId]);

  useEffect(() => {
    loadTimesheets();
  }, [loadTimesheets]);

  useEffect(() => {
    loadCorrections();
  }, [loadCorrections]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleOpenHistory = async (ts: Timesheet) => {
    setHistoryTarget(ts);
    setHistoryEntries(ts.history || []);
    setHistoryLoading(true);
    try {
      const entries = await timesheetsApi.getTimesheetHistory(ts.id);
      setHistoryEntries(entries);
    } catch (err: any) {
      setError(err.message || 'Failed to fetch history');
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleApprove = async (ts: Timesheet) => {
    setActioningId(ts.id);
    setError(null);
    setBannerNotice(null);
    try {
      await timesheetsApi.approveTimesheet(ts.id);
      setBannerNotice(`Approved ${ts.user_name}'s timesheet for ${ts.week_start}.`);
      await loadTimesheets();
    } catch (err: any) {
      setError(err.message || 'Failed to approve timesheet');
    } finally {
      setActioningId(null);
    }
  };

  const handleLock = async (ts: Timesheet) => {
    setActioningId(ts.id);
    setError(null);
    setBannerNotice(null);
    try {
      await timesheetsApi.lockTimesheet(ts.id);
      setBannerNotice(`Locked ${ts.user_name}'s timesheet for ${ts.week_start}.`);
      await loadTimesheets();
    } catch (err: any) {
      setError(err.message || 'Failed to lock timesheet');
    } finally {
      setActioningId(null);
    }
  };

  const handleUnlockConfirm = async (id: string, reason: string) => {
    setError(null);
    setBannerNotice(null);
    await timesheetsApi.unlockTimesheet(id, reason);
    setBannerNotice('Timesheet unlocked and returned to open status.');
    await loadTimesheets();
  };

  const handleBulkApprove = async () => {
    const branchIdToApprove = selectedBranchId || (branches.length === 1 ? branches[0].id : '');
    if (!branchIdToApprove) {
      setError('Please select a branch before running Bulk Approve Branch Week.');
      return;
    }

    setBulkApproving(true);
    setError(null);
    setBannerNotice(null);
    try {
      const res = await timesheetsApi.bulkApproveBranchWeek({
        branch_id: branchIdToApprove,
        week_start: weekStart,
      });
      setBannerNotice(
        `Bulk approval complete: ${res.approved_count} approved, ${res.skipped_count} skipped.`
      );
      await loadTimesheets();
    } catch (err: any) {
      setError(err.message || 'Bulk approve failed');
    } finally {
      setBulkApproving(false);
    }
  };

  const handleExport = async (format: 'csv' | 'xlsx') => {
    setExportingFormat(format);
    setError(null);
    try {
      await timesheetsApi.downloadExport({
        format,
        week_start: weekStart,
        branch_id: selectedBranchId || undefined,
        user_id: selectedEmployeeId || undefined,
      });
    } catch (err: any) {
      setError(err.message || `Failed to export ${format.toUpperCase()}`);
    } finally {
      setExportingFormat(null);
    }
  };

  const handleApproveCorrection = async (id: string, note?: string) => {
    await timesheetsApi.approveCorrection(id, note);
    setBannerNotice('Correction approved and timesheet hours recalculated.');
    await Promise.all([loadCorrections(), loadTimesheets()]);
  };

  const handleRejectCorrection = async (id: string, note: string) => {
    await timesheetsApi.rejectCorrection(id, note);
    setBannerNotice('Correction request rejected.');
    await Promise.all([loadCorrections(), loadTimesheets()]);
  };

  const columns: Column<Timesheet>[] = [
    {
      key: 'employee',
      header: 'Employee',
      render: (ts) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleExpand(ts.id);
            }}
            style={{
              color: 'var(--color-text-muted)',
              display: 'inline-flex',
              alignItems: 'center',
              padding: '2px',
            }}
            title="Toggle daily breakdown"
          >
            {expandedIds.includes(ts.id) ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          </button>
          <div>
            <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span>{ts.user_name || ts.user_id}</span>
              {ts.status === 'locked' && (
                <span title="Locked timesheet" style={{ color: 'var(--color-warning)', display: 'inline-flex' }}>
                  <Lock size={14} />
                </span>
              )}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
              {ts.branch_name || 'Unassigned'} · {ts.branch_timezone}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (ts) => <TimesheetStatusBadge status={ts.status} />,
    },
    {
      key: 'planned_actual',
      header: 'Planned vs Actual',
      align: 'right',
      render: (ts) => (
        <div>
          <span style={{ fontWeight: 600 }}>{ts.total_actual_hours.toFixed(2)}h</span>
          <span style={{ color: 'var(--color-text-muted)' }}> / {ts.total_planned_hours.toFixed(2)}h</span>
        </div>
      ),
    },
    {
      key: 'overtime',
      header: 'Overtime',
      align: 'right',
      render: (ts) => (
        <span
          style={{
            fontWeight: 600,
            color: ts.total_overtime_hours > 0 ? 'var(--color-info)' : 'var(--color-text-dim)',
          }}
        >
          {ts.total_overtime_hours > 0 ? `+${ts.total_overtime_hours.toFixed(2)}h` : '0.00h'}
        </span>
      ),
    },
    {
      key: 'deductions',
      header: 'Break / Lunch',
      align: 'right',
      render: (ts) => (
        <span style={{ color: 'var(--color-text-muted)' }}>
          {ts.total_break_minutes + ts.total_lunch_deduction_minutes}m
        </span>
      ),
    },
    {
      key: 'leave',
      header: 'Leave',
      align: 'right',
      render: (ts) => (
        <span style={{ fontWeight: ts.total_leave_days > 0 ? 600 : 400 }}>
          {ts.total_leave_days > 0 ? `${ts.total_leave_days.toFixed(1)}d` : '0d'}
        </span>
      ),
    },
    {
      key: 'flags',
      header: 'Alerts',
      render: (ts) => (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
          {ts.missing_checkout_count > 0 && (
            <span className="badge badge-danger">
              <AlertTriangle size={11} />
              {ts.missing_checkout_count} Missing Out
            </span>
          )}
          {ts.system_checkout_count > 0 && (
            <span className="badge badge-warning">
              <Bot size={11} />
              {ts.system_checkout_count} System Out
            </span>
          )}
          {(ts.pending_corrections_count || 0) > 0 && (
            <span className="badge badge-info">
              {ts.pending_corrections_count} Pending Corr.
            </span>
          )}
          {ts.missing_checkout_count === 0 &&
            ts.system_checkout_count === 0 &&
            (ts.pending_corrections_count || 0) === 0 && (
              <span style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>Clean</span>
            )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (ts) => (
        <div
          style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end', flexWrap: 'wrap' }}
          onClick={(e) => e.stopPropagation()}
        >
          {(ts.status === 'open' || ts.status === 'submitted') && (
            <Button
              size="sm"
              variant="primary"
              isLoading={actioningId === ts.id}
              leftIcon={<CheckCircle2 size={14} />}
              onClick={() => handleApprove(ts)}
            >
              Approve
            </Button>
          )}
          {ts.status === 'approved' && (
            <Button
              size="sm"
              variant="secondary"
              isLoading={actioningId === ts.id}
              leftIcon={<Lock size={14} />}
              onClick={() => handleLock(ts)}
            >
              Lock
            </Button>
          )}
          {ts.status === 'locked' && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Unlock size={14} />}
              onClick={() => setUnlockTarget(ts)}
            >
              Unlock
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            leftIcon={<History size={14} />}
            onClick={() => handleOpenHistory(ts)}
          >
            History
          </Button>
        </div>
      ),
    },
  ];

  const summary = data?.summary;

  return (
    <div style={{ maxWidth: '1400px', margin: '0 auto', color: 'var(--color-text)' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '16px',
          marginBottom: '20px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div
            style={{
              width: '46px',
              height: '46px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-primary-muted)',
              border: '1px solid var(--color-primary-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--color-primary)',
            }}
          >
            <FileSpreadsheet size={24} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 700 }}>Timesheets</h1>
            <p style={{ margin: '3px 0 0', fontSize: '13px', color: 'var(--color-text-muted)' }}>
              Weekly attendance timesheets, DST-safe branch hours, corrections, approvals, locking, and approved-hours export.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <Button
            variant="outline"
            size="sm"
            leftIcon={<RefreshCw size={14} />}
            onClick={() => {
              loadTimesheets();
              loadCorrections();
            }}
          >
            Refresh
          </Button>
          <Button
            variant="secondary"
            size="sm"
            isLoading={exportingFormat === 'csv'}
            leftIcon={<Download size={14} />}
            onClick={() => handleExport('csv')}
            title="Approved hours only, not final payroll"
          >
            Export CSV
          </Button>
          <Button
            variant="secondary"
            size="sm"
            isLoading={exportingFormat === 'xlsx'}
            leftIcon={<Download size={14} />}
            onClick={() => handleExport('xlsx')}
            title="Approved hours only, not final payroll"
          >
            Export Excel
          </Button>
          <Button
            variant="primary"
            size="sm"
            isLoading={bulkApproving}
            leftIcon={<CheckCheck size={15} />}
            onClick={handleBulkApprove}
          >
            Bulk Approve Branch Week
          </Button>
        </div>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />

      {bannerNotice && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-success-bg)',
            border: '1px solid var(--color-success)',
            color: 'var(--color-success)',
            fontSize: '13px',
            marginBottom: '16px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>{bannerNotice}</span>
          <button
            type="button"
            onClick={() => setBannerNotice(null)}
            style={{ color: 'var(--color-text-muted)', fontSize: '12px' }}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Tabs */}
      <div
        style={{
          display: 'flex',
          gap: '4px',
          borderBottom: '1px solid var(--color-border)',
          marginBottom: '20px',
        }}
      >
        <button
          type="button"
          onClick={() => setActiveTab('timesheets')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 18px',
            fontSize: '14px',
            fontWeight: 600,
            color: activeTab === 'timesheets' ? 'var(--color-primary-hover)' : 'var(--color-text-muted)',
            borderBottom:
              activeTab === 'timesheets'
                ? '2px solid var(--color-primary)'
                : '2px solid transparent',
            marginBottom: '-1px',
          }}
        >
          <Clock size={16} />
          <span>Weekly Timesheets</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('corrections')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 18px',
            fontSize: '14px',
            fontWeight: 600,
            color: activeTab === 'corrections' ? 'var(--color-primary-hover)' : 'var(--color-text-muted)',
            borderBottom:
              activeTab === 'corrections'
                ? '2px solid var(--color-primary)'
                : '2px solid transparent',
            marginBottom: '-1px',
          }}
        >
          <AlertTriangle size={16} />
          <span>Corrections</span>
          {pendingCorrectionsCount > 0 && (
            <span className="badge badge-warning">{pendingCorrectionsCount}</span>
          )}
        </button>
      </div>

      {activeTab === 'timesheets' ? (
        <>
          {/* Filters Toolbar */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '12px',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '16px',
              padding: '14px',
              backgroundColor: 'var(--color-surface)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
              {/* Week Navigation */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setWeekStart(shiftPlainDate(weekStart, -7))}
                  title="Previous week"
                >
                  <ChevronLeft size={15} />
                </Button>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <CalendarDays size={15} style={{ color: 'var(--color-text-muted)' }} />
                  <input
                    type="date"
                    value={weekStart}
                    onChange={(e) => {
                      if (e.target.value) setWeekStart(getMondayOfDate(e.target.value));
                    }}
                    style={{
                      padding: '7px 10px',
                      backgroundColor: 'var(--color-input-bg)',
                      color: 'var(--color-text)',
                      border: '1px solid var(--color-border)',
                      borderRadius: 'var(--radius-sm)',
                      fontSize: '13px',
                    }}
                  />
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setWeekStart(shiftPlainDate(weekStart, 7))}
                  title="Next week"
                >
                  <ChevronRight size={15} />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setWeekStart(getCurrentMonday())}
                >
                  This Week
                </Button>
              </div>

              {/* Branch Select */}
              <select
                value={selectedBranchId}
                onChange={(e) => {
                  setSelectedBranchId(e.target.value);
                  setSelectedEmployeeId('');
                }}
                style={{
                  padding: '8px 12px',
                  backgroundColor: 'var(--color-input-bg)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '13px',
                }}
              >
                <option value="">All Branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>

              {/* Employee Select */}
              <select
                value={selectedEmployeeId}
                onChange={(e) => setSelectedEmployeeId(e.target.value)}
                style={{
                  padding: '8px 12px',
                  backgroundColor: 'var(--color-input-bg)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '13px',
                  minWidth: '180px',
                }}
              >
                <option value="">All Employees</option>
                {filteredEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name}
                  </option>
                ))}
              </select>

              {/* Status Filter */}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                style={{
                  padding: '8px 12px',
                  backgroundColor: 'var(--color-input-bg)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '13px',
                }}
              >
                <option value="all">All Statuses</option>
                <option value="open">Open</option>
                <option value="submitted">Submitted</option>
                <option value="approved">Approved</option>
                <option value="locked">Locked</option>
              </select>
            </div>

            <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
              Week: <strong>{data?.week_start || weekStart}</strong> to{' '}
              <strong>{data?.week_end || shiftPlainDate(weekStart, 6)}</strong> · Exports:{' '}
              <em>Approved hours only, not final payroll</em>
            </div>
          </div>

          {/* Summary KPI Strip */}
          {summary && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                gap: '12px',
                marginBottom: '16px',
              }}
            >
              <Card>
                <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>Planned Hours</div>
                <div style={{ fontSize: '22px', fontWeight: 700, marginTop: '4px' }}>
                  {summary.total_planned_hours.toFixed(2)}h
                </div>
              </Card>
              <Card>
                <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>Actual Hours</div>
                <div style={{ fontSize: '22px', fontWeight: 700, marginTop: '4px' }}>
                  {summary.total_actual_hours.toFixed(2)}h
                </div>
              </Card>
              <Card>
                <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>Overtime Hours</div>
                <div
                  style={{
                    fontSize: '22px',
                    fontWeight: 700,
                    marginTop: '4px',
                    color: 'var(--color-info)',
                  }}
                >
                  +{summary.total_overtime_hours.toFixed(2)}h
                </div>
              </Card>
              <Card>
                <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>Leave Days</div>
                <div style={{ fontSize: '22px', fontWeight: 700, marginTop: '4px' }}>
                  {summary.total_leave_days.toFixed(1)}d
                </div>
              </Card>
              <Card
                style={
                  summary.total_missing_checkouts > 0
                    ? {
                        borderColor: 'var(--color-danger)',
                        backgroundColor: 'var(--color-danger-bg)',
                      }
                    : undefined
                }
              >
                <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
                  Missing Check-outs
                </div>
                <div
                  style={{
                    fontSize: '22px',
                    fontWeight: 700,
                    marginTop: '4px',
                    color:
                      summary.total_missing_checkouts > 0
                        ? 'var(--color-danger)'
                        : 'var(--color-text)',
                  }}
                >
                  {summary.total_missing_checkouts}
                </div>
              </Card>
              <Card>
                <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
                  System Auto Check-outs
                </div>
                <div
                  style={{
                    fontSize: '22px',
                    fontWeight: 700,
                    marginTop: '4px',
                    color:
                      summary.total_system_checkouts > 0
                        ? 'var(--color-warning)'
                        : 'var(--color-text)',
                  }}
                >
                  {summary.total_system_checkouts}
                </div>
              </Card>
            </div>
          )}

          {/* Timesheets Table */}
          <Table
            columns={columns}
            data={data?.timesheets || []}
            keyExtractor={(ts) => ts.id}
            isLoading={loading}
            emptyMessage="No employees or timesheets found for the selected week and filters."
            onRowClick={(ts) => toggleExpand(ts.id)}
            expandedRowKeys={expandedIds}
            renderExpandedRow={(ts) => (
              <DailyBreakdownTable days={ts.days || []} branchTimezone={ts.branch_timezone} />
            )}
          />
        </>
      ) : (
        <CorrectionsTab
          corrections={corrections}
          loading={correctionsLoading}
          statusFilter={correctionStatusFilter}
          onStatusFilterChange={setCorrectionStatusFilter}
          branches={branches}
          selectedBranchId={selectedBranchId}
          onBranchChange={setSelectedBranchId}
          onApproveCorrection={handleApproveCorrection}
          onRejectCorrection={handleRejectCorrection}
        />
      )}

      <HistoryModal
        isOpen={Boolean(historyTarget)}
        onClose={() => setHistoryTarget(null)}
        timesheet={historyTarget}
        history={historyEntries}
        loading={historyLoading}
      />

      <UnlockModal
        isOpen={Boolean(unlockTarget)}
        timesheet={unlockTarget}
        onClose={() => setUnlockTarget(null)}
        onConfirm={handleUnlockConfirm}
      />
    </div>
  );
};

export default TimesheetsPage;
