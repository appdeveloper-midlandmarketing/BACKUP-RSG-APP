import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  PoundSterling,
  Radio,
  RefreshCw,
} from 'lucide-react';
import { api } from '../../../api/client';
import { Card } from '../../../components/common/Card';
import { Button } from '../../../components/common/Button';
import { ErrorBanner } from '../../../components/common/ErrorBanner';
import { payrollApi } from '../api';
import type {
  DailyPayRowStatus,
  DailyPayShiftRow,
  PayrollDailyPayRecord,
  PayrollExceptionRecord,
  PayrollPeriod,
} from '../types';
import {
  formatMinutesAsHours,
  formatMoneyPence,
  formatShortDayDate,
  getInitials,
  getLiveRateKindClass,
  getLiveRateKindLabel,
  isPeriodApprovedFrozen,
} from '../utils';
import { PayrollAdminGate } from '../components/PayrollAdminGate';
import { PayrollPageSkeleton } from '../components/PayrollSkeleton';
import { LiveDurationCounter } from '../components/LiveDurationCounter';
import { DayDetailDrawer } from '../components/DayDetailDrawer';
import { ResolveExceptionModal } from '../components/ResolveExceptionModal';
import { AddAdjustmentModal } from '../components/AdjustmentModals';
import {
  extractBranchTimeZone,
  formatShiftRangeInZone,
  formatTimeInZone,
  formatUtcTooltip,
  formatWallClockWithZone,
} from '../../../utils/timezone';
import '../payroll.css';

function getTodayYmdLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function shiftYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function getDailyRowStatusBadge(row: DailyPayShiftRow): {
  label: string;
  className: string;
  subLabel?: string;
} {
  switch (row.status) {
    case 'LIVE':
      return {
        label: row.live_state === 'WAITING_FOR_CLOCK_OUT' ? 'WAITING FOR CLOCK-OUT' : 'LIVE',
        className:
          row.live_state === 'WAITING_FOR_CLOCK_OUT'
            ? 'pr-live-chip pr-live-chip--waiting'
            : 'pr-live-chip',
      };
    case 'FINAL':
      return {
        label: 'FINAL',
        className:
          row.daily_pay_status === 'APPROVED' || row.daily_pay_status === 'LOCKED'
            ? 'badge badge-success'
            : 'badge badge-info',
        subLabel:
          row.daily_pay_status === 'LOCKED' || row.daily_pay_status === 'APPROVED'
            ? 'Approved week'
            : 'Waiting for week approval',
      };
    case 'PENDING_REVIEW':
      return {
        label: 'PENDING REVIEW',
        className: 'badge badge-warning',
      };
    case 'ON_LEAVE':
      return {
        label: 'ON LEAVE',
        className: 'badge badge-info',
      };
    case 'NOT_STARTED':
      return {
        label: 'NOT STARTED',
        className: 'badge badge-neutral',
      };
    case 'ABSENT':
      return {
        label: 'ABSENT',
        className: 'badge badge-danger',
      };
    default:
      return {
        label: row.status,
        className: 'badge badge-neutral',
      };
  }
}

interface DailyPayRowItemProps {
  row: DailyPayShiftRow;
  currency: string;
  serverTime: string;
  onSelect: (row: DailyPayShiftRow) => void;
}

