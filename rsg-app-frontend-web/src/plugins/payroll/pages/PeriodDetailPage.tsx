import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  FileArchive,
  FileSpreadsheet,
  History,
  Lock,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Unlock,
} from 'lucide-react';
import { api } from '../../../api/client';
import { Card } from '../../../components/common/Card';
import { Button } from '../../../components/common/Button';
import { ErrorBanner } from '../../../components/common/ErrorBanner';
import { Modal } from '../../../components/common/Modal';
import { createRequestId, payrollApi, PayrollApprovalRefusedError } from '../api';
import type {
  ApprovalRefusalReason,
  PayrollAdjustmentRecord,
  PayrollDailyPayRecord,
  PayrollExceptionRecord,
  PayrollExportFormat,
  PayrollExportRecord,
  PayrollPeriodStatus,
  PayrollStoredLine,
  PayrollTicket,
} from '../types';
import {
  EXCEPTION_META,
  enumerateDatesBetween,
  formatDateTimeUk,
  formatMinutesAsHours,
  formatMoneyPence,
  formatPeriodRange,
  formatShortDayDate,
  getAdjustmentTypeLabel,
  getDayStatusBadgeClass,
  getDayStatusLabel,
  getExceptionLabel,
  getInitials,
  getPeriodStatusBadgeClass,
  getPeriodStatusLabel,
} from '../utils';
import { PayrollAdminGate } from '../components/PayrollAdminGate';
import { PayrollPageSkeleton } from '../components/PayrollSkeleton';
import { ResolveExceptionModal } from '../components/ResolveExceptionModal';
import { AddAdjustmentModal, ReverseAdjustmentModal } from '../components/AdjustmentModals';
import { DayDetailDrawer } from '../components/DayDetailDrawer';
import '../payroll.css';

type PeriodTab = 'exceptions' | 'adjustments' | 'exports' | 'history';

const PERIOD_STEPS: Array<{ status: PayrollPeriodStatus; label: string }> = [
  { status: 'OPEN', label: 'Open' },
  { status: 'IN_REVIEW', label: 'In review' },
  { status: 'APPROVED', label: 'Approved' },
  { status: 'LOCKED', label: 'Locked' },
];

