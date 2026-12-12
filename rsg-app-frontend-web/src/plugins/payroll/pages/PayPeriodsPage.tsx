import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Lock,
  RefreshCw,
} from 'lucide-react';
import { Card } from '../../../components/common/Card';
import { Button } from '../../../components/common/Button';
import { ErrorBanner } from '../../../components/common/ErrorBanner';
import { payrollApi } from '../api';
import type { PayrollPeriod, PayrollUiStage } from '../types';
import {
  formatDateTimeUk,
  formatMoneyPence,
  formatPeriodRange,
  getPeriodStatusBadgeClass,
  getPeriodStatusLabel,
  getPeriodStatusTooltip,
  getPeriodUiStage,
  isPeriodApprovedFrozen,
} from '../utils';
import { PayrollAdminGate } from '../components/PayrollAdminGate';
import { PayrollPageSkeleton } from '../components/PayrollSkeleton';
import { PeriodStagesHelpLink } from '../components/PeriodStagesHelpLink';
import '../payroll.css';

function getTodayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isCurrentPeriod(p: PayrollPeriod, todayYmd: string): boolean {
  const start = p.start_date.slice(0, 10);
  const end = p.end_date.slice(0, 10);
  return todayYmd >= start && todayYmd <= end;
}

export const PayPeriodsPage: React.FC = () => {
  const navigate = useNavigate();
  const [stageFilter, setStageFilter] = useState<'ALL' | PayrollUiStage>('ALL');
  const [todayYmd] = useState<string>(() => getTodayYmd());

  const settingsQuery = useQuery({
    queryKey: ['payroll', 'settings'],
    queryFn: () => payrollApi.getSettings(),
  });

  const periodsQuery = useQuery({
    queryKey: ['payroll', 'periods'],
    queryFn: () => payrollApi.listPeriods({ limit: 50 }),
  });

  const currency = settingsQuery.data?.currency || 'GBP';

  const orderedPeriods = useMemo(() => {
    const raw = periodsQuery.data?.periods || [];
    const filtered =
      stageFilter === 'ALL'
        ? raw
        : raw.filter((p) => getPeriodUiStage(p.status) === stageFilter);

    const current: PayrollPeriod[] = [];
    const pastAndRecent: PayrollPeriod[] = [];
    const upcoming: PayrollPeriod[] = [];

    for (const p of filtered) {
      if (isCurrentPeriod(p, todayYmd)) {
        current.push(p);
      } else if (p.start_date.slice(0, 10) > todayYmd) {
        upcoming.push(p);
      } else {
        pastAndRecent.push(p);
      }
    }

    pastAndRecent.sort((a, b) => b.start_date.localeCompare(a.start_date));
    upcoming.sort((a, b) => a.start_date.localeCompare(b.start_date));

    return [...current, ...pastAndRecent, ...upcoming];
  }, [periodsQuery.data, stageFilter, todayYmd]);

  const currentPeriod = useMemo(
    () => (periodsQuery.data?.periods || []).find((p) => isCurrentPeriod(p, todayYmd)) || null,
    [periodsQuery.data, todayYmd]
  );

  const openAttentionCount = useMemo(() => {
    const periods = periodsQuery.data?.periods || [];
    return periods.filter(
      (p) =>
        (p.open_exception_count ?? 0) > 0 ||
        (p.open_queries_count ?? 0) > 0 ||
        Boolean(p.data_changed_after_approval)
    ).length;
  }, [periodsQuery.data]);

  const errorMessage =
    periodsQuery.error instanceof Error
      ? periodsQuery.error.message
      : settingsQuery.error instanceof Error
      ? settingsQuery.error.message
      : null;

  return (
    <PayrollAdminGate>
      <div className="pr-page">
        <div className="pr-header">
          <div>
            <h1 className="pr-title">Pay Periods</h1>
            <p className="pr-subtitle">
              Track each pay week from Week running to Check and Approved. Approved weeks freeze pay
              and appear in Billing automatically.
            </p>
          </div>
          <div className="pr-actions">
            <PeriodStagesHelpLink />
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<RefreshCw size={14} />}
              onClick={() => periodsQuery.refetch()}
              disabled={periodsQuery.isFetching}
            >
              Refresh
            </Button>
            {currentPeriod && (
              <Button
                variant="primary"
                size="sm"
                rightIcon={<ArrowRight size={14} />}
                onClick={() => navigate(`/payroll/periods/${currentPeriod.id}`)}
              >
                Open Current Week
              </Button>
            )}
          </div>
        </div>

        <ErrorBanner message={errorMessage} />

        {periodsQuery.isLoading ? (
          <PayrollPageSkeleton rows={7} />
        ) : (
          <>
            {currentPeriod && (
              <div
                className="pr-period-card pr-period-card--current"
                onClick={() => navigate(`/payroll/periods/${currentPeriod.id}`)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    navigate(`/payroll/periods/${currentPeriod.id}`);
                  }
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="badge pr-badge-primary">Current week</span>
                    <span
                      className={`badge ${getPeriodStatusBadgeClass(currentPeriod.status)}`}
                      title={getPeriodStatusTooltip(currentPeriod.status)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    >
                      {isPeriodApprovedFrozen(currentPeriod.status) && <Lock size={11} />}
                      {getPeriodStatusLabel(currentPeriod.status)}
                    </span>
                    {currentPeriod.data_changed_after_approval && (
                      <span
                        className="pr-inline-warning"
                        title={
                          currentPeriod.data_changed_details?.join('\n') ||
                          'Attendance or leave changed after approval'
                        }
                      >
                        <AlertTriangle size={14} /> Data changed after approval
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--color-text)' }}>
                    {formatPeriodRange(currentPeriod.start_date, currentPeriod.end_date)}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
                  <div className="pr-cell-stack">
                    <span className="pr-cell-hint">Gross total</span>
                    <strong className="pr-mono" style={{ fontSize: 15 }}>
                      {formatMoneyPence(
                        currentPeriod.current_run?.totals?.total_gross_pence ??
                          currentPeriod.daily_totals_pence ??
                          0,
                        currency
                      )}
                    </strong>
                  </div>
                  <div className="pr-cell-stack">
                    <span className="pr-cell-hint">Problems to fix</span>
                    <strong>{currentPeriod.open_exception_count ?? 0}</strong>
                  </div>
                  <div className="pr-cell-stack">
                    <span className="pr-cell-hint">Open queries</span>
                    <strong>{currentPeriod.open_queries_count ?? 0}</strong>
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    rightIcon={<ArrowRight size={14} />}
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(`/payroll/periods/${currentPeriod.id}`);
                    }}
                  >
                    Open Week
                  </Button>
                </div>
              </div>
            )}

            <Card
              title="All Pay Weeks"
              subtitle={`${orderedPeriods.length} period${
                orderedPeriods.length === 1 ? '' : 's'
              } shown${
                openAttentionCount > 0 ? ` · ${openAttentionCount} needing attention` : ''
              }`}
              action={
                <div className="pr-filters">
                  <label className="pr-muted" htmlFor="period-status-filter">
                    Stage
                  </label>
                  <select
                    id="period-status-filter"
                    className="pr-select"
                    value={stageFilter}
                    onChange={(e) => setStageFilter(e.target.value as 'ALL' | PayrollUiStage)}
                  >
                    <option value="ALL">All stages</option>
                    <option value="WEEK_RUNNING">Week running</option>
                    <option value="CHECK">Check</option>
                    <option value="APPROVED">Approved</option>
                  </select>
                </div>
              }
            >
              {orderedPeriods.length === 0 ? (
                <div className="pr-empty">
                  <Calendar size={32} />
                  <div className="pr-empty__title">No pay weeks match this stage</div>
                  <p className="pr-empty__text">
                    Pay weeks are created automatically based on your pay frequency. Switch the
                    stage filter or refresh to check again.
                  </p>
                </div>
              ) : (
                <div className="pr-table-wrap">
                  <table className="pr-table pr-table-clickable">
                    <thead>
                      <tr>
                        <th>Pay Week</th>
                        <th>Stage</th>
                        <th className="pr-num">Gross Total</th>
                        <th className="pr-num">Problems to Fix</th>
                        <th className="pr-num">Open Queries</th>
                        <th>Last Checked</th>
                        <th>Notes</th>
                        <th className="pr-num">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {orderedPeriods.map((period) => {
                        const isCurr = isCurrentPeriod(period, todayYmd);
                        const isFrozen = isPeriodApprovedFrozen(period.status);
                        const grossPence =
                          period.current_run?.totals?.total_gross_pence ??
                          period.daily_totals_pence ??
                          0;
                        const excCount = period.open_exception_count ?? 0;
                        const queryCount = period.open_queries_count ?? 0;

                        return (
                          <tr
                            key={period.id}
                            className={isCurr ? 'pr-row--current' : undefined}
                            onClick={() => navigate(`/payroll/periods/${period.id}`)}
                          >
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <span style={{ fontWeight: 600 }}>
                                  {formatPeriodRange(period.start_date, period.end_date)}
                                </span>
                                {isCurr && (
                                  <span className="badge pr-badge-primary">Current week</span>
                                )}
                              </div>
                            </td>
                            <td>
                              <span
                                className={`badge ${getPeriodStatusBadgeClass(period.status)}`}
                                title={getPeriodStatusTooltip(period.status)}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                              >
                                {isFrozen && <Lock size={11} />}
                                {getPeriodStatusLabel(period.status)}
                              </span>
                            </td>
                            <td className="pr-num pr-mono">
                              <div>{formatMoneyPence(grossPence, currency)}</div>
                              {!period.current_run && (
                                <div className="pr-cell-hint">Daily sum so far</div>
                              )}
                            </td>
                            <td className="pr-num">
                              <span
                                className={`badge ${
                                  excCount > 0 ? 'badge-warning' : 'badge-neutral'
                                }`}
                              >
                                {excCount}
                              </span>
                            </td>
                            <td className="pr-num">
                              <span
                                className={`badge ${
                                  queryCount > 0 ? 'badge-danger' : 'badge-neutral'
                                }`}
                              >
                                {queryCount}
                              </span>
                            </td>
                            <td>
                              {period.current_run ? (
                                <div className="pr-cell-stack">
                                  <span>{formatDateTimeUk(period.current_run.calculated_at)}</span>
                                  <span className="pr-cell-hint">
                                    Run #{period.current_run.run_number}
                                  </span>
                                </div>
                              ) : (
                                <span className="pr-muted">Not checked yet</span>
                              )}
                            </td>
                            <td>
                              {period.data_changed_after_approval ? (
                                <span
                                  className="pr-inline-warning"
                                  title={
                                    period.data_changed_details?.join('\n') ||
                                    'Attendance or leave changed after approval'
                                  }
                                >
                                  <AlertTriangle size={14} /> Data changed
                                </span>
                              ) : isFrozen ? (
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 5,
                                    color: 'var(--color-success)',
                                    fontSize: 12.5,
                                    fontWeight: 600,
                                  }}
                                >
                                  <CheckCircle2 size={14} /> In Billing
                                </span>
                              ) : (
                                <span className="pr-muted">—</span>
                              )}
                            </td>
                            <td className="pr-num">
                              <Button
                                variant="secondary"
                                size="sm"
                                rightIcon={<ArrowRight size={13} />}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigate(`/payroll/periods/${period.id}`);
                                }}
                              >
                                Open
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </>
        )}
      </div>
    </PayrollAdminGate>
  );
};