const DailyPayTableRow: React.FC<DailyPayRowItemProps> = React.memo(
  ({ row, currency, serverTime, onSelect }) => {
    const isLive = row.status === 'LIVE';
    const isWaiting = isLive && row.live_state === 'WAITING_FOR_CLOCK_OUT';
    const badge = getDailyRowStatusBadge(row);
    const branchTz = extractBranchTimeZone(row);

    return (
      <tr
        className={`pr-daily-row-clickable ${isLive && !isWaiting ? 'pr-daily-row--live' : ''}`}
        onClick={() => onSelect(row)}
        tabIndex={0}
        role="button"
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(row);
          }
        }}
      >
        {/* Guard */}
        <td>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div className="pr-avatar">
              {row.photo_url ? (
                <img src={row.photo_url} alt={row.user_name} />
              ) : (
                getInitials(row.user_name)
              )}
            </div>
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontWeight: 700,
                  color: 'var(--color-text)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                {isLive && (
                  <span
                    className={`pr-live-dot ${isWaiting ? 'pr-live-dot--waiting' : ''}`}
                    aria-hidden="true"
                  />
                )}
                <span>{row.user_name}</span>
              </div>
              {row.user_email && <div className="pr-cell-hint">{row.user_email}</div>}
            </div>
          </div>
        </td>

        {/* Branch / Client */}
        <td>
          <div style={{ fontWeight: 600 }}>{row.branch_name || '—'}</div>
          {row.client_name && <div className="pr-cell-hint">{row.client_name}</div>}
        </td>

        {/* Shift */}
        <td>
          <div style={{ fontWeight: 600 }}>{row.shift_name || 'Unscheduled'}</div>
          {row.shift_start_time && row.shift_end_time && (
            <div className="pr-cell-hint pr-mono">
              {formatShiftRangeInZone(row.shift_start_time, row.shift_end_time, branchTz, row.clock_in_at)}
            </div>
          )}
        </td>

        {/* Clock-in / Clock-out */}
        <td className="pr-mono" style={{ whiteSpace: 'nowrap' }}>
          {row.clock_in_at ? (
            <div>
              <span title={formatUtcTooltip(row.clock_in_at)}>
                {formatTimeInZone(row.clock_in_at, branchTz)}
              </span>
              <span style={{ color: 'var(--color-text-muted)' }}> → </span>
              <span title={formatUtcTooltip(row.clock_out_at)}>
                {row.clock_out_at
                  ? formatTimeInZone(row.clock_out_at, branchTz)
                  : isLive
                  ? 'On duty'
                  : 'Missing'}
              </span>
            </div>
          ) : (
            <span className="pr-cell-hint">—</span>
          )}
        </td>

        {/* Time on duty / Hours */}
        <td style={{ whiteSpace: 'nowrap' }}>
          {isLive && row.clock_in_at ? (
            <div>
              <div style={{ fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Clock size={13} style={{ color: 'var(--color-success)' }} />
                <LiveDurationCounter
                  clockInAt={row.clock_in_at}
                  serverTime={serverTime}
                  initialSeconds={row.time_on_duty_seconds ?? undefined}
                />
              </div>
              <div className="pr-cell-hint">
                {formatMinutesAsHours(row.hours_minutes)} counted
              </div>
            </div>
          ) : row.hours_minutes > 0 ? (
            <span className="pr-mono" style={{ fontWeight: 600 }}>
              {formatMinutesAsHours(row.hours_minutes)}
            </span>
          ) : (
            <span className="pr-cell-hint">—</span>
          )}
        </td>

        {/* Rate & Kind */}
        <td style={{ whiteSpace: 'nowrap' }}>
          {row.rate_pence !== null ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
              <span className="pr-mono" style={{ fontWeight: 600 }}>
                {formatMoneyPence(row.rate_pence, currency)}/hr
              </span>
              {row.rate_kind !== 'none' && (
                <span className={getLiveRateKindClass(row.rate_kind)}>
                  {getLiveRateKindLabel(row.rate_kind)}
                </span>
              )}
            </div>
          ) : (
            <span className="badge badge-warning">No rate</span>
          )}
        </td>

        {/* Amount & Next Update */}
        <td className="pr-num" style={{ whiteSpace: 'nowrap' }}>
          <div
            className="pr-mono"
            style={{
              fontWeight: 800,
              fontSize: '14.5px',
              color:
                isLive && !isWaiting
                  ? 'var(--color-success)'
                  : row.status === 'PENDING_REVIEW'
                  ? 'var(--color-warning)'
                  : 'var(--color-text)',
            }}
          >
            {row.status === 'PENDING_REVIEW' && row.amount_pence === null
              ? 'Pending'
              : row.amount_pence === null
              ? '—'
              : formatMoneyPence(row.amount_pence, currency)}
          </div>
          {isLive && (
            <div className="pr-cell-hint">
              {isWaiting
                ? 'Waiting for clock-out'
                : row.next_update_at
                ? `Next update at ${formatTimeInZone(row.next_update_at, branchTz)}`
                : row.next_update_local_time
                ? `Next update at ${formatWallClockWithZone(row.next_update_local_time, branchTz)}`
                : 'Live estimate'}
            </div>
          )}
        </td>

        {/* Status */}
        <td style={{ whiteSpace: 'nowrap' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'flex-start' }}>
            <span className={badge.className}>
              {isLive && (
                <span
                  className={`pr-live-dot ${isWaiting ? 'pr-live-dot--waiting' : ''}`}
                  aria-hidden="true"
                />
              )}
              {badge.label}
            </span>
            {badge.subLabel && <span className="pr-cell-hint">{badge.subLabel}</span>}
          </div>
        </td>
      </tr>
    );
  }
);