function parseTabFromHash(hash: string): PeriodTab {
  const cleaned = hash.replace(/^#/, '');
  const params = new URLSearchParams(cleaned);
  const tab = params.get('tab');
  if (
    tab === 'adjustments' ||
    tab === 'exports' ||
    tab === 'history' ||
    tab === 'exceptions'
  ) {
    return tab;
  }
  return 'exceptions';
}

export const PeriodDetailPage: React.FC = () => {
  const { id: periodId = '' } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const activeTab = useMemo(() => parseTabFromHash(location.hash), [location.hash]);

  const setActiveTab = (tab: PeriodTab) => {
    navigate(
      {
        pathname: location.pathname,
        search: location.search,
        hash: `#tab=${tab}`,
      },
      { replace: false }
    );
  };

  // Grid filter & sort state
  const [searchQuery, setSearchQuery] = useState('');
  const [clientFilter, setClientFilter] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [sortBy, setSortBy] = useState<'name_asc' | 'name_desc' | 'total_desc' | 'total_asc'>(
    'name_asc'
  );

  // Exceptions tab filter state
  const [excStatusFilter, setExcStatusFilter] = useState<'ALL' | 'open' | 'resolved' | 'ignored'>(
    'ALL'
  );
  const [excTypeFilter, setExcTypeFilter] = useState<string>('ALL');
  const [excGuardFilter, setExcGuardFilter] = useState<string>('ALL');

  // Action states & dialogs
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<'calculate' | 'approve' | 'lock' | null>(null);
  const [unlockModalOpen, setUnlockModalOpen] = useState(false);
  const [unlockReason, setUnlockReason] = useState('');
  const [mutatingAction, setMutatingAction] = useState<
    'calculate' | 'approve' | 'lock' | 'unlock' | null
  >(null);
  const [refusalReasons, setRefusalReasons] = useState<ApprovalRefusalReason[] | null>(null);

  // Export menu & download state (Phase F)
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [includeIdNumber, setIncludeIdNumber] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<PayrollExportFormat | null>(null);
  const [downloadingExportId, setDownloadingExportId] = useState<string | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExportMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [exportMenuOpen]);

  // Day Drawer, Exception Resolve, Add/Reverse Adjustment modals
  const [selectedCell, setSelectedCell] = useState<{
    userId: string;
    userName: string;
    workDate: string;
  } | null>(null);
  const [resolvingException, setResolvingException] = useState<PayrollExceptionRecord | null>(null);
  const [addAdjState, setAddAdjState] = useState<{
    open: boolean;
    defaultUserId?: string;
    defaultWorkDate?: string;
  }>({ open: false });
  const [reversingAdjustment, setReversingAdjustment] =
    useState<PayrollAdjustmentRecord | null>(null);

  // Core data queries
  const settingsQuery = useQuery({
    queryKey: ['payroll', 'settings'],
    queryFn: () => payrollApi.getSettings(),
  });

  const summaryQuery = useQuery({
    queryKey: ['payroll', 'period', periodId, 'summary'],
    queryFn: () => payrollApi.getPeriodSummary(periodId),
    enabled: Boolean(periodId),
  });

  const currentRunId = summaryQuery.data?.current_run?.id || null;

  const dailyQuery = useQuery({
    queryKey: ['payroll', 'period', periodId, 'daily'],
    queryFn: () => payrollApi.listDailyPay({ period_id: periodId }),
    enabled: Boolean(periodId),
  });

  const exceptionsQuery = useQuery({
    queryKey: ['payroll', 'period', periodId, 'exceptions'],
    queryFn: () => payrollApi.listExceptions({ period_id: periodId }),
    enabled: Boolean(periodId),
  });

  const adjustmentsQuery = useQuery({
    queryKey: ['payroll', 'period', periodId, 'adjustments'],
    queryFn: () => payrollApi.listAdjustments({ period_id: periodId }),
    enabled: Boolean(periodId),
  });

  const historyQuery = useQuery({
    queryKey: ['payroll', 'period', periodId, 'history'],
    queryFn: () => payrollApi.getPeriodHistory(periodId),
    enabled: Boolean(periodId),
  });

  const exportsQuery = useQuery({
    queryKey: ['payroll', 'period', periodId, 'exports'],
    queryFn: () => payrollApi.listPeriodExports(periodId),
    enabled: Boolean(periodId),
  });

  const ticketsQuery = useQuery({
    queryKey: ['payroll', 'period', periodId, 'tickets'],
    queryFn: () => payrollApi.listTickets({ period_id: periodId }),
    enabled: Boolean(periodId),
  });

  const runDetailQuery = useQuery({
    queryKey: ['payroll', 'run', currentRunId],
    queryFn: () => payrollApi.getRunById(currentRunId!),
    enabled: Boolean(currentRunId),
  });

  const ratesQuery = useQuery({
    queryKey: ['payroll', 'rates'],
    queryFn: () => payrollApi.listRates(),
  });

  const branchesQuery = useQuery({
    queryKey: ['payroll', 'branches'],
    queryFn: () => payrollApi.listAllBranches(),
  });

  const clientsQuery = useQuery({
    queryKey: ['clients', 'list'],
    queryFn: () => api.getClients({ limit: 100 }),
  });

  const employeesQuery = useQuery({
    queryKey: ['employees', 'list'],
    queryFn: () => api.getEmployees({ limit: 100 }),
  });

  const period = summaryQuery.data?.period || null;
  const currentRun = summaryQuery.data?.current_run || null;
  const isLocked = period?.status === 'LOCKED';
  const currency = settingsQuery.data?.currency || 'GBP';

  const clients = useMemo(() => {
    const raw: any = clientsQuery.data;
    const list: any[] = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
    return list.map((c) => ({ id: String(c.id), name: String(c.name) }));
  }, [clientsQuery.data]);

  const branches = useMemo(() => {
    const all = branchesQuery.data || [];
    if (!clientFilter) return all;
    return all.filter((b) => b.client_id === clientFilter);
  }, [branchesQuery.data, clientFilter]);

  const branchClientMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of branchesQuery.data || []) {
      if (b.client_id) map.set(b.id, b.client_id);
    }
    return map;
  }, [branchesQuery.data]);

  const employeeDirectory = useMemo(() => {
    const raw: any = employeesQuery.data;
    const list: any[] = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
    const byId = new Map<
      string,
      {
        id: string;
        name: string;
        email: string;
        photo_url: string | null;
        branchIds: Set<string>;
        clientIds: Set<string>;
      }
    >();

    for (const emp of list) {
      if (!emp?.id) continue;
      const bIds = new Set<string>();
      const cIds = new Set<string>();
      if (emp.branch_id) {
        bIds.add(String(emp.branch_id));
        const cid = branchClientMap.get(String(emp.branch_id));
        if (cid) cIds.add(cid);
      }
      if (emp.branch?.id) {
        bIds.add(String(emp.branch.id));
        const cid = emp.branch.client_id || branchClientMap.get(String(emp.branch.id));
        if (cid) cIds.add(String(cid));
      }
      byId.set(String(emp.id), {
        id: String(emp.id),
        name: String(emp.name || emp.email || emp.id),
        email: String(emp.email || ''),
        photo_url: emp.photo_url || null,
        branchIds: bIds,
        clientIds: cIds,
      });
    }

    for (const rateEmp of ratesQuery.data?.employees || []) {
      const existing = byId.get(rateEmp.user_id) || {
        id: rateEmp.user_id,
        name: rateEmp.name || rateEmp.email,
        email: rateEmp.email,
        photo_url: null,
        branchIds: new Set<string>(),
        clientIds: new Set<string>(),
      };
      if (rateEmp.branch_id) {
        existing.branchIds.add(rateEmp.branch_id);
        const cid = branchClientMap.get(rateEmp.branch_id);
        if (cid) existing.clientIds.add(cid);
      }
      for (const cb of rateEmp.current_branches || []) {
        if (cb.id) {
          existing.branchIds.add(cb.id);
          const cid = branchClientMap.get(cb.id);
          if (cid) existing.clientIds.add(cid);
        }
      }
      byId.set(rateEmp.user_id, existing);
    }

    // Also inspect stored run lines so branch filters capture guards who worked at a client/branch that week
    for (const line of runDetailQuery.data?.lines || []) {
      if (!line.branch_id || !line.user_id) continue;
      const existing = byId.get(line.user_id);
      if (existing) {
        existing.branchIds.add(line.branch_id);
        const cid = branchClientMap.get(line.branch_id);
        if (cid) existing.clientIds.add(cid);
      }
    }

    return byId;
  }, [employeesQuery.data, ratesQuery.data, runDetailQuery.data, branchClientMap]);

  // Period days Mon..Sun
  const periodDays = useMemo(() => {
    if (!period) return [];
    return enumerateDatesBetween(period.start_date, period.end_date);
  }, [period]);

  // Maps for fast grid lookup
  const dailyRecordMap = useMemo(() => {
    const map = new Map<string, PayrollDailyPayRecord>();
    for (const rec of dailyQuery.data?.records || []) {
      map.set(`${rec.user_id}::${rec.work_date.slice(0, 10)}`, rec);
    }
    return map;
  }, [dailyQuery.data]);

  const openExceptionCellSet = useMemo(() => {
    const set = new Set<string>();
    for (const ex of exceptionsQuery.data || []) {
      if (ex.status === 'open') {
        set.add(`${ex.user_id}::${ex.work_date.slice(0, 10)}`);
      }
    }
    return set;
  }, [exceptionsQuery.data]);

  const openTicketCellSet = useMemo(() => {
    const set = new Set<string>();
    for (const t of ticketsQuery.data || []) {
      if (t.status !== 'RESOLVED' && t.work_date) {
        set.add(`${t.user_id}::${t.work_date.slice(0, 10)}`);
      }
    }
    return set;
  }, [ticketsQuery.data]);

  // Derive active drawer cell from state or URL deep link (?user=&date=)
  const deepLinkUser = searchParams.get('user');
  const deepLinkDate = searchParams.get('date');
  const activeCell = useMemo(() => {
    if (selectedCell) return selectedCell;
    if (deepLinkUser && deepLinkDate && period) {
      const empName =
        employeeDirectory.get(deepLinkUser)?.name ||
        summaryQuery.data?.guards.find((g) => g.user_id === deepLinkUser)?.user_name ||
        dailyQuery.data?.records.find((r) => r.user_id === deepLinkUser)?.user_name ||
        'Guard';
      return { userId: deepLinkUser, userName: empName, workDate: deepLinkDate.slice(0, 10) };
    }
    return null;
  }, [
    selectedCell,
    deepLinkUser,
    deepLinkDate,
    period,
    employeeDirectory,
    summaryQuery.data,
    dailyQuery.data,
  ]);

  const closeDrawer = () => {
    setSelectedCell(null);
    if (deepLinkUser || deepLinkDate) {
      const next = new URLSearchParams(searchParams);
      next.delete('user');
      next.delete('date');
      setSearchParams(next, { replace: true });
    }
  };

  // Detect stale calculation ("data changed since the last calculation")
  const calculationStale = useMemo(() => {
    if (!period || !currentRun) return false;
    if (period.data_changed_after_approval) return true;
    const calcTime = new Date(currentRun.calculated_at).getTime();
    const hasNewAdjustment = (adjustmentsQuery.data || []).some(
      (adj) => new Date(adj.created_at).getTime() > calcTime
    );
    if (hasNewAdjustment) return true;
    const hasNewResolution = (exceptionsQuery.data || []).some(
      (ex) => ex.resolved_at && new Date(ex.resolved_at).getTime() > calcTime
    );
    if (hasNewResolution) return true;
    const hasDailyDiff = (dailyQuery.data?.records || []).some((r) => r.differs_from_calculation);
    if (hasDailyDiff) return true;
    if (
      summaryQuery.data &&
      summaryQuery.data.sum_of_daily_records_pence !== currentRun.totals.total_gross_pence
    ) {
      return true;
    }
    return false;
  }, [
    period,
    currentRun,
    adjustmentsQuery.data,
    exceptionsQuery.data,
    dailyQuery.data,
    summaryQuery.data,
  ]);

  // Aggregate summary card metrics
  const summaryStats = useMemo(() => {
    const guards = summaryQuery.data?.guards || [];
    const records = dailyQuery.data?.records || [];

    const totalGrossPence =
      currentRun?.totals?.total_gross_pence ??
      summaryQuery.data?.weekly_total_pence ??
      summaryQuery.data?.sum_of_daily_records_pence ??
      0;

    let regularMins = 0;
    let overtimeMins = 0;
    let premiumMins = 0;

    if (guards.length > 0) {
      for (const g of guards) {
        regularMins += g.regular_minutes;
        overtimeMins += g.overtime_minutes;
        premiumMins += g.premium_minutes;
      }
    } else {
      for (const r of records) {
        regularMins += r.regular_minutes;
        overtimeMins += r.overtime_minutes;
        premiumMins += r.premium_minutes;
      }
    }

    const paidLeaveDays = records.filter((r) => r.paid_leave_minutes > 0).length;
    const unpaidLeaveDays = records.filter((r) => r.unpaid_leave_minutes > 0).length;

    return {
      totalGrossPence,
      regularMins,
      overtimeMins,
      premiumMins,
      paidLeaveDays,
      unpaidLeaveDays,
      openExceptions: summaryQuery.data?.open_exception_count ?? 0,
      openQueries: summaryQuery.data?.open_queries_count ?? 0,
    };
  }, [summaryQuery.data, dailyQuery.data, currentRun]);

  // Build weekly grid rows
  const gridRows = useMemo(() => {
    const map = new Map<
      string,
      {
        userId: string;
        name: string;
        email: string;
        photo_url: string | null;
        weeklyTotalPence: number;
      }
    >();

    for (const g of summaryQuery.data?.guards || []) {
      const dir = employeeDirectory.get(g.user_id);
      map.set(g.user_id, {
        userId: g.user_id,
        name: g.user_name || dir?.name || 'Unknown Guard',
        email: dir?.email || '',
        photo_url: dir?.photo_url || null,
        weeklyTotalPence: g.total_gross_pence,
      });
    }

    for (const rec of dailyQuery.data?.records || []) {
      if (!map.has(rec.user_id)) {
        const dir = employeeDirectory.get(rec.user_id);
        map.set(rec.user_id, {
          userId: rec.user_id,
          name: rec.user_name || dir?.name || 'Unknown Guard',
          email: dir?.email || '',
          photo_url: dir?.photo_url || null,
          weeklyTotalPence: 0,
        });
      }
    }

    for (const ex of exceptionsQuery.data || []) {
      if (!map.has(ex.user_id)) {
        const dir = employeeDirectory.get(ex.user_id);
        map.set(ex.user_id, {
          userId: ex.user_id,
          name: ex.user_name || dir?.name || 'Unknown Guard',
          email: dir?.email || '',
          photo_url: dir?.photo_url || null,
          weeklyTotalPence: 0,
        });
      }
    }

    // If no current run exists, compute row total from daily records
    if (!currentRun) {
      for (const row of map.values()) {
        let sum = 0;
        for (const day of periodDays) {
          sum += dailyRecordMap.get(`${row.userId}::${day}`)?.total_gross_pence || 0;
        }
        row.weeklyTotalPence = sum;
      }
    }

    let rows = Array.from(map.values());

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      rows = rows.filter(
        (r) => r.name.toLowerCase().includes(q) || r.email.toLowerCase().includes(q)
      );
    }

    if (clientFilter) {
      rows = rows.filter((r) => employeeDirectory.get(r.userId)?.clientIds.has(clientFilter));
    }

    if (branchFilter) {
      rows = rows.filter((r) => employeeDirectory.get(r.userId)?.branchIds.has(branchFilter));
    }

    rows.sort((a, b) => {
      switch (sortBy) {
        case 'name_desc':
          return b.name.localeCompare(a.name);
        case 'total_desc':
          return b.weeklyTotalPence - a.weeklyTotalPence || a.name.localeCompare(b.name);
        case 'total_asc':
          return a.weeklyTotalPence - b.weeklyTotalPence || a.name.localeCompare(b.name);
        case 'name_asc':
        default:
          return a.name.localeCompare(b.name);
      }
    });

    return rows;
  }, [
    summaryQuery.data,
    dailyQuery.data,
    exceptionsQuery.data,
    employeeDirectory,
    currentRun,
    periodDays,
    dailyRecordMap,
    searchQuery,
    clientFilter,
    branchFilter,
    sortBy,
  ]);

  const gridColumnTotals = useMemo(() => {
    const dayTotals: Record<string, number> = {};
    for (const d of periodDays) dayTotals[d] = 0;
    let grandTotal = 0;

    for (const row of gridRows) {
      grandTotal += row.weeklyTotalPence;
      for (const d of periodDays) {
        const rec = dailyRecordMap.get(`${row.userId}::${d}`);
        if (rec) {
          dayTotals[d] += rec.total_gross_pence;
        }
      }
    }

    return { dayTotals, grandTotal };
  }, [gridRows, periodDays, dailyRecordMap]);

  // Period employee dropdown choices for modals / filters
  const periodEmployeeChoices = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of gridRows) map.set(r.userId, r.name);
    for (const [id, emp] of employeeDirectory.entries()) {
      if (!map.has(id)) map.set(id, emp.name);
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [gridRows, employeeDirectory]);

  // Filtered exceptions list
  const exceptionTypes = useMemo(() => {
    const set = new Set<string>(Object.keys(EXCEPTION_META));
    for (const ex of exceptionsQuery.data || []) set.add(ex.type);
    return Array.from(set).sort();
  }, [exceptionsQuery.data]);

  const filteredExceptions = useMemo(() => {
    return (exceptionsQuery.data || []).filter((ex) => {
      if (excStatusFilter !== 'ALL' && ex.status !== excStatusFilter) return false;
      if (excTypeFilter !== 'ALL' && ex.type !== excTypeFilter) return false;
      if (excGuardFilter !== 'ALL' && ex.user_id !== excGuardFilter) return false;
      return true;
    });
  }, [exceptionsQuery.data, excStatusFilter, excTypeFilter, excGuardFilter]);

  const invalidatePeriod = () => {
    queryClient.invalidateQueries({ queryKey: ['payroll', 'period', periodId] });
    queryClient.invalidateQueries({ queryKey: ['payroll', 'periods'] });
    queryClient.invalidateQueries({ queryKey: ['payroll', 'tickets', 'summary'] });
    if (currentRunId) {
      queryClient.invalidateQueries({ queryKey: ['payroll', 'run', currentRunId] });
    }
  };

  // Lifecycle mutations
  const runConfirmedAction = async () => {
    if (!confirmAction || !period) return;
    setActionError(null);
    setMutatingAction(confirmAction);
    const reqId = createRequestId();
    try {
      if (confirmAction === 'calculate') {
        await payrollApi.calculatePeriod(period.id, reqId);
      } else if (confirmAction === 'approve') {
        await payrollApi.approvePeriod(period.id, { request_id: reqId });
      } else if (confirmAction === 'lock') {
        await payrollApi.lockPeriod(period.id, { request_id: reqId });
      }
      setConfirmAction(null);
      invalidatePeriod();
    } catch (err) {
      if (err instanceof PayrollApprovalRefusedError) {
        setConfirmAction(null);
        setRefusalReasons(err.reasons);
      } else {
        setConfirmAction(null);
        setActionError(err instanceof Error ? err.message : 'Action failed.');
      }
    } finally {
      setMutatingAction(null);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!period) return;
    if (!unlockReason.trim()) {
      setActionError('A reason is required to unlock this pay period.');
      return;
    }
    setActionError(null);
    setMutatingAction('unlock');
    try {
      await payrollApi.unlockPeriod(period.id, {
        request_id: createRequestId(),
        reason: unlockReason.trim(),
      });
      setUnlockModalOpen(false);
      setUnlockReason('');
      invalidatePeriod();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unlock failed.');
    } finally {
      setMutatingAction(null);
    }
  };

  const handleRunExport = async (format: PayrollExportFormat) => {
    if (!period) return;
    setActionError(null);
    setExportingFormat(format);
    setExportMenuOpen(false);
    try {
      await payrollApi.exportPeriodDownload(period.id, {
        format,
        include_id_number: includeIdNumber,
      });
      queryClient.invalidateQueries({ queryKey: ['payroll', 'period', periodId, 'exports'] });
      queryClient.invalidateQueries({ queryKey: ['payroll', 'period', periodId, 'history'] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExportingFormat(null);
    }
  };

  const handleDownloadSavedExport = async (exp: PayrollExportRecord) => {
    setActionError(null);
    setDownloadingExportId(exp.id);
    try {
      await payrollApi.downloadSavedExport(exp.id, exp.file_name);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to download saved export.');
    } finally {
      setDownloadingExportId(null);
    }
  };

  const selectedDrawerData = useMemo(() => {
    if (!activeCell) return null;
    const key = `${activeCell.userId}::${activeCell.workDate}`;
    const dailyRecord = dailyRecordMap.get(key) || null;
    const runLines: PayrollStoredLine[] = (runDetailQuery.data?.lines || []).filter(
      (l) => l.user_id === activeCell.userId && l.work_date.slice(0, 10) === activeCell.workDate
    );
    const exceptions = (exceptionsQuery.data || []).filter(
      (ex) =>
        ex.user_id === activeCell.userId && ex.work_date.slice(0, 10) === activeCell.workDate
    );
    const tickets: PayrollTicket[] = (ticketsQuery.data || []).filter(
      (t) =>
        t.user_id === activeCell.userId &&
        (!t.work_date || t.work_date.slice(0, 10) === activeCell.workDate)
    );
    return { dailyRecord, runLines, exceptions, tickets };
  }, [
    activeCell,
    dailyRecordMap,
    runDetailQuery.data,
    exceptionsQuery.data,
    ticketsQuery.data,
  ]);

  const loadError =
    summaryQuery.error instanceof Error ? summaryQuery.error.message : null;

  const currentStepIdx = period
    ? PERIOD_STEPS.findIndex((s) => s.status === period.status)
    : 0;

  return (
    <PayrollAdminGate>
      <div className="pr-page">
        <div>
          <Link
            to="/payroll/periods"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 13,
              fontWeight: 600,
              color: 'var(--color-text-muted)',
              textDecoration: 'none',
            }}
          >
            <ArrowLeft size={14} /> Back to Pay Periods
          </Link>
        </div>

        <ErrorBanner message={loadError || actionError} onDismiss={() => setActionError(null)} />

        {summaryQuery.isLoading || !period ? (
          summaryQuery.isLoading ? (
            <PayrollPageSkeleton rows={8} />
          ) : (
            <Card title="Pay Period Not Found">
              <div className="pr-empty">
                <div className="pr-empty__title">Unable to load this pay period</div>
                <p className="pr-empty__text">
                  Check the URL or return to Pay Periods to pick an available week.
                </p>
                <Button variant="secondary" onClick={() => navigate('/payroll/periods')}>
                  Go to Pay Periods
                </Button>
              </div>
            </Card>
          )
        ) : (
          <>
            {/* Header */}
            <div className="pr-header">
              <div>
                <h1 className="pr-title">
                  {formatPeriodRange(period.start_date, period.end_date)}
                  <span className={`badge ${getPeriodStatusBadgeClass(period.status)}`}>
                    {getPeriodStatusLabel(period.status)}
                  </span>
                  {isLocked && (
                    <span
                      className="badge badge-danger"
                      title="Locked pay weeks are read-only"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                    >
                      <Lock size={12} /> Read-only
                    </span>
                  )}
                </h1>
                <p className="pr-subtitle">
                  {currentRun
                    ? `Run #${currentRun.run_number} · Last calculated ${formatDateTimeUk(
                        currentRun.calculated_at
                      )} by ${currentRun.calculated_by_name || currentRun.calculated_by}`
                    : 'Not calculated yet — run Calculate to snapshot weekly pay.'}
                </p>
              </div>

              <div className="pr-actions">
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<RefreshCw size={14} />}
                  onClick={invalidatePeriod}
                  disabled={summaryQuery.isFetching}
                >
                  Refresh
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Calculator size={14} />}
                  isLoading={mutatingAction === 'calculate'}
                  disabled={mutatingAction !== null || isLocked}
                  title={
                    isLocked
                      ? 'Locked pay week is read-only. Unlock first to recalculate.'
                      : 'Calculate or recalculate weekly pay'
                  }
                  onClick={() => setConfirmAction('calculate')}
                >
                  Calculate
                </Button>

                {(period.status === 'OPEN' || period.status === 'IN_REVIEW') && (
                  <Button
                    variant="primary"
                    size="sm"
                    leftIcon={<CheckCircle2 size={14} />}
                    isLoading={mutatingAction === 'approve'}
                    disabled={mutatingAction !== null}
                    onClick={() => setConfirmAction('approve')}
                  >
                    Approve
                  </Button>
                )}

                {period.status === 'APPROVED' && (
                  <Button
                    variant="primary"
                    size="sm"
                    leftIcon={<Lock size={14} />}
                    isLoading={mutatingAction === 'lock'}
                    disabled={mutatingAction !== null}
                    onClick={() => setConfirmAction('lock')}
                  >
                    Lock
                  </Button>
                )}

                {(period.status === 'APPROVED' || period.status === 'LOCKED') && (
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<Unlock size={14} />}
                    isLoading={mutatingAction === 'unlock'}
                    disabled={mutatingAction !== null}
                    onClick={() => {
                      setUnlockReason('');
                      setUnlockModalOpen(true);
                    }}
                  >
                    Unlock
                  </Button>
                )}

                <div className="pr-export-wrap" ref={exportMenuRef}>
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<Download size={14} />}
                    rightIcon={<ChevronDown size={13} />}
                    isLoading={exportingFormat !== null}
                    disabled={
                      exportingFormat !== null ||
                      (period.status !== 'APPROVED' && period.status !== 'LOCKED')
                    }
                    title={
                      period.status !== 'APPROVED' && period.status !== 'LOCKED'
                        ? 'Approve the week first'
                        : 'Export frozen approved pay run'
                    }
                    onClick={() => setExportMenuOpen((prev) => !prev)}
                  >
                    {exportingFormat
                      ? `Preparing ${exportingFormat.toUpperCase()}...`
                      : 'Export'}
                  </Button>
                  {exportMenuOpen &&
                    (period.status === 'APPROVED' || period.status === 'LOCKED') && (
                      <div className="pr-export-menu" role="menu">
                        <label className="pr-export-checkbox">
                          <input
                            type="checkbox"
                            checked={includeIdNumber}
                            onChange={(e) => setIncludeIdNumber(e.target.checked)}
                          />
                          <span>Include ID number</span>
                        </label>
                        <button
                          type="button"
                          className="pr-export-item"
                          disabled={exportingFormat !== null}
                          onClick={() => handleRunExport('xlsx')}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            <FileSpreadsheet size={15} /> Excel (.xlsx)
                          </span>
                          <span className="pr-cell-hint">5 sheets</span>
                        </button>
                        <button
                          type="button"
                          className="pr-export-item"
                          disabled={exportingFormat !== null}
                          onClick={() => handleRunExport('csv')}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            <FileArchive size={15} /> CSV (.zip)
                          </span>
                          <span className="pr-cell-hint">UTF-8 BOM</span>
                        </button>
                      </div>
                    )}
                </div>
              </div>
            </div>

            {/* Status Stepper */}
            <div className="pr-stepper" aria-label="Period approval progress">
              {PERIOD_STEPS.map((step, idx) => {
                const isDone = idx < currentStepIdx;
                const isActive = idx === currentStepIdx;
                return (
                  <React.Fragment key={step.status}>
                    {idx > 0 && <span className="pr-step__sep" />}
                    <div
                      className={`pr-step ${
                        isDone ? 'pr-step--done' : isActive ? 'pr-step--active' : ''
                      }`}
                    >
                      <span className="pr-step__dot">
                        {isDone ? <Check size={13} /> : idx + 1}
                      </span>
                      <span>{step.label}</span>
                    </div>
                  </React.Fragment>
                );
              })}
            </div>

            {/* Warnings */}
            {isLocked && (
              <div className="pr-banner pr-banner--info">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Lock size={16} />
                  <span>
                    <strong>Locked pay week:</strong> this period is read-only. Recalculation,
                    exception edits, and reversals are disabled. Any new adjustment added for this
                    week will automatically go into the next open pay period.
                  </span>
                </div>
              </div>
            )}

            {calculationStale && !isLocked && (
              <div className="pr-banner pr-banner--warning">
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                  <AlertTriangle size={16} style={{ marginTop: 2, flexShrink: 0 }} />
                  <div>
                    <strong>Data changed since the last calculation.</strong> Run Calculate before
                    approving so totals and stored lines stay in sync.
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setConfirmAction('calculate')}
                  disabled={mutatingAction !== null}
                >
                  Recalculate Now
                </Button>
              </div>
            )}

            {period.data_changed_after_approval && (
              <div className="pr-banner pr-banner--danger">
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                  <ShieldAlert size={16} style={{ marginTop: 2, flexShrink: 0 }} />
                  <div>
                    <strong>Data changed after approval.</strong> Approved pay numbers were frozen
                    and remain unchanged. Review the changes below and either unlock this week or
                    record an adjustment in the next open period.
                    {period.data_changed_details && period.data_changed_details.length > 0 && (
                      <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
                        {period.data_changed_details.map((d, i) => (
                          <li key={i}>{d}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Summary Cards */}
            <div className="pr-summary-grid">
              <div className="pr-stat-card">
                <span className="pr-stat-card__label">Total Gross</span>
                <span className="pr-stat-card__value pr-mono">
                  {formatMoneyPence(summaryStats.totalGrossPence, currency)}
                </span>
                <span className="pr-stat-card__sub">
                  {currentRun ? `Run #${currentRun.run_number}` : 'Daily provisional sum'}
                </span>
              </div>
              <div className="pr-stat-card">
                <span className="pr-stat-card__label">Regular Hours</span>
                <span className="pr-stat-card__value">
                  {formatMinutesAsHours(summaryStats.regularMins)}
                </span>
              </div>
              <div className="pr-stat-card">
                <span className="pr-stat-card__label">Overtime Hours</span>
                <span className="pr-stat-card__value">
                  {formatMinutesAsHours(summaryStats.overtimeMins)}
                </span>
              </div>
              <div className="pr-stat-card">
                <span className="pr-stat-card__label">Premium Hours</span>
                <span className="pr-stat-card__value">
                  {formatMinutesAsHours(summaryStats.premiumMins)}
                </span>
              </div>
              <div className="pr-stat-card">
                <span className="pr-stat-card__label">Paid Leave Days</span>
                <span className="pr-stat-card__value">{summaryStats.paidLeaveDays}</span>
              </div>
              <div className="pr-stat-card">
                <span className="pr-stat-card__label">Unpaid Leave Days</span>
                <span className="pr-stat-card__value">{summaryStats.unpaidLeaveDays}</span>
              </div>
              <div className="pr-stat-card">
                <span className="pr-stat-card__label">Open Exceptions</span>
                <span className="pr-stat-card__value">{summaryStats.openExceptions}</span>
              </div>
              <div className="pr-stat-card">
                <span className="pr-stat-card__label">Open Queries</span>
                <span className="pr-stat-card__value">{summaryStats.openQueries}</span>
              </div>
            </div>

            {/* Weekly Grid */}
            <Card
              title="Weekly Pay Grid"
              subtitle="Click any day cell to inspect attendance, pay lines, plain-word calculation steps, exceptions, and queries."
              action={
                <div className="pr-filters">
                  <input
                    type="search"
                    className="pr-input"
                    placeholder="Search guard..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                  <select
                    className="pr-select"
                    value={clientFilter}
                    onChange={(e) => {
                      setClientFilter(e.target.value);
                      setBranchFilter('');
                    }}
                    aria-label="Filter by client"
                  >
                    <option value="">All clients</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    className="pr-select"
                    value={branchFilter}
                    onChange={(e) => setBranchFilter(e.target.value)}
                    aria-label="Filter by branch"
                  >
                    <option value="">All branches</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                  <select
                    className="pr-select"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                    aria-label="Sort guards"
                  >
                    <option value="name_asc">Name (A–Z)</option>
                    <option value="name_desc">Name (Z–A)</option>
                    <option value="total_desc">Weekly Total (High–Low)</option>
                    <option value="total_asc">Weekly Total (Low–High)</option>
                  </select>
                </div>
              }
            >
              {gridRows.length === 0 ? (
                <div className="pr-empty">
                  <div className="pr-empty__title">No guards to display for this week</div>
                  <p className="pr-empty__text">
                    Adjust your search or client/branch filters, or run Calculate if attendance data
                    was recently added.
                  </p>
                </div>
              ) : (
                <div className="pr-grid-wrap">
                  <table className="pr-grid-table">
                    <thead>
                      <tr>
                        <th className="pr-grid-sticky-col">Guard</th>
                        {periodDays.map((d) => (
                          <th key={d}>{formatShortDayDate(d)}</th>
                        ))}
                        <th className="pr-num">Weekly Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {gridRows.map((row) => (
                        <tr key={row.userId}>
                          <td className="pr-grid-sticky-col">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              <div className="pr-avatar">
                                {row.photo_url ? (
                                  <img src={row.photo_url} alt={row.name} />
                                ) : (
                                  getInitials(row.name)
                                )}
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 600, color: 'var(--color-text)' }}>
                                  {row.name}
                                </div>
                                {row.email && <div className="pr-cell-hint">{row.email}</div>}
                              </div>
                            </div>
                          </td>
                          {periodDays.map((day) => {
                            const key = `${row.userId}::${day}`;
                            const rec = dailyRecordMap.get(key) || null;
                            const hasEx = openExceptionCellSet.has(key);
                            const hasQuery = openTicketCellSet.has(key);

                            return (
                              <td key={day}>
                                <button
                                  type="button"
                                  className={`pr-day-cell-btn ${
                                    rec?.differs_from_calculation ? 'pr-day-cell-btn--changed' : ''
                                  }`}
                                  onClick={() =>
                                    setSelectedCell({
                                      userId: row.userId,
                                      userName: row.name,
                                      workDate: day,
                                    })
                                  }
                                  title={
                                    rec?.differs_from_calculation
                                      ? 'Daily figure differs from last weekly calculation'
                                      : `Inspect ${row.name} on ${formatShortDayDate(day)}`
                                  }
                                >
                                  <div className="pr-day-cell-top">
                                    <span className="pr-day-cell-amount pr-mono">
                                      {rec
                                        ? rec.status === 'PENDING_REVIEW' &&
                                          rec.total_gross_pence === 0
                                          ? 'Pending'
                                          : formatMoneyPence(rec.total_gross_pence, currency)
                                        : '—'}
                                    </span>
                                    {(hasEx || hasQuery) && (
                                      <span className="pr-dot-row">
                                        {hasEx && (
                                          <span
                                            className="pr-dot pr-dot--exception"
                                            title="Open exception on this day"
                                          />
                                        )}
                                        {hasQuery && (
                                          <span
                                            className="pr-dot pr-dot--query"
                                            title="Open pay query on this day"
                                          />
                                        )}
                                      </span>
                                    )}
                                  </div>
                                  {rec ? (
                                    <span
                                      className={`badge ${getDayStatusBadgeClass(rec.status)}`}
                                    >
                                      {getDayStatusLabel(rec.status)}
                                    </span>
                                  ) : (
                                    <span className="pr-cell-hint">No daily record</span>
                                  )}
                                </button>
                              </td>
                            );
                          })}
                          <td className="pr-num pr-mono" style={{ fontWeight: 700 }}>
                            {formatMoneyPence(row.weeklyTotalPence, currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td className="pr-grid-sticky-col">Daily & Weekly Totals</td>
                        {periodDays.map((day) => (
                          <td key={day} className="pr-mono">
                            {formatMoneyPence(gridColumnTotals.dayTotals[day] || 0, currency)}
                          </td>
                        ))}
                        <td className="pr-num pr-mono">
                          {formatMoneyPence(gridColumnTotals.grandTotal, currency)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </Card>

            {/* Tabs under the grid */}
            <div>
              <div className="pr-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'exceptions'}
                  className={`pr-tab ${activeTab === 'exceptions' ? 'pr-tab--active' : ''}`}
                  onClick={() => setActiveTab('exceptions')}
                >
                  <AlertTriangle size={15} />
                  Exceptions ({(exceptionsQuery.data || []).length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'adjustments'}
                  className={`pr-tab ${activeTab === 'adjustments' ? 'pr-tab--active' : ''}`}
                  onClick={() => setActiveTab('adjustments')}
                >
                  <Plus size={15} />
                  Adjustments ({(adjustmentsQuery.data || []).length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'exports'}
                  className={`pr-tab ${activeTab === 'exports' ? 'pr-tab--active' : ''}`}
                  onClick={() => setActiveTab('exports')}
                >
                  <Download size={15} />
                  Exports ({(exportsQuery.data || []).length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'history'}
                  className={`pr-tab ${activeTab === 'history' ? 'pr-tab--active' : ''}`}
                  onClick={() => setActiveTab('history')}
                >
                  <History size={15} />
                  History ({(historyQuery.data?.runs || []).length} runs /{' '}
                  {(historyQuery.data?.history || []).length} events)
                </button>
              </div>

              <div style={{ marginTop: 14 }}>
                {activeTab === 'exceptions' && (
                  <Card
                    title="Exceptions"
                    subtitle="Resolving an exception creates a payroll resolution or adjustment and never edits the attendance record."
                    action={
                      <div className="pr-filters">
                        <select
                          className="pr-select"
                          value={excStatusFilter}
                          onChange={(e) =>
                            setExcStatusFilter(e.target.value as typeof excStatusFilter)
                          }
                        >
                          <option value="ALL">All statuses</option>
                          <option value="open">Open</option>
                          <option value="resolved">Resolved</option>
                          <option value="ignored">Ignored</option>
                        </select>
                        <select
                          className="pr-select"
                          value={excTypeFilter}
                          onChange={(e) => setExcTypeFilter(e.target.value)}
                        >
                          <option value="ALL">All types</option>
                          {exceptionTypes.map((t) => (
                            <option key={t} value={t}>
                              {getExceptionLabel(t)}
                            </option>
                          ))}
                        </select>
                        <select
                          className="pr-select"
                          value={excGuardFilter}
                          onChange={(e) => setExcGuardFilter(e.target.value)}
                        >
                          <option value="ALL">All guards</option>
                          {periodEmployeeChoices.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    }
                  >
                    {filteredExceptions.length === 0 ? (
                      <div className="pr-empty">
                        <CheckCircle2 size={28} />
                        <div className="pr-empty__title">No exceptions match these filters</div>
                        <p className="pr-empty__text">
                          Blocking exceptions must be resolved before the period can be approved.
                        </p>
                      </div>
                    ) : (
                      <div className="pr-table-wrap">
                        <table className="pr-table">
                          <thead>
                            <tr>
                              <th>Guard</th>
                              <th>Day</th>
                              <th>Type</th>
                              <th>Why This Blocks</th>
                              <th>Status</th>
                              <th>Resolution</th>
                              <th className="pr-num">Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredExceptions.map((ex) => (
                              <tr key={ex.id}>
                                <td style={{ fontWeight: 600 }}>
                                  {ex.user_name || employeeDirectory.get(ex.user_id)?.name || ex.user_id}
                                </td>
                                <td style={{ whiteSpace: 'nowrap' }}>
                                  {formatShortDayDate(ex.work_date)}
                                </td>
                                <td>
                                  <span style={{ fontWeight: 600 }}>
                                    {getExceptionLabel(ex.type)}
                                  </span>
                                  {ex.blocking && (
                                    <div className="pr-cell-hint" style={{ color: 'var(--color-danger)' }}>
                                      Blocking
                                    </div>
                                  )}
                                </td>
                                <td style={{ maxWidth: 320 }}>
                                  <div>{EXCEPTION_META[ex.type]?.whyBlocks || ex.message}</div>
                                  {ex.message && (
                                    <div className="pr-cell-hint">{ex.message}</div>
                                  )}
                                </td>
                                <td>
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
                                </td>
                                <td>
                                  {ex.status === 'open' ? (
                                    <span className="pr-muted">Awaiting resolution</span>
                                  ) : (
                                    <div className="pr-cell-stack">
                                      <span>{ex.resolution_note || ex.resolution || '—'}</span>
                                      {ex.resolved_at && (
                                        <span className="pr-cell-hint">
                                          {ex.resolved_by_name || ex.resolved_by} ·{' '}
                                          {formatDateTimeUk(ex.resolved_at)}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </td>
                                <td className="pr-num">
                                  <Button
                                    variant={ex.status === 'open' ? 'primary' : 'secondary'}
                                    size="sm"
                                    disabled={isLocked}
                                    title={
                                      isLocked
                                        ? 'Locked pay week is read-only'
                                        : 'Resolve this exception'
                                    }
                                    onClick={() => setResolvingException(ex)}
                                  >
                                    {ex.status === 'open' ? 'Resolve' : 'Update'}
                                  </Button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </Card>
                )}

                {activeTab === 'adjustments' && (
                  <Card
                    title="Adjustments"
                    subtitle="Adjustments can never be deleted — reverse a mistake to create an opposite linked entry."
                    action={
                      <Button
                        variant="primary"
                        size="sm"
                        leftIcon={<Plus size={14} />}
                        onClick={() => setAddAdjState({ open: true })}
                        title={
                          isLocked
                            ? 'Week is locked: new adjustments go into the next open pay period'
                            : 'Add adjustment'
                        }
                      >
                        Add Adjustment
                      </Button>
                    }
                  >
                    {(adjustmentsQuery.data || []).length === 0 ? (
                      <div className="pr-empty">
                        <div className="pr-empty__title">No adjustments in this pay period</div>
                        <p className="pr-empty__text">
                          Create bonuses, deductions, time corrections, or previous period
                          corrections with a required reason.
                        </p>
                      </div>
                    ) : (
                      <div className="pr-table-wrap">
                        <table className="pr-table">
                          <thead>
                            <tr>
                              <th>Guard</th>
                              <th>Day</th>
                              <th>Type</th>
                              <th className="pr-num">Minutes / Amount</th>
                              <th>Reason</th>
                              <th>Created By & When</th>
                              <th>Reversal Link</th>
                              <th className="pr-num">Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(adjustmentsQuery.data || []).map((adj) => (
                              <tr key={adj.id}>
                                <td style={{ fontWeight: 600 }}>
                                  {adj.user_name ||
                                    employeeDirectory.get(adj.user_id)?.name ||
                                    adj.user_id}
                                </td>
                                <td style={{ whiteSpace: 'nowrap' }}>
                                  {adj.work_date ? formatShortDayDate(adj.work_date) : 'Period-wide'}
                                </td>
                                <td>
                                  <div>{getAdjustmentTypeLabel(adj.type)}</div>
                                  {(adj.routed_to_next_open_period ||
                                    (adj.original_period_id &&
                                      adj.original_period_id !== adj.period_id)) && (
                                    <span className="badge badge-warning">
                                      Routed from locked period
                                    </span>
                                  )}
                                </td>
                                <td className="pr-num pr-mono">
                                  {adj.amount_pence !== null && adj.amount_pence !== undefined
                                    ? formatMoneyPence(adj.amount_pence, currency)
                                    : adj.minutes !== null && adj.minutes !== undefined
                                    ? formatMinutesAsHours(adj.minutes)
                                    : '—'}
                                </td>
                                <td style={{ maxWidth: 280 }}>{adj.reason}</td>
                                <td>
                                  <div className="pr-cell-stack">
                                    <span>{adj.created_by_name || adj.created_by}</span>
                                    <span className="pr-cell-hint">
                                      {formatDateTimeUk(adj.created_at)}
                                    </span>
                                  </div>
                                </td>
                                <td>
                                  {adj.reverses_id ? (
                                    <span className="badge badge-info">
                                      Reverses {adj.reverses_id.slice(0, 8)}
                                    </span>
                                  ) : adj.is_reversed ? (
                                    <span className="badge badge-neutral">
                                      Reversed{' '}
                                      {adj.reversed_by_id
                                        ? `(${adj.reversed_by_id.slice(0, 8)})`
                                        : ''}
                                    </span>
                                  ) : (
                                    <span className="pr-muted">Active</span>
                                  )}
                                </td>
                                <td className="pr-num">
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    leftIcon={<RotateCcw size={13} />}
                                    disabled={
                                      isLocked || Boolean(adj.is_reversed) || Boolean(adj.reverses_id)
                                    }
                                    title={
                                      isLocked
                                        ? 'Locked pay week is read-only'
                                        : adj.is_reversed
                                        ? 'Already reversed'
                                        : adj.reverses_id
                                        ? 'Reversal entry cannot be reversed'
                                        : 'Reverse with an opposite linked entry'
                                    }
                                    onClick={() => setReversingAdjustment(adj)}
                                  >
                                    Reverse
                                  </Button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </Card>
                )}

                {activeTab === 'exports' && (
                  <Card
                    title="Saved Exports"
                    subtitle="Approved hours and gross pay exports saved with SHA-256 verification so repeat downloads match the original file."
                  >
                    {exportsQuery.isLoading ? (
                      <PayrollPageSkeleton rows={4} />
                    ) : exportsQuery.error ? (
                      <ErrorBanner
                        message={
                          exportsQuery.error instanceof Error
                            ? exportsQuery.error.message
                            : 'Failed to load export history.'
                        }
                      />
                    ) : (exportsQuery.data || []).length === 0 ? (
                      <div className="pr-empty">
                        <Download size={28} />
                        <div className="pr-empty__title">No exports generated yet</div>
                        <p className="pr-empty__text">
                          Once this pay period is Approved or Locked, use the Export button above
                          to download an Excel workbook or CSV ZIP archive.
                        </p>
                      </div>
                    ) : (
                      <div className="pr-table-wrap">
                        <table className="pr-table">
                          <thead>
                            <tr>
                              <th>Date</th>
                              <th>Who</th>
                              <th>Format</th>
                              <th>Run</th>
                              <th>Checksum</th>
                              <th className="pr-num">Size</th>
                              <th className="pr-num">Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(exportsQuery.data || []).map((exp) => (
                              <tr key={exp.id}>
                                <td style={{ whiteSpace: 'nowrap' }}>
                                  {formatDateTimeUk(exp.exported_at)}
                                </td>
                                <td>{exp.exported_by_name || exp.exported_by}</td>
                                <td>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                    <span className="badge badge-info">
                                      {exp.format === 'csv' ? 'CSV (.zip)' : 'Excel (.xlsx)'}
                                    </span>
                                    {exp.include_id_number && (
                                      <span className="badge badge-neutral">ID included</span>
                                    )}
                                  </div>
                                </td>
                                <td>#{exp.run_number}</td>
                                <td className="pr-mono" style={{ fontSize: 12 }}>
                                  {exp.checksum.slice(0, 12)}…
                                </td>
                                <td className="pr-num pr-mono">
                                  {(exp.size_bytes / 1024).toFixed(1)} KB
                                </td>
                                <td className="pr-num">
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    leftIcon={<Download size={13} />}
                                    isLoading={downloadingExportId === exp.id}
                                    disabled={downloadingExportId !== null}
                                    onClick={() => handleDownloadSavedExport(exp)}
                                  >
                                    Download again
                                  </Button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </Card>
                )}

                {activeTab === 'history' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <Card
                      title="Calculation Runs"
                      subtitle="Latest run is current; previous runs remain preserved for audit."
                    >
                      {(historyQuery.data?.runs || []).length === 0 ? (
                        <div className="pr-empty">
                          <div className="pr-empty__title">No calculation runs recorded yet</div>
                          <p className="pr-empty__text">
                            Use the Calculate button above to generate Run #1 for this period.
                          </p>
                        </div>
                      ) : (
                        <div className="pr-table-wrap">
                          <table className="pr-table">
                            <thead>
                              <tr>
                                <th>Run</th>
                                <th>Calculated By</th>
                                <th>Calculated At</th>
                                <th className="pr-num">Guards</th>
                                <th className="pr-num">Gross Total</th>
                                <th>Input Hash</th>
                              </tr>
                            </thead>
                            <tbody>
                              {(historyQuery.data?.runs || []).map((run) => (
                                <tr key={run.id}>
                                  <td>
                                    <span style={{ fontWeight: 700 }}>#{run.run_number}</span>{' '}
                                    {run.is_current && (
                                      <span className="badge badge-success">Current</span>
                                    )}
                                  </td>
                                  <td>{run.calculated_by_name || run.calculated_by}</td>
                                  <td>{formatDateTimeUk(run.calculated_at)}</td>
                                  <td className="pr-num">{run.totals.guard_count}</td>
                                  <td className="pr-num pr-mono">
                                    {formatMoneyPence(run.totals.total_gross_pence, currency)}
                                  </td>
                                  <td className="pr-mono" style={{ fontSize: 12 }}>
                                    {run.input_hash.slice(0, 14)}…
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </Card>

                    <Card
                      title="Status Changes & Audit History"
                      subtitle="Every status transition, calculation event, and unlock reason."
                    >
                      {(historyQuery.data?.history || []).length === 0 ? (
                        <div className="pr-empty">
                          <div className="pr-empty__title">No status history recorded yet</div>
                          <p className="pr-empty__text">
                            Approvals, locks, unlocks, and calculation status changes appear here.
                          </p>
                        </div>
                      ) : (
                        <div className="pr-table-wrap">
                          <table className="pr-table">
                            <thead>
                              <tr>
                                <th>When</th>
                                <th>Action</th>
                                <th>Transition</th>
                                <th>By</th>
                                <th>Reason / Notes</th>
                              </tr>
                            </thead>
                            <tbody>
                              {(historyQuery.data?.history || []).map((h) => (
                                <tr key={h.id}>
                                  <td style={{ whiteSpace: 'nowrap' }}>
                                    {formatDateTimeUk(h.created_at)}
                                  </td>
                                  <td style={{ fontWeight: 600 }}>{h.action}</td>
                                  <td>
                                    {h.from_status ? `${h.from_status} → ` : ''}
                                    <strong>{h.to_status}</strong>
                                  </td>
                                  <td>{h.actor_name || h.actor_id}</td>
                                  <td>{h.reason || '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </Card>
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {/* Confirmation Modal (Calculate / Approve / Lock) */}
        <Modal
          isOpen={confirmAction !== null}
          onClose={() => !mutatingAction && setConfirmAction(null)}
          title={
            confirmAction === 'calculate'
              ? 'Calculate Pay Period'
              : confirmAction === 'approve'
              ? 'Approve Pay Period'
              : 'Lock Pay Period'
          }
          maxWidth="460px"
          footer={
            <>
              <Button
                variant="secondary"
                onClick={() => setConfirmAction(null)}
                disabled={mutatingAction !== null}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                isLoading={mutatingAction !== null}
                disabled={mutatingAction !== null}
                onClick={runConfirmedAction}
              >
                {confirmAction === 'calculate'
                  ? 'Run Calculate'
                  : confirmAction === 'approve'
                  ? 'Confirm Approve'
                  : 'Confirm Lock'}
              </Button>
            </>
          }
        >
          <p style={{ margin: 0, lineHeight: 1.5, fontSize: 13.5 }}>
            {confirmAction === 'calculate' &&
              'This runs the payroll engine across the full week and creates a new saved calculation run. Earlier runs remain in history.'}
            {confirmAction === 'approve' &&
              'Approving freezes the current calculation run and sets daily guard records to Approved. Make sure all exceptions are resolved and calculations are up to date.'}
            {confirmAction === 'lock' &&
              'Locking makes this entire pay week read-only and marks daily records as Locked. Future edits require unlocking with an audit reason.'}
          </p>
        </Modal>

        {/* Unlock Modal (Reason Required) */}
        <Modal
          isOpen={unlockModalOpen}
          onClose={() => !mutatingAction && setUnlockModalOpen(false)}
          title="Unlock Pay Period"
          maxWidth="480px"
          footer={
            <>
              <Button
                variant="secondary"
                onClick={() => setUnlockModalOpen(false)}
                disabled={mutatingAction !== null}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                type="submit"
                form="pr-unlock-form"
                isLoading={mutatingAction === 'unlock'}
                disabled={mutatingAction !== null || !unlockReason.trim()}
              >
                Unlock Period
              </Button>
            </>
          }
        >
          <form id="pr-unlock-form" onSubmit={handleUnlockSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5 }}>
              Unlocking returns the week to <strong>In review</strong>, marks daily records{' '}
              <strong>Provisional</strong> again, and starts a new calculation revision while keeping
              the approved run in History.
            </p>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
              <span style={{ fontWeight: 600 }}>Reason for unlocking (required)</span>
              <textarea
                className="pr-textarea"
                value={unlockReason}
                onChange={(e) => setUnlockReason(e.target.value)}
                placeholder="Explain why this approved or locked week is being reopened..."
                required
              />
            </label>
          </form>
        </Modal>

        {/* Approval Refused Modal */}
        <Modal
          isOpen={refusalReasons !== null}
          onClose={() => setRefusalReasons(null)}
          title="Approval Refused"
          maxWidth="560px"
          footer={
            <Button variant="primary" onClick={() => setRefusalReasons(null)}>
              Close
            </Button>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="pr-banner pr-banner--danger">
              <span>This pay period cannot be approved until the items below are resolved:</span>
            </div>
            {(refusalReasons || []).map((reason, idx) => {
              const code = reason.code || '';
              const isExc = code.includes('EXCEPTION');
              const isQuery = code.includes('QUERY') || code.includes('TICKET');
              const isCalc =
                code.includes('HASH') ||
                code.includes('RUN') ||
                code.includes('RECALC') ||
                code.includes('STALE') ||
                code.includes('CHANGED');

              return (
                <div
                  key={`${code}-${idx}`}
                  className="pr-section-box"
                  style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13.5 }}>{reason.message}</div>
                    <div className="pr-cell-hint">{reason.code}</div>
                  </div>
                  <div>
                    {isExc && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setRefusalReasons(null);
                          setActiveTab('exceptions');
                        }}
                      >
                        Go to Exceptions
                      </Button>
                    )}
                    {isQuery && (
                      <Button
                        variant="secondary"
                        size="sm"
                        leftIcon={<MessageSquare size={13} />}
                        onClick={() => {
                          setRefusalReasons(null);
                          navigate(`/payroll/queries?period=${period?.id || ''}`);
                        }}
                      >
                        Go to Pay Queries
                      </Button>
                    )}
                    {isCalc && !isLocked && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          setRefusalReasons(null);
                          setConfirmAction('calculate');
                        }}
                      >
                        Calculate Now
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Modal>

        {/* Day Detail Drawer */}
        {period && activeCell && selectedDrawerData && (
          <DayDetailDrawer
            isOpen={Boolean(activeCell)}
            period={period}
            userId={activeCell.userId}
            userName={activeCell.userName}
            workDate={activeCell.workDate}
            currency={currency}
            dailyRecord={selectedDrawerData.dailyRecord}
            runLines={selectedDrawerData.runLines}
            exceptions={selectedDrawerData.exceptions}
            tickets={selectedDrawerData.tickets}
            onClose={closeDrawer}
            onResolveException={(ex) => setResolvingException(ex)}
            onAddAdjustment={(uid, wd) =>
              setAddAdjState({ open: true, defaultUserId: uid, defaultWorkDate: wd })
            }
          />
        )}

        {/* Resolve Exception Modal */}
        <ResolveExceptionModal
          exception={resolvingException}
          isPeriodLocked={isLocked}
          onClose={() => setResolvingException(null)}
          onResolved={() => {
            setResolvingException(null);
            invalidatePeriod();
          }}
        />

        {/* Add Adjustment Modal */}
        <AddAdjustmentModal
          isOpen={addAdjState.open}
          period={period}
          employees={periodEmployeeChoices}
          defaultUserId={addAdjState.defaultUserId}
          defaultWorkDate={addAdjState.defaultWorkDate}
          onClose={() => setAddAdjState({ open: false })}
          onCreated={() => {
            setAddAdjState({ open: false });
            invalidatePeriod();
          }}
        />

        {/* Reverse Adjustment Modal */}
        <ReverseAdjustmentModal
          adjustment={reversingAdjustment}
          periodStatus={period?.status}
          onClose={() => setReversingAdjustment(null)}
          onReversed={() => {
            setReversingAdjustment(null);
            invalidatePeriod();
          }}
        />
      </div>
    </PayrollAdminGate>
  );
};

export default PeriodDetailPage;
