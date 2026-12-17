import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  History,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import { api } from '../../../api/client';
import { Card } from '../../../components/common/Card';
import { Button } from '../../../components/common/Button';
import { ErrorBanner } from '../../../components/common/ErrorBanner';
import { Modal } from '../../../components/common/Modal';
import { createRequestId, payrollApi } from '../api';
import type {
  BillingDayStatus,
  BillingVarianceCategory,
  PayrollBillingDaySummary,
  PayrollClientContractRecord,
  PayrollExportRecord,
} from '../types';
import {
  formatDateTimeUk,
  formatMinutesAsHours,
  formatMoneyPence,
  formatPeriodRange,
  formatShortDayDate,
  isPeriodApprovedFrozen,
  signedPoundsToPence,
} from '../utils';
import { PayrollAdminGate } from '../components/PayrollAdminGate';
import { PayrollPageSkeleton } from '../components/PayrollSkeleton';
import '../payroll.css';

type BillingTab = 'reconciliation' | 'contracts' | 'exports';

function getCurrentMonthYm(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function getTodayYmd(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseTabFromHash(hash: string): BillingTab {
  const clean = hash.replace(/^#/, '');
  const p = new URLSearchParams(clean);
  const t = p.get('tab');
  if (t === 'contracts' || t === 'exports' || t === 'reconciliation') return t;
  return 'reconciliation';
}

function getBillingStatusLabel(status: BillingDayStatus): string {
  switch (status) {
    case 'OK':
      return 'OK';
    case 'SHORTFALL_EXPLAINED':
      return 'Shortfall explained';
    case 'NEEDS_EXPLANATION':
      return 'Needs explanation';
    case 'PENDING_APPROVAL':
      return 'Waiting for week approval';
    default:
      return status;
  }
}

function getBillingStatusBadgeClass(status: BillingDayStatus): string {
  switch (status) {
    case 'OK':
      return 'badge-success';
    case 'SHORTFALL_EXPLAINED':
      return 'badge-info';
    case 'NEEDS_EXPLANATION':
      return 'badge-danger';
    case 'PENDING_APPROVAL':
      return 'badge-warning';
    default:
      return 'badge-neutral';
  }
}

function getVarianceCategoryLabel(cat: BillingVarianceCategory | null): string {
  switch (cat) {
    case 'guard_absent':
      return 'Guard absent';
    case 'late_arrival':
      return 'Late arrival';
    case 'no_cover':
      return 'No cover';
    case 'client_cancelled':
      return 'Client cancelled';
    case 'other':
      return 'Other';
    default:
      return '—';
  }
}

function hoursStrFromMinutes(mins: number): string {
  return (mins / 60).toFixed(2).replace(/\.00$/, '');
}

function parseHoursInputToMinutes(raw: string): number | null {
  const t = raw.trim();
  if (!t || !/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const mins = Math.round(Number(t) * 60);
  return Number.isSafeInteger(mins) && mins >= 0 ? mins : null;
}

export const BillingPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const defaultMonth = useMemo(() => getCurrentMonthYm(), []);
  const defaultEffectiveDate = useMemo(() => getTodayYmd(), []);

  const activeTab = useMemo(() => parseTabFromHash(location.hash), [location.hash]);
  const setActiveTab = (tab: BillingTab) => {
    navigate(
      {
        pathname: location.pathname,
        search: location.search,
        hash: `#tab=${tab}`,
      },
      { replace: false }
    );
  };

  const urlClientId = searchParams.get('client') || '';
  const month = searchParams.get('month') || defaultMonth;

  const [actionError, setActionError] = useState<string | null>(null);

  // Export menu state
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'xlsx' | 'pdf' | null>(null);
  const [downloadingExportId, setDownloadingExportId] = useState<string | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handleOutside = (ev: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(ev.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setExportMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [exportMenuOpen]);

  // Day Drawer state
  const [selectedCell, setSelectedCell] = useState<{
    branchId: string;
    branchName: string;
    workDate: string;
  } | null>(null);
  const [expCategory, setExpCategory] = useState<BillingVarianceCategory>('guard_absent');
  const [expNote, setExpNote] = useState('');
  const [savingExplanation, setSavingExplanation] = useState(false);

  const [extraHoursInput, setExtraHoursInput] = useState('0');
  const [extraNote, setExtraNote] = useState('');
  const [savingExtra, setSavingExtra] = useState(false);

  // Contract modal state
  const [contractModalBranch, setContractModalBranch] = useState<{
    branchId: string;
    branchName: string;
    existing: PayrollClientContractRecord | null;
  } | null>(null);
  const [ratePounds, setRatePounds] = useState('20.00');
  const [monHours, setMonHours] = useState('12');
  const [tueHours, setTueHours] = useState('12');
  const [wedHours, setWedHours] = useState('12');
  const [thuHours, setThuHours] = useState('12');
  const [friHours, setFriHours] = useState('12');
  const [satHours, setSatHours] = useState('0');
  const [sunHours, setSunHours] = useState('0');
  const [effectiveFrom, setEffectiveFrom] = useState(defaultEffectiveDate);
  const [contractReason, setContractReason] = useState('');
  const [savingContract, setSavingContract] = useState(false);

  const [historyBranch, setHistoryBranch] = useState<{
    branchId: string;
    branchName: string;
  } | null>(null);

  // Queries
  const clientsQuery = useQuery({
    queryKey: ['clients', 'list'],
    queryFn: () => api.getClients({ limit: 100 }),
  });

  const clients = useMemo(() => {
    const raw: any = clientsQuery.data;
    const items: any[] = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
    return items
      .filter((c) => c?.id)
      .map((c) => ({ id: String(c.id), name: String(c.name) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [clientsQuery.data]);

  const effectiveClientId = useMemo(() => {
    if (urlClientId && clients.some((c) => c.id === urlClientId)) return urlClientId;
    return clients[0]?.id || '';
  }, [urlClientId, clients]);

  const updateParams = (updates: Record<string, string>) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(updates)) {
      if (!v) next.delete(k);
      else next.set(k, v);
    }
    setSearchParams(next, { replace: false });
  };

  const summaryQuery = useQuery({
    queryKey: ['payroll', 'billing', 'summary', effectiveClientId, month],
    queryFn: () => payrollApi.getBillingSummary({ clientId: effectiveClientId, month }),
    enabled: Boolean(effectiveClientId && month),
  });

  const contractsQuery = useQuery({
    queryKey: ['payroll', 'billing', 'contracts', effectiveClientId],
    queryFn: () => payrollApi.listBillingContracts({ clientId: effectiveClientId }),
    enabled: Boolean(effectiveClientId),
  });

  const billingExportsQuery = useQuery({
    queryKey: ['payroll', 'billing', 'exports', effectiveClientId, month],
    queryFn: () => payrollApi.listBillingExports({ clientId: effectiveClientId, month }),
    enabled: Boolean(effectiveClientId && month),
  });

  const branchHistoryQuery = useQuery({
    queryKey: ['payroll', 'billing', 'contract-history', historyBranch?.branchId || ''],
    queryFn: () => payrollApi.getBillingContractHistory(historyBranch!.branchId),
    enabled: Boolean(historyBranch?.branchId),
  });

  const refreshBilling = () => {
    queryClient.invalidateQueries({ queryKey: ['payroll', 'billing'] });
  };

  // Automatically reflect newly approved or reopened weeks in Billing via SSE
  useEffect(() => {
    return payrollApi.subscribePayrollEvents((event) => {
      if (event.type === 'period_updated' || event.type === 'daily_pay_generated') {
        queryClient.invalidateQueries({ queryKey: ['payroll', 'billing'] });
      }
    });
  }, [queryClient]);

  // Resolve live selected day directly from summaryQuery so drawer stays synced after saves
  const activeDay: PayrollBillingDaySummary | null = useMemo(() => {
    if (!selectedCell || !summaryQuery.data) return null;
    const branch = summaryQuery.data.branches.find(
      (b) => b.branch_id === selectedCell.branchId
    );
    return branch?.days.find((d) => d.work_date === selectedCell.workDate) || null;
  }, [selectedCell, summaryQuery.data]);

  const openDayDrawer = (branchId: string, branchName: string, day: PayrollBillingDaySummary) => {
    setActionError(null);
    setSelectedCell({ branchId, branchName, workDate: day.work_date });
    setExpCategory(day.explanation_category || 'guard_absent');
    setExpNote(day.explanation_note || '');
    setExtraHoursInput(
      day.client_requested_extra_minutes > 0
        ? hoursStrFromMinutes(day.client_requested_extra_minutes)
        : hoursStrFromMinutes(Math.max(0, day.worked_minutes - day.contracted_minutes))
    );
    setExtraNote(day.extra_hours_note || '');
  };

  const openContractEditor = (
    branchId: string,
    branchName: string,
    existing: PayrollClientContractRecord | null
  ) => {
    setActionError(null);
    setContractModalBranch({ branchId, branchName, existing });
    if (existing) {
      setRatePounds((existing.client_rate_pence / 100).toFixed(2));
      setMonHours(hoursStrFromMinutes(existing.mon_minutes));
      setTueHours(hoursStrFromMinutes(existing.tue_minutes));
      setWedHours(hoursStrFromMinutes(existing.wed_minutes));
      setThuHours(hoursStrFromMinutes(existing.thu_minutes));
      setFriHours(hoursStrFromMinutes(existing.fri_minutes));
      setSatHours(hoursStrFromMinutes(existing.sat_minutes));
      setSunHours(hoursStrFromMinutes(existing.sun_minutes));
    } else {
      setRatePounds('20.00');
      setMonHours('12');
      setTueHours('12');
      setWedHours('12');
      setThuHours('12');
      setFriHours('12');
      setSatHours('0');
      setSunHours('0');
    }
    setEffectiveFrom(defaultEffectiveDate);
    setContractReason('');
  };

  const handleSaveContract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contractModalBranch) return;
    setActionError(null);

    const ratePence = signedPoundsToPence(ratePounds);
    if (ratePence === null || ratePence < 0) {
      setActionError('Enter a valid non-negative client billing rate in pounds (e.g. 22.50).');
      return;
    }

    const weekdayVals = [monHours, tueHours, wedHours, thuHours, friHours, satHours, sunHours].map(
      parseHoursInputToMinutes
    );
    if (weekdayVals.some((v) => v === null)) {
      setActionError('Weekday contracted hours must be valid non-negative numbers (up to 2 decimals).');
      return;
    }
    if (!contractReason.trim()) {
      setActionError('A reason is required when setting or changing a contract.');
      return;
    }

    const [mon, tue, wed, thu, fri, sat, sun] = weekdayVals as number[];
    setSavingContract(true);
    try {
      await payrollApi.createBillingContract({
        request_id: createRequestId(),
        branch_id: contractModalBranch.branchId,
        client_rate_pence: ratePence,
        currency: summaryQuery.data?.currency || 'GBP',
        mon_minutes: mon,
        tue_minutes: tue,
        wed_minutes: wed,
        thu_minutes: thu,
        fri_minutes: fri,
        sat_minutes: sat,
        sun_minutes: sun,
        effective_from: effectiveFrom,
        reason: contractReason.trim(),
      });
      setContractModalBranch(null);
      refreshBilling();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save contract.');
    } finally {
      setSavingContract(false);
    }
  };

  const handleSaveExplanation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCell) return;
    if (!expNote.trim()) {
      setActionError('Enter an explanation note for the shortfall.');
      return;
    }
    setActionError(null);
    setSavingExplanation(true);
    try {
      await payrollApi.saveBillingExplanation(selectedCell.branchId, selectedCell.workDate, {
        request_id: createRequestId(),
        category: expCategory,
        note: expNote.trim(),
      });
      refreshBilling();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save explanation.');
    } finally {
      setSavingExplanation(false);
    }
  };

  const handleSaveExtraHours = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCell) return;
    const mins = parseHoursInputToMinutes(extraHoursInput);
    if (mins === null) {
      setActionError('Enter a valid non-negative number of extra hours (up to 2 decimals).');
      return;
    }
    if (!extraNote.trim()) {
      setActionError('A note is required when marking client-requested extra hours.');
      return;
    }
    setActionError(null);
    setSavingExtra(true);
    try {
      await payrollApi.markBillingExtraHours(selectedCell.branchId, selectedCell.workDate, {
        request_id: createRequestId(),
        extra_minutes: mins,
        note: extraNote.trim(),
      });
      refreshBilling();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to mark client-requested extra hours.');
    } finally {
      setSavingExtra(false);
    }
  };

  const handleExport = async (format: 'xlsx' | 'pdf') => {
    if (!effectiveClientId || !month) return;
    setActionError(null);
    setExportMenuOpen(false);
    setExportingFormat(format);
    try {
      await payrollApi.exportBillingDownload({
        clientId: effectiveClientId,
        month,
        format,
      });
      queryClient.invalidateQueries({
        queryKey: ['payroll', 'billing', 'exports', effectiveClientId, month],
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to export billing summary.');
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
      setActionError(err instanceof Error ? err.message : 'Failed to download saved billing export.');
    } finally {
      setDownloadingExportId(null);
    }
  };

  const currency = summaryQuery.data?.currency || 'GBP';
  const loadError =
    clientsQuery.error instanceof Error
      ? clientsQuery.error.message
      : summaryQuery.error instanceof Error
      ? summaryQuery.error.message
      : contractsQuery.error instanceof Error
      ? contractsQuery.error.message
      : null;

  return (
    <PayrollAdminGate>
      <div className="pr-page">
        <div className="pr-header">
          <div>
            <h1 className="pr-title">Billing Reconciliation</h1>
            <p className="pr-subtitle">
              Reconcile contracted branch hours against approved payroll worked hours. Guard pay
              rates and personal details are never shown here.
            </p>
          </div>

          <div className="pr-actions">
            <select
              className="pr-select"
              value={effectiveClientId}
              onChange={(e) => updateParams({ client: e.target.value })}
              aria-label="Select client"
            >
              {clients.length === 0 ? (
                <option value="">No clients available</option>
              ) : (
                clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))
              )}
            </select>

            <input
              type="month"
              className="pr-input"
              value={month}
              onChange={(e) => updateParams({ month: e.target.value || defaultMonth })}
              aria-label="Select billing month"
            />

            <Button
              variant="secondary"
              size="sm"
              leftIcon={<RefreshCw size={14} />}
              onClick={refreshBilling}
              disabled={summaryQuery.isFetching || contractsQuery.isFetching}
            >
              Refresh
            </Button>

            <div className="pr-export-wrap" ref={exportMenuRef}>
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Download size={14} />}
                rightIcon={<ChevronDown size={13} />}
                isLoading={exportingFormat !== null}
                disabled={!effectiveClientId || exportingFormat !== null}
                onClick={() => setExportMenuOpen((prev) => !prev)}
              >
                {exportingFormat ? `Exporting ${exportingFormat.toUpperCase()}...` : 'Export'}
              </Button>
              {exportMenuOpen && effectiveClientId && (
                <div className="pr-export-menu" role="menu">
                  <button
                    type="button"
                    className="pr-export-item"
                    disabled={exportingFormat !== null}
                    onClick={() => handleExport('xlsx')}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <FileSpreadsheet size={15} /> Excel (.xlsx)
                    </span>
                    <span className="pr-cell-hint">3 sheets</span>
                  </button>
                  <button
                    type="button"
                    className="pr-export-item"
                    disabled={exportingFormat !== null}
                    onClick={() => handleExport('pdf')}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <FileText size={15} /> PDF Summary (.pdf)
                    </span>
                    <span className="pr-cell-hint">Monthly</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        <ErrorBanner message={loadError || actionError} onDismiss={() => setActionError(null)} />

        <div className="pr-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'reconciliation'}
            className={`pr-tab ${activeTab === 'reconciliation' ? 'pr-tab--active' : ''}`}
            onClick={() => setActiveTab('reconciliation')}
          >
            <Calendar size={15} />
            Reconciliation
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'contracts'}
            className={`pr-tab ${activeTab === 'contracts' ? 'pr-tab--active' : ''}`}
            onClick={() => setActiveTab('contracts')}
          >
            <Building2 size={15} />
            Contracts ({contractsQuery.data?.branches.length || 0})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'exports'}
            className={`pr-tab ${activeTab === 'exports' ? 'pr-tab--active' : ''}`}
            onClick={() => setActiveTab('exports')}
          >
            <Download size={15} />
            Exports ({(billingExportsQuery.data || []).length})
          </button>
        </div>

        {!effectiveClientId ? (
          clientsQuery.isLoading ? (
            <PayrollPageSkeleton rows={6} />
          ) : (
            <Card title="Select a Client">
              <div className="pr-empty">
                <Building2 size={30} />
                <div className="pr-empty__title">No clients found</div>
                <p className="pr-empty__text">
                  Create a client and branches first to set contracts and reconcile monthly
                  billable hours.
                </p>
              </div>
            </Card>
          )
        ) : activeTab === 'reconciliation' ? (
          summaryQuery.isLoading ? (
            <PayrollPageSkeleton rows={7} />
          ) : !summaryQuery.data ? null : (
            <>
              {/* 7 Summary Cards */}
              <div className="pr-summary-grid">
                <div className="pr-stat-card">
                  <span className="pr-stat-card__label">Contracted Hours</span>
                  <span className="pr-stat-card__value">
                    {formatMinutesAsHours(summaryQuery.data.totals.contracted_minutes)}
                  </span>
                </div>
                <div className="pr-stat-card">
                  <span className="pr-stat-card__label">Worked Hours</span>
                  <span className="pr-stat-card__value">
                    {formatMinutesAsHours(summaryQuery.data.totals.worked_minutes)}
                  </span>
                  <span className="pr-stat-card__sub">Approved weeks</span>
                </div>
                <div className="pr-stat-card">
                  <span className="pr-stat-card__label">Billable Hours</span>
                  <span className="pr-stat-card__value">
                    {formatMinutesAsHours(summaryQuery.data.totals.billable_minutes)}
                  </span>
                </div>
                <div className="pr-stat-card">
                  <span className="pr-stat-card__label">Shortfall Hours</span>
                  <span className="pr-stat-card__value">
                    {formatMinutesAsHours(summaryQuery.data.totals.shortfall_minutes)}
                  </span>
                  {summaryQuery.data.totals.needs_explanation_days > 0 && (
                    <span className="pr-cell-hint" style={{ color: 'var(--color-danger)' }}>
                      {summaryQuery.data.totals.needs_explanation_days}{' '}
                      {summaryQuery.data.totals.needs_explanation_days === 1 ? 'day needs' : 'days need'} explanation
                    </span>
                  )}
                </div>
                <div className="pr-stat-card">
                  <span className="pr-stat-card__label">Extra Not Billed</span>
                  <span className="pr-stat-card__value">
                    {formatMinutesAsHours(summaryQuery.data.totals.extra_not_billed_minutes)}
                  </span>
                </div>
                <div className="pr-stat-card">
                  <span className="pr-stat-card__label">Waiting for week approval</span>
                  <span className="pr-stat-card__value">
                    {formatMinutesAsHours(summaryQuery.data.totals.pending_approval_minutes)}
                  </span>
                  <span className="pr-stat-card__sub">Never billed until approved</span>
                </div>
                <div className="pr-stat-card">
                  <span className="pr-stat-card__label">Billing Amount</span>
                  <span className="pr-stat-card__value pr-mono">
                    {formatMoneyPence(summaryQuery.data.totals.amount_pence, currency)}
                  </span>
                  <span className="pr-stat-card__sub">Billing summary, not invoice</span>
                </div>
              </div>

              {summaryQuery.data.branches.length === 0 ? (
                <Card title="No Branches">
                  <div className="pr-empty">
                    <Building2 size={28} />
                    <div className="pr-empty__title">No active branches for this client</div>
                    <p className="pr-empty__text">
                      Assign branches to {summaryQuery.data.client.name} to track contracted vs
                      worked hours.
                    </p>
                  </div>
                </Card>
              ) : (
                summaryQuery.data.branches.map((branch) => (
                  <Card
                    key={branch.branch_id}
                    title={branch.branch_name}
                    subtitle={`Contracted ${formatMinutesAsHours(
                      branch.contracted_minutes
                    )} · Worked ${formatMinutesAsHours(
                      branch.worked_minutes
                    )} · Billable ${formatMinutesAsHours(
                      branch.billable_minutes
                    )} · Shortfall ${formatMinutesAsHours(
                      branch.shortfall_minutes
                    )} · Amount ${formatMoneyPence(branch.amount_pence, currency)}`}
                    action={
                      !branch.current_contract ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          leftIcon={<Plus size={13} />}
                          onClick={() => setActiveTab('contracts')}
                        >
                          Set Contract
                        </Button>
                      ) : (
                        <span className="badge badge-neutral">
                          Rate {formatMoneyPence(branch.current_contract.client_rate_pence, currency)}/hr
                        </span>
                      )
                    }
                  >
                    <div className="pr-table-wrap">
                      <table className="pr-table pr-table-clickable">
                        <thead>
                          <tr>
                            <th>Day</th>
                            <th className="pr-num">Rate</th>
                            <th className="pr-num">Contracted</th>
                            <th className="pr-num">Worked</th>
                            <th className="pr-num">Billable</th>
                            <th className="pr-num">Shortfall</th>
                            <th className="pr-num">Extra Not Billed</th>
                            <th className="pr-num">Waiting approval</th>
                            <th className="pr-num">Amount</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {branch.days.map((day) => (
                            <tr
                              key={day.work_date}
                              onClick={() => openDayDrawer(branch.branch_id, branch.branch_name, day)}
                            >
                              <td style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>
                                {formatShortDayDate(day.work_date)}
                              </td>
                              <td className="pr-num pr-mono">
                                {formatMoneyPence(day.client_rate_pence, currency)}/hr
                              </td>
                              <td className="pr-num">{formatMinutesAsHours(day.contracted_minutes)}</td>
                              <td className="pr-num">{formatMinutesAsHours(day.worked_minutes)}</td>
                              <td className="pr-num" style={{ fontWeight: 700 }}>
                                {formatMinutesAsHours(day.billable_minutes)}
                                {day.client_requested_extra_minutes > 0 && (
                                  <div className="pr-cell-hint">
                                    +{formatMinutesAsHours(day.client_requested_extra_minutes)} req.
                                  </div>
                                )}
                              </td>
                              <td className="pr-num">
                                {day.shortfall_minutes > 0
                                  ? formatMinutesAsHours(day.shortfall_minutes)
                                  : '—'}
                              </td>
                              <td className="pr-num">
                                {day.extra_not_billed_minutes > 0
                                  ? formatMinutesAsHours(day.extra_not_billed_minutes)
                                  : '—'}
                              </td>
                              <td className="pr-num">
                                {day.pending_approval_minutes > 0
                                  ? formatMinutesAsHours(day.pending_approval_minutes)
                                  : '—'}
                              </td>
                              <td className="pr-num pr-mono" style={{ fontWeight: 700 }}>
                                {formatMoneyPence(day.amount_pence, currency)}
                              </td>
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  <span
                                    className={`badge ${getBillingStatusBadgeClass(day.status)}`}
                                  >
                                    {getBillingStatusLabel(day.status)}
                                  </span>
                                  {day.status === 'PENDING_APPROVAL' && (
                                    <Link
                                      to={
                                        day.period_id
                                          ? `/payroll/periods/${day.period_id}`
                                          : '/payroll/periods'
                                      }
                                      onClick={(e) => e.stopPropagation()}
                                      title={
                                        day.period_start_date && day.period_end_date
                                          ? `Open ${formatPeriodRange(
                                              day.period_start_date,
                                              day.period_end_date
                                            )} in Pay Periods`
                                          : 'Open this week in Pay Periods'
                                      }
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 4,
                                        fontSize: 12,
                                        fontWeight: 600,
                                        color: 'var(--color-info)',
                                        textDecoration: 'underline',
                                        whiteSpace: 'nowrap',
                                      }}
                                    >
                                      {day.period_start_date && day.period_end_date
                                        ? formatPeriodRange(
                                            day.period_start_date,
                                            day.period_end_date
                                          )
                                        : 'Open week'}
                                      <ExternalLink size={11} />
                                    </Link>
                                  )}
                                  {day.needs_recheck && (
                                    <span className="badge badge-warning">Check again</span>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </Card>
                ))
              )}
            </>
          )
        ) : activeTab === 'contracts' ? (
          contractsQuery.isLoading ? (
            <PayrollPageSkeleton rows={5} />
          ) : (
            <Card
              title="Branch Billing Contracts"
              subtitle="Contract changes append a new effective-dated row and keep all previous contract versions intact."
            >
              {(contractsQuery.data?.branches || []).length === 0 ? (
                <div className="pr-empty">
                  <Building2 size={28} />
                  <div className="pr-empty__title">No branches found for this client</div>
                  <p className="pr-empty__text">
                    Add branches to configure Monday–Sunday contracted hours and billing rates.
                  </p>
                </div>
              ) : (
                <div className="pr-table-wrap">
                  <table className="pr-table">
                    <thead>
                      <tr>
                        <th>Branch</th>
                        <th className="pr-num">Rate</th>
                        <th>Mon–Fri (h)</th>
                        <th>Sat / Sun (h)</th>
                        <th>Effective From</th>
                        <th>Reason</th>
                        <th className="pr-num">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(contractsQuery.data?.branches || []).map((b) => {
                        const c = b.active_contract;
                        return (
                          <tr key={b.branch_id}>
                            <td style={{ fontWeight: 700 }}>{b.branch_name}</td>
                            <td className="pr-num pr-mono">
                              {c ? `${formatMoneyPence(c.client_rate_pence, c.currency)}/hr` : 'Not set'}
                            </td>
                            <td className="pr-mono" style={{ fontSize: 12.5 }}>
                              {c
                                ? [
                                    hoursStrFromMinutes(c.mon_minutes),
                                    hoursStrFromMinutes(c.tue_minutes),
                                    hoursStrFromMinutes(c.wed_minutes),
                                    hoursStrFromMinutes(c.thu_minutes),
                                    hoursStrFromMinutes(c.fri_minutes),
                                  ].join(' / ')
                                : '—'}
                            </td>
                            <td className="pr-mono" style={{ fontSize: 12.5 }}>
                              {c
                                ? `${hoursStrFromMinutes(c.sat_minutes)} / ${hoursStrFromMinutes(
                                    c.sun_minutes
                                  )}`
                                : '—'}
                            </td>
                            <td>{c ? formatShortDayDate(c.effective_from, true) : '—'}</td>
                            <td style={{ maxWidth: 220 }}>{c ? c.reason : '—'}</td>
                            <td className="pr-num">
                              <div style={{ display: 'inline-flex', gap: 8 }}>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  leftIcon={<History size={13} />}
                                  onClick={() =>
                                    setHistoryBranch({
                                      branchId: b.branch_id,
                                      branchName: b.branch_name,
                                    })
                                  }
                                >
                                  History ({b.history_count})
                                </Button>
                                <Button
                                  variant="primary"
                                  size="sm"
                                  onClick={() =>
                                    openContractEditor(b.branch_id, b.branch_name, b.active_contract)
                                  }
                                >
                                  {c ? 'Update' : 'Set Contract'}
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )
        ) : billingExportsQuery.isLoading ? (
          <PayrollPageSkeleton rows={4} />
        ) : (
          <Card
            title="Saved Billing Exports"
            subtitle={`Monthly exports for ${month} saved with SHA-256 verification.`}
          >
            {(billingExportsQuery.data || []).length === 0 ? (
              <div className="pr-empty">
                <Download size={28} />
                <div className="pr-empty__title">No billing exports for this client and month</div>
                <p className="pr-empty__text">
                  Use the Export button above to download an Excel workbook or PDF summary.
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
                      <th>Checksum</th>
                      <th className="pr-num">Size</th>
                      <th className="pr-num">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(billingExportsQuery.data || []).map((exp) => (
                      <tr key={exp.id}>
                        <td style={{ whiteSpace: 'nowrap' }}>{formatDateTimeUk(exp.exported_at)}</td>
                        <td>{exp.exported_by_name || exp.exported_by}</td>
                        <td>
                          <span className="badge badge-info">
                            {exp.format === 'pdf' ? 'PDF (.pdf)' : 'Excel (.xlsx)'}
                          </span>
                        </td>
                        <td className="pr-mono" style={{ fontSize: 12 }}>
                          {exp.checksum.slice(0, 12)}…
                        </td>
                        <td className="pr-num pr-mono">{(exp.size_bytes / 1024).toFixed(1)} KB</td>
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

        {/* Right Side Panel: Billing Day Reconciliation & History */}
        {selectedCell && activeDay && (
          <div className="pr-drawer-backdrop" onClick={() => setSelectedCell(null)}>
            <div className="pr-drawer" onClick={(e) => e.stopPropagation()}>
              <div className="pr-drawer__header">
                <div>
                  <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>
                    {selectedCell.branchName} — {formatShortDayDate(activeDay.work_date, true)}
                  </h3>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
                    <span className={`badge ${getBillingStatusBadgeClass(activeDay.status)}`}>
                      {getBillingStatusLabel(activeDay.status)}
                    </span>
                    {activeDay.needs_recheck && (
                      <span className="badge badge-warning">Check again</span>
                    )}
                    <span className="pr-mono" style={{ fontWeight: 700, fontSize: 14 }}>
                      {formatMoneyPence(activeDay.amount_pence, currency)}
                    </span>
                  </div>
                </div>
                <Button variant="ghost" size="sm" onClick={() => setSelectedCell(null)} aria-label="Close">
                  <X size={16} />
                </Button>
              </div>

              <div className="pr-drawer__body">
                {activeDay.needs_recheck && (
                  <div className="pr-banner pr-banner--warning">
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                      <AlertTriangle size={16} style={{ marginTop: 2 }} />
                      <span>
                        <strong>Check again:</strong> the payroll hours for this day changed after
                        the shortfall explanation was saved. Review and save to confirm.
                      </span>
                    </div>
                  </div>
                )}

                {/* Hours Summary Box */}
                <div className="pr-section-box">
                  <h4 className="pr-section-title">
                    <Clock size={15} /> Hours & Amount Breakdown
                  </h4>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 13 }}>
                    <div>
                      <span className="pr-muted">Contracted: </span>
                      <strong>{formatMinutesAsHours(activeDay.contracted_minutes)}</strong>
                    </div>
                    <div>
                      <span className="pr-muted">Approved Worked: </span>
                      <strong>{formatMinutesAsHours(activeDay.worked_minutes)}</strong>
                    </div>
                    <div>
                      <span className="pr-muted">Billable: </span>
                      <strong>{formatMinutesAsHours(activeDay.billable_minutes)}</strong>
                    </div>
                    <div>
                      <span className="pr-muted">Client Rate: </span>
                      <strong className="pr-mono">
                        {formatMoneyPence(activeDay.client_rate_pence, currency)}/hr
                      </strong>
                    </div>
                    <div>
                      <span className="pr-muted">Shortfall: </span>
                      <strong>{formatMinutesAsHours(activeDay.shortfall_minutes)}</strong>
                    </div>
                    <div>
                      <span className="pr-muted">Extra Not Billed: </span>
                      <strong>{formatMinutesAsHours(activeDay.extra_not_billed_minutes)}</strong>
                    </div>
                    <div>
                      <span className="pr-muted">Waiting for week approval: </span>
                      <strong>{formatMinutesAsHours(activeDay.pending_approval_minutes)}</strong>
                    </div>
                    <div>
                      <span className="pr-muted">Billing Amount: </span>
                      <strong className="pr-mono">
                        {formatMoneyPence(activeDay.amount_pence, currency)}
                      </strong>
                    </div>
                  </div>
                </div>

                {!isPeriodApprovedFrozen(activeDay.period_status) ? (
                  <div className="pr-banner pr-banner--info">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <span>
                        This pay week is not approved yet. Finished hours show as{' '}
                        <strong>Waiting for week approval</strong> and are never billed until the
                        week is Approved.
                      </span>
                      <div>
                        <Button
                          variant="secondary"
                          size="sm"
                          leftIcon={<ExternalLink size={13} />}
                          onClick={() =>
                            navigate(
                              activeDay.period_id
                                ? `/payroll/periods/${activeDay.period_id}`
                                : '/payroll/periods'
                            )
                          }
                        >
                          {activeDay.period_start_date && activeDay.period_end_date
                            ? `Open ${formatPeriodRange(
                                activeDay.period_start_date,
                                activeDay.period_end_date
                              )} in Pay Periods`
                            : 'Open week in Pay Periods'}
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Shortfall Explanation Form */}
                    {activeDay.shortfall_minutes > 0 && (
                      <form onSubmit={handleSaveExplanation} className="pr-section-box">
                        <h4 className="pr-section-title">
                          <AlertTriangle size={15} /> Shortfall Variance Explanation
                        </h4>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5 }}>
                          <span>Category</span>
                          <select
                            className="pr-select"
                            value={expCategory}
                            onChange={(e) => setExpCategory(e.target.value as BillingVarianceCategory)}
                          >
                            <option value="guard_absent">Guard absent</option>
                            <option value="late_arrival">Late arrival</option>
                            <option value="no_cover">No cover</option>
                            <option value="client_cancelled">Client cancelled</option>
                            <option value="other">Other</option>
                          </select>
                        </label>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5 }}>
                          <span>Explanation Note</span>
                          <textarea
                            className="pr-textarea"
                            value={expNote}
                            onChange={(e) => setExpNote(e.target.value)}
                            placeholder="Explain why worked hours were below contracted hours..."
                            required
                          />
                        </label>
                        <div>
                          <Button
                            type="submit"
                            variant="primary"
                            size="sm"
                            leftIcon={<CheckCircle2 size={14} />}
                            isLoading={savingExplanation}
                            disabled={savingExplanation || !expNote.trim()}
                          >
                            {activeDay.explanation_category ? 'Update Explanation' : 'Save Explanation'}
                          </Button>
                        </div>
                      </form>
                    )}

                    {/* Mark Extra Hours as Client Requested */}
                    {activeDay.worked_minutes > activeDay.contracted_minutes && (
                      <form onSubmit={handleSaveExtraHours} className="pr-section-box">
                        <h4 className="pr-section-title">
                          Mark Extra Hours as Client Requested
                        </h4>
                        <div className="pr-cell-hint">
                          Maximum extra worked above contract:{' '}
                          {formatMinutesAsHours(
                            activeDay.worked_minutes - activeDay.contracted_minutes
                          )}
                        </div>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5 }}>
                          <span>Billable Extra Hours (e.g. 1.5)</span>
                          <input
                            type="text"
                            className="pr-input"
                            value={extraHoursInput}
                            onChange={(e) => setExtraHoursInput(e.target.value)}
                          />
                        </label>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5 }}>
                          <span>Client Request Note (required)</span>
                          <textarea
                            className="pr-textarea"
                            value={extraNote}
                            onChange={(e) => setExtraNote(e.target.value)}
                            placeholder="Reference email / request approving extra cover..."
                            required
                          />
                        </label>
                        <div>
                          <Button
                            type="submit"
                            variant="secondary"
                            size="sm"
                            isLoading={savingExtra}
                            disabled={savingExtra || !extraNote.trim()}
                          >
                            Save Client-Requested Hours
                          </Button>
                        </div>
                      </form>
                    )}
                  </>
                )}

                {/* Change History */}
                <div className="pr-section-box">
                  <h4 className="pr-section-title">
                    <History size={15} /> Change History ({activeDay.history.length})
                  </h4>
                  {activeDay.history.length === 0 ? (
                    <div className="pr-muted">No reconciliation changes logged for this day yet.</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {activeDay.history.map((h) => (
                        <div
                          key={h.id}
                          style={{
                            padding: 10,
                            borderRadius: 'var(--radius-md)',
                            backgroundColor: 'var(--color-surface)',
                            border: '1px solid var(--color-border)',
                            fontSize: 12.5,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                            <strong>
                              {h.action === 'EXPLANATION_SAVED'
                                ? `Shortfall: ${getVarianceCategoryLabel(h.category)}`
                                : `Extra hours marked: ${formatMinutesAsHours(h.minutes || 0)}`}
                            </strong>
                            <span className="pr-cell-hint">{formatDateTimeUk(h.created_at)}</span>
                          </div>
                          <div style={{ marginTop: 4 }}>{h.note}</div>
                          <div className="pr-cell-hint" style={{ marginTop: 3 }}>
                            By {h.actor_name || h.actor_id}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Set / Change Contract Modal */}
        <Modal
          isOpen={contractModalBranch !== null}
          onClose={() => !savingContract && setContractModalBranch(null)}
          title={
            contractModalBranch
              ? `Billing Contract — ${contractModalBranch.branchName}`
              : 'Billing Contract'
          }
          maxWidth="560px"
          footer={
            <>
              <Button
                variant="secondary"
                onClick={() => setContractModalBranch(null)}
                disabled={savingContract}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                type="submit"
                form="pr-contract-form"
                isLoading={savingContract}
                disabled={savingContract || !contractReason.trim()}
              >
                Save New Contract Version
              </Button>
            </>
          }
        >
          <form
            id="pr-contract-form"
            onSubmit={handleSaveContract}
            style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
          >
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13 }}>
                <span style={{ fontWeight: 600 }}>Client Billing Rate (£/hr)</span>
                <input
                  type="text"
                  className="pr-input"
                  value={ratePounds}
                  onChange={(e) => setRatePounds(e.target.value)}
                  required
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13 }}>
                <span style={{ fontWeight: 600 }}>Effective From</span>
                <input
                  type="date"
                  className="pr-input"
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                  required
                />
              </label>
            </div>

            <div style={{ fontSize: 12.5, fontWeight: 600 }}>Contracted Hours per Weekday</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
              {[
                ['Mon', monHours, setMonHours],
                ['Tue', tueHours, setTueHours],
                ['Wed', wedHours, setWedHours],
                ['Thu', thuHours, setThuHours],
                ['Fri', friHours, setFriHours],
                ['Sat', satHours, setSatHours],
                ['Sun', sunHours, setSunHours],
              ].map(([label, val, setter]) => (
                <label
                  key={label as string}
                  style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}
                >
                  <span>{label as string}</span>
                  <input
                    type="text"
                    className="pr-input"
                    value={val as string}
                    onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                    required
                  />
                </label>
              ))}
            </div>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13 }}>
              <span style={{ fontWeight: 600 }}>Reason (required)</span>
              <textarea
                className="pr-textarea"
                value={contractReason}
                onChange={(e) => setContractReason(e.target.value)}
                placeholder="Reason for initial setup or rate/hours change..."
                required
              />
            </label>
          </form>
        </Modal>

        {/* Contract History Modal */}
        <Modal
          isOpen={historyBranch !== null}
          onClose={() => setHistoryBranch(null)}
          title={
            historyBranch
              ? `Contract History — ${historyBranch.branchName}`
              : 'Contract History'
          }
          maxWidth="660px"
          footer={
            <Button variant="primary" onClick={() => setHistoryBranch(null)}>
              Close
            </Button>
          }
        >
          {branchHistoryQuery.isLoading ? (
            <PayrollPageSkeleton rows={3} />
          ) : branchHistoryQuery.error ? (
            <ErrorBanner
              message={
                branchHistoryQuery.error instanceof Error
                  ? branchHistoryQuery.error.message
                  : 'Failed to load contract history.'
              }
            />
          ) : (branchHistoryQuery.data?.history || []).length === 0 ? (
            <div className="pr-empty">
              <div className="pr-empty__title">No contract versions yet</div>
              <p className="pr-empty__text">
                Use &quot;Set Contract&quot; to create the initial contract for this branch.
              </p>
            </div>
          ) : (
            <div className="pr-table-wrap">
              <table className="pr-table">
                <thead>
                  <tr>
                    <th>Effective From</th>
                    <th className="pr-num">Rate</th>
                    <th>Mon–Sun (h)</th>
                    <th>Reason</th>
                    <th>By / When</th>
                  </tr>
                </thead>
                <tbody>
                  {(branchHistoryQuery.data?.history || []).map((c) => (
                    <tr key={c.id}>
                      <td style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>
                        {formatShortDayDate(c.effective_from, true)}
                      </td>
                      <td className="pr-num pr-mono">
                        {formatMoneyPence(c.client_rate_pence, c.currency)}/hr
                      </td>
                      <td className="pr-mono" style={{ fontSize: 12 }}>
                        {[
                          c.mon_minutes,
                          c.tue_minutes,
                          c.wed_minutes,
                          c.thu_minutes,
                          c.fri_minutes,
                          c.sat_minutes,
                          c.sun_minutes,
                        ]
                          .map(hoursStrFromMinutes)
                          .join(' / ')}
                      </td>
                      <td>{c.reason}</td>
                      <td>
                        <div>{c.created_by_name || c.created_by}</div>
                        <div className="pr-cell-hint">{formatDateTimeUk(c.created_at)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Modal>
      </div>
    </PayrollAdminGate>
  );
};

export default BillingPage;