DailyPayTableRow.displayName = 'DailyPayTableRow';

export const DailyPayPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [todayYmd] = useState<string>(() => getTodayYmdLocal());

  const [selectedDate, setSelectedDate] = useState<string>(todayYmd);
  const [clientFilter, setClientFilter] = useState<string>('');
  const [branchFilter, setBranchFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<DailyPayRowStatus | ''>('');
  const [searchText, setSearchText] = useState<string>('');
  const [tabVisible, setTabVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : !document.hidden
  );

  // Day detail drawer & modals
  const [selectedRow, setSelectedRow] = useState<DailyPayShiftRow | null>(null);
  const [resolvingException, setResolvingException] = useState<PayrollExceptionRecord | null>(null);
  const [addAdjOpen, setAddAdjOpen] = useState<{
    open: boolean;
    userId?: string;
    workDate?: string;
  }>({ open: false });

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => setTabVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Poll every 45s only while tab is visible, keeping previous data on screen
  const dailyQuery = useQuery({
    queryKey: ['payroll', 'daily-overview', selectedDate, clientFilter, branchFilter, statusFilter],
    queryFn: () =>
      payrollApi.listDailyPay({
        date: selectedDate,
        client_id: clientFilter || undefined,
        branch_id: branchFilter || undefined,
        status: statusFilter || undefined,
      }),
    refetchInterval: tabVisible ? 45_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
  });

  const branchesQuery = useQuery({
    queryKey: ['payroll', 'branches'],
    queryFn: () => payrollApi.listAllBranches(),
    staleTime: 5 * 60_000,
  });

  const clientsQuery = useQuery({
    queryKey: ['clients', 'list'],
    queryFn: () => api.getClients({ limit: 100 }),
    staleTime: 5 * 60_000,
  });

  // Real-time SSE invalidation for instant sync on clock-ins, checkouts, rate changes, and settings changes
  useEffect(() => {
    return payrollApi.subscribePayrollEvents(() => {
      queryClient.invalidateQueries({ queryKey: ['payroll', 'daily-overview'] });
      queryClient.invalidateQueries({ queryKey: ['payrollLive'] });
    });
  }, [queryClient]);

  // Lazy-load exceptions & tickets only when a row's drawer is open
  const drawerExceptionsQuery = useQuery({
    queryKey: ['payroll', 'daily-drawer-exceptions', selectedRow?.user_id, selectedRow?.work_date],
    queryFn: () =>
      payrollApi.listExceptions({
        user_id: selectedRow!.user_id,
        work_date: selectedRow!.work_date,
      }),
    enabled: Boolean(selectedRow),
  });

  const drawerTicketsQuery = useQuery({
    queryKey: ['payroll', 'daily-drawer-tickets', selectedRow?.user_id, selectedRow?.period_id],
    queryFn: () =>
      payrollApi.listTickets({
        user_id: selectedRow!.user_id,
        period_id: selectedRow!.period_id || undefined,
      }),
    enabled: Boolean(selectedRow),
  });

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

  const data = dailyQuery.data;
  const currency = data?.currency || 'GBP';
  const serverTime = data?.server_time || '';
  const updateMode = data?.update_mode || 'HOURLY';
  const summary = data?.summary;

  const visibleRows = useMemo(() => {
    const all = data?.rows || [];
    const q = searchText.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (r) =>
        r.user_name.toLowerCase().includes(q) ||
        (r.branch_name || '').toLowerCase().includes(q) ||
        (r.client_name || '').toLowerCase().includes(q) ||
        (r.shift_name || '').toLowerCase().includes(q)
    );
  }, [data?.rows, searchText]);

  const handleSelectRow = useCallback((row: DailyPayShiftRow) => {
    setSelectedRow(row);
  }, []);

  const drawerPeriod: PayrollPeriod = useMemo(
    () => ({
      id: selectedRow?.period_id || data?.period_id || 'open-period',
      start_date: selectedDate,
      end_date: selectedDate,
      pay_frequency: 'weekly',
      status: data?.period_status || 'OPEN',
      current_run_id: null,
      approved_by: null,
      approved_at: null,
      locked_by: null,
      locked_at: null,
      created_at: serverTime,
      updated_at: serverTime,
    }),
    [selectedRow?.period_id, data?.period_id, data?.period_status, selectedDate, serverTime]
  );

  const drawerDailyRecord: PayrollDailyPayRecord | null = useMemo(() => {
    if (!selectedRow) return null;
    if (selectedRow.daily_record) return selectedRow.daily_record;
    return {
      id: selectedRow.row_key,
      user_id: selectedRow.user_id,
      user_name: selectedRow.user_name,
      work_date: selectedRow.work_date,
      period_id: selectedRow.period_id || data?.period_id || '',
      status: selectedRow.daily_pay_status || (selectedRow.status === 'LIVE' ? 'IN_PROGRESS' : 'PROVISIONAL'),
      regular_minutes: selectedRow.hours_minutes,
      overtime_minutes: 0,
      premium_minutes: 0,
      paid_leave_minutes: 0,
      unpaid_leave_minutes: 0,
      absent_minutes: selectedRow.status === 'ABSENT' ? selectedRow.hours_minutes : 0,
      adjustment_minutes: 0,
      total_paid_minutes: selectedRow.status === 'ABSENT' ? 0 : selectedRow.hours_minutes,
      regular_pence: selectedRow.amount_pence ?? 0,
      overtime_pence: 0,
      premium_pence: 0,
      paid_leave_pence: 0,
      adjustment_pence: 0,
      total_gross_pence: selectedRow.amount_pence ?? 0,
      lines: (selectedRow.lines || []) as PayrollDailyPayRecord['lines'],
      notes: selectedRow.notes || [],
      explanation: selectedRow.explanation || [],
      differs_from_calculation: false,
      last_calculated_gross_pence: null,
      generated_at: serverTime,
      generated_by: selectedRow.status === 'LIVE' ? 'live' : 'schedule',
      generated_by_name: selectedRow.status === 'LIVE' ? 'Live calculation' : null,
      request_id: null,
      created_at: serverTime,
      updated_at: serverTime,
    };
  }, [selectedRow, data?.period_id, serverTime]);

  const isViewingToday = selectedDate === todayYmd;
  const loadError = dailyQuery.error instanceof Error ? dailyQuery.error.message : null;

  return (
    <PayrollAdminGate>
      <div className="pr-page">
        {/* Header */}
        <div className="pr-header">
          <div>
            <h1 className="pr-title">
              <span>Daily Pay</span>
              <span className="badge badge-info" style={{ fontSize: '12px' }}>
                <Radio size={12} />
                <span>
                  {updateMode === 'EVERY_MINUTE' ? 'Updates every minute' : 'Updates every hour'}
                </span>
              </span>
            </h1>
            <p className="pr-subtitle">
              {formatShortDayDate(selectedDate, true)} — Live shift earnings (computed, never saved)
              and final daily pay generated automatically when shifts close.
            </p>
          </div>

          <div className="pr-actions">
            {/* Date Picker Controls */}
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <Button
                variant="secondary"
                size="sm"
                aria-label="Previous day"
                onClick={() => setSelectedDate((d) => shiftYmd(d, -1))}
              >
                <ChevronLeft size={15} />
              </Button>
              <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                <Calendar
                  size={14}
                  style={{
                    position: 'absolute',
                    left: 10,
                    color: 'var(--color-text-muted)',
                    pointerEvents: 'none',
                  }}
                />
                <input
                  type="date"
                  className="pr-input"
                  value={selectedDate}
                  onChange={(e) => {
                    if (e.target.value) setSelectedDate(e.target.value);
                  }}
                  aria-label="Select date"
                  style={{ paddingLeft: 32 }}
                />
              </div>
              <Button
                variant="secondary"
                size="sm"
                aria-label="Next day"
                onClick={() => setSelectedDate((d) => shiftYmd(d, 1))}
              >
                <ChevronRight size={15} />
              </Button>
              {!isViewingToday && (
                <Button variant="secondary" size="sm" onClick={() => setSelectedDate(todayYmd)}>
                  Today
                </Button>
              )}
            </div>

            {data?.period_id && (
              <Link to={`/payroll/periods/${data.period_id}`}>
                <Button variant="secondary" size="sm">
                  Open Pay Week
                </Button>
              </Link>
            )}

            <Button
              variant="secondary"
              size="sm"
              leftIcon={<RefreshCw size={14} />}
              onClick={() => dailyQuery.refetch()}
              disabled={dailyQuery.isFetching}
            >
              {dailyQuery.isFetching ? 'Refreshing...' : 'Refresh'}
            </Button>
          </div>
        </div>

        <ErrorBanner message={loadError} onDismiss={() => {}} />

        {dailyQuery.isLoading && !data ? (
          <PayrollPageSkeleton rows={6} />
        ) : (
          <>
            {/* 4 KPI Summary Cards */}
            <div className="pr-summary-grid">
              <div className="pr-stat-card">
                <span className="pr-stat-card__label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <PoundSterling size={14} style={{ color: 'var(--color-success)' }} />
                  {isViewingToday ? 'Earned today' : `Earned on ${formatShortDayDate(selectedDate)}`}
                </span>
                <span className="pr-stat-card__value pr-mono">
                  {formatMoneyPence(summary?.earned_today_pence ?? 0, currency)}
                </span>
                <span className="pr-stat-card__sub pr-mono">
                  Final {formatMoneyPence(summary?.final_pence ?? 0, currency)} + Live{' '}
                  {formatMoneyPence(summary?.live_pence ?? 0, currency)}
                </span>
              </div>

              <div className="pr-stat-card">
                <span className="pr-stat-card__label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span className="pr-live-dot" aria-hidden="true" />
                  Guards earning now
                </span>
                <span className="pr-stat-card__value pr-mono">
                  {summary?.guards_earning_now ?? 0}
                </span>
                <span className="pr-stat-card__sub">
                  {(summary?.waiting_for_clock_out ?? 0) > 0
                    ? `+ ${summary!.waiting_for_clock_out} waiting for clock-out`
                    : 'Active shifts on duty'}
                </span>
              </div>

              <div className="pr-stat-card">
                <span className="pr-stat-card__label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <CheckCircle2 size={14} style={{ color: 'var(--color-info)' }} />
                  Completed shifts
                </span>
                <span className="pr-stat-card__value pr-mono">
                  {summary?.completed_shifts ?? 0}
                </span>
                <span className="pr-stat-card__sub">
                  {(summary?.on_leave ?? 0) > 0
                    ? `${summary!.on_leave} on approved leave`
                    : 'Final daily pay ready'}
                </span>
              </div>

              <div className="pr-stat-card">
                <span className="pr-stat-card__label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <AlertTriangle size={14} style={{ color: 'var(--color-warning)' }} />
                  Pending review
                </span>
                <span className="pr-stat-card__value pr-mono">
                  {summary?.pending_review ?? 0}
                </span>
                <span className="pr-stat-card__sub">
                  {(summary?.absent ?? 0) > 0
                    ? `${summary!.absent} absent • ${summary?.not_started ?? 0} not started`
                    : `${summary?.not_started ?? 0} on rota later`}
                </span>
              </div>
            </div>

            {/* Table Card */}
            <Card
              title={`Shifts & Daily Pay (${visibleRows.length})`}
              subtitle="Click any row to open the Day Detail breakdown and plain-English Why this amount steps."
              action={
                <div className="pr-filters">
                  <input
                    type="search"
                    className="pr-input"
                    placeholder="Search guard, site, shift..."
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    aria-label="Search daily pay rows"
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
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as DailyPayRowStatus | '')}
                    aria-label="Filter by status"
                  >
                    <option value="">All statuses</option>
                    <option value="LIVE">Live</option>
                    <option value="FINAL">Final</option>
                    <option value="PENDING_REVIEW">Pending review</option>
                    <option value="NOT_STARTED">Not started</option>
                    <option value="ON_LEAVE">On leave</option>
                    <option value="ABSENT">Absent</option>
                  </select>
                </div>
              }
            >
              {visibleRows.length === 0 ? (
                <div className="pr-empty">
                  <div className="pr-empty__title">No shifts or daily pay records on this date</div>
                  <p className="pr-empty__text">
                    Pick another date or adjust your client, branch, or status filters.
                  </p>
                </div>
              ) : (
                <div className="pr-daily-table-wrap">
                  <table className="pr-daily-table">
                    <thead>
                      <tr>
                        <th>Guard</th>
                        <th>Branch / Site</th>
                        <th>Shift</th>
                        <th>Clock-in / Out</th>
                        <th>Time / Hours</th>
                        <th>Rate</th>
                        <th className="pr-num">Amount</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleRows.map((row) => (
                        <DailyPayTableRow
                          key={row.row_key}
                          row={row}
                          currency={currency}
                          serverTime={serverTime}
                          onSelect={handleSelectRow}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </>
        )}

        {/* Existing Day Detail Drawer (with Why this amount) */}
        {selectedRow && (
          <DayDetailDrawer
            isOpen={Boolean(selectedRow)}
            period={drawerPeriod}
            userId={selectedRow.user_id}
            userName={selectedRow.user_name}
            workDate={selectedRow.work_date}
            currency={currency}
            dailyRecord={drawerDailyRecord}
            runLines={[]}
            exceptions={drawerExceptionsQuery.data || []}
            tickets={drawerTicketsQuery.data || []}
            onClose={() => setSelectedRow(null)}
            onResolveException={(ex) => setResolvingException(ex)}
            onAddAdjustment={(uid, wd) =>
              setAddAdjOpen({ open: true, userId: uid, workDate: wd })
            }
          />
        )}

        <ResolveExceptionModal
          exception={resolvingException}
          branchTimeZone={selectedRow ? extractBranchTimeZone(selectedRow) : undefined}
          isPeriodLocked={isPeriodApprovedFrozen(drawerPeriod.status)}
          onClose={() => setResolvingException(null)}
          onResolved={() => {
            setResolvingException(null);
            queryClient.invalidateQueries({ queryKey: ['payroll', 'daily-overview'] });
            queryClient.invalidateQueries({ queryKey: ['payroll', 'daily-drawer-exceptions'] });
          }}
        />

        {addAdjOpen.open && (
          <AddAdjustmentModal
            isOpen={addAdjOpen.open}
            period={drawerPeriod}
            employees={
              selectedRow
                ? [{ id: selectedRow.user_id, name: selectedRow.user_name }]
                : []
            }
            defaultUserId={addAdjOpen.userId}
            defaultWorkDate={addAdjOpen.workDate}
            onClose={() => setAddAdjOpen({ open: false })}
            onCreated={() => {
              setAddAdjOpen({ open: false });
              queryClient.invalidateQueries({ queryKey: ['payroll', 'daily-overview'] });
            }}
          />
        )}
      </div>
    </PayrollAdminGate>
  );
};
