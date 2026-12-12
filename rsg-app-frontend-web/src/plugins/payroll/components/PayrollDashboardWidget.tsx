import React, { useEffect, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CalendarCheck2,
  Clock,
  MessageSquareWarning,
  PoundSterling,
  Radio,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { payrollApi } from '../api';
import {
  formatMoneyPence,
  getLiveRateKindClass,
  getLiveRateKindLabel,
} from '../utils';
import { LiveDurationCounter } from './LiveDurationCounter';
import { SkeletonBox } from './PayrollSkeleton';
import '../payroll.css';

export const PayrollDashboardWidget: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isAdmin = user?.role === 'admin';

  const [tabVisible, setTabVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : !document.hidden
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => setTabVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const { data: ticketSummary, isLoading: ticketsLoading } = useQuery({
    queryKey: ['payrollDashboardTicketsSummary'],
    queryFn: () => payrollApi.getTicketsSummary(),
    enabled: isAdmin,
    refetchInterval: tabVisible ? 45_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
  });

  const { data: periodsRes, isLoading: periodsLoading } = useQuery({
    queryKey: ['payrollDashboardPeriods'],
    queryFn: () => payrollApi.listPeriods({ limit: 20, offset: 0 }),
    enabled: isAdmin,
    refetchInterval: tabVisible ? 60_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
  });

  const { data: liveRes, isLoading: liveLoading } = useQuery({
    queryKey: ['payrollLive'],
    queryFn: () => payrollApi.getLivePayroll(),
    enabled: isAdmin,
    refetchInterval: tabVisible ? 45_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
  });

  // Real-time SSE sync so rate changes, check-ins, and shift-completion daily payroll reflect immediately
  useEffect(() => {
    if (!isAdmin) return;
    return payrollApi.subscribePayrollEvents(() => {
      queryClient.invalidateQueries({ queryKey: ['payrollLive'] });
      queryClient.invalidateQueries({ queryKey: ['payroll', 'daily-overview'] });
      queryClient.invalidateQueries({ queryKey: ['payrollDashboardPeriods'] });
      queryClient.invalidateQueries({ queryKey: ['payrollDashboardTicketsSummary'] });
    });
  }, [isAdmin, queryClient]);

  if (!isAdmin) return null;

  const liveRows = liveRes?.rows ?? liveRes?.active_shifts ?? [];
  const currency = liveRes?.currency || 'GBP';
  const serverTime = liveRes?.server_time || '';
  const totalEarnedTodayPence =
    liveRes?.total_earned_today_pence ?? liveRes?.summary.total_earned_today_pence ?? 0;
  const guardsEarningNow =
    liveRes?.guards_earning_now_count ?? liveRes?.summary.guards_earning_now_count ?? 0;
  const waitingCount = liveRes?.summary.waiting_for_clock_out_count ?? 0;
  const completedTodayTotalPence = liveRes?.summary.total_completed_today_pence ?? 0;
  const liveTotalPence = liveRes?.summary.total_live_gross_pence ?? 0;
  const updateMode = liveRes?.update_mode || 'HOURLY';

  const openQueries = ticketSummary?.total_open_count ?? 0;
  const periods = periodsRes?.periods ?? [];
  const weeksToApprove = periods.filter(
    (p) => p.status === 'IN_REVIEW' || p.status === 'OPEN'
  ).length;
  const inReviewCount = periods.filter((p) => p.status === 'IN_REVIEW').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Live Payroll Card (links to Daily Pay) */}
      <section className="pr-dash-panel" aria-label="Live payroll">
        <div className="pr-dash-panel-head">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--color-text)' }}>
                Live payroll
              </h3>
              <span className="pr-live-chip">
                <span className="pr-live-dot" aria-hidden="true" />
                <span>{guardsEarningNow} earning now</span>
              </span>
              <span className="badge badge-info" style={{ fontSize: '11px' }}>
                <Radio size={11} />
                <span>{updateMode === 'EVERY_MINUTE' ? 'Every minute' : 'Hourly updates'}</span>
              </span>
            </div>
            <p style={{ margin: '4px 0 0 0', fontSize: '12.5px', color: 'var(--color-text-muted)' }}>
              Total earned so far today (final days + live, computed on the fly)
            </p>
          </div>
          <button
            type="button"
            className="dash-link-btn"
            onClick={() => navigate('/payroll/daily-pay')}
          >
            <span>Open Daily Pay</span>
            <ArrowRight size={13} />
          </button>
        </div>

        {/* Summary KPI Strip inside Live Payroll Card */}
        {liveLoading && !liveRes ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px', marginBottom: '12px' }}>
            <SkeletonBox height="68px" />
            <SkeletonBox height="68px" />
          </div>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: '10px',
              marginBottom: '12px',
            }}
          >
            <div
              className="pr-stat-card"
              style={{ cursor: 'pointer' }}
              role="button"
              tabIndex={0}
              onClick={() => navigate('/payroll/daily-pay')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') navigate('/payroll/daily-pay');
              }}
            >
              <span className="pr-stat-card__label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <PoundSterling size={13} style={{ color: 'var(--color-success)' }} />
                Total earned so far today
              </span>
              <span className="pr-stat-card__value pr-mono">
                {formatMoneyPence(totalEarnedTodayPence, currency)}
              </span>
              <span className="pr-stat-card__sub pr-mono">
                Final {formatMoneyPence(completedTodayTotalPence, currency)} + Live{' '}
                {formatMoneyPence(liveTotalPence, currency)}
              </span>
            </div>

            <div
              className="pr-stat-card"
              style={{ cursor: 'pointer' }}
              role="button"
              tabIndex={0}
              onClick={() => navigate('/payroll/daily-pay')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') navigate('/payroll/daily-pay');
              }}
            >
              <span className="pr-stat-card__label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span className="pr-live-dot" aria-hidden="true" />
                Guards earning now
              </span>
              <span className="pr-stat-card__value pr-mono">{guardsEarningNow}</span>
              <span className="pr-stat-card__sub">
                {waitingCount > 0
                  ? `${waitingCount} waiting for clock-out`
                  : `${liveRes?.summary.completed_today_count ?? 0} completed today`}
              </span>
            </div>
          </div>
        )}

        {/* Top Live Rows linking to Daily Pay */}
        {liveLoading && !liveRes ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <SkeletonBox height="54px" />
            <SkeletonBox height="54px" />
          </div>
        ) : liveRows.length === 0 ? (
          <div style={{ fontSize: '13px', color: 'var(--color-text-muted)', padding: '8px 0' }}>
            No guards are currently clocked in. Live earnings appear automatically as soon as a
            guard starts a shift.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {liveRows.slice(0, 5).map((row) => {
              const isWaiting = row.state === 'WAITING_FOR_CLOCK_OUT';
              return (
                <div
                  key={row.attendance_id}
                  className="pr-dash-row pr-dash-row-clickable"
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate('/payroll/daily-pay')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') navigate('/payroll/daily-pay');
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: '13.5px',
                        fontWeight: 700,
                        color: 'var(--color-text)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '7px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <span
                        className={`pr-live-dot ${isWaiting ? 'pr-live-dot--waiting' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{row.user_name}</span>
                      {row.current_rate_kind !== 'none' && (
                        <span className={getLiveRateKindClass(row.current_rate_kind)}>
                          {getLiveRateKindLabel(row.current_rate_kind)}
                        </span>
                      )}
                      {isWaiting && (
                        <span className="badge badge-warning" style={{ fontSize: '10px', padding: '1px 6px' }}>
                          Waiting for clock-out
                        </span>
                      )}
                    </div>
                    <div
                      style={{
                        fontSize: '12px',
                        color: 'var(--color-text-muted)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        flexWrap: 'wrap',
                        marginTop: '3px',
                      }}
                    >
                      <span>
                        {row.branch_name || row.shift_name || 'Active Shift'}
                        {row.client_name ? ` (${row.client_name})` : ''}
                      </span>
                      <span>&bull;</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                        <Clock size={11} />
                        <LiveDurationCounter
                          clockInAt={row.clock_in_at || row.check_in_at}
                          serverTime={serverTime}
                          initialSeconds={row.time_on_duty_seconds}
                        />
                      </span>
                      {!isWaiting && row.next_update_local_time && (
                        <>
                          <span>&bull;</span>
                          <span>Next update at {row.next_update_local_time}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    {row.has_rate && row.current_rate_pence !== null ? (
                      <>
                        <div
                          className="pr-mono"
                          style={{
                            fontSize: '15px',
                            fontWeight: 800,
                            color: isWaiting ? 'var(--color-warning)' : 'var(--color-success)',
                          }}
                        >
                          {formatMoneyPence(row.earned_so_far_pence, currency)}
                        </div>
                        <div className="pr-mono" style={{ fontSize: '11.5px', color: 'var(--color-text-muted)' }}>
                          {formatMoneyPence(row.current_rate_pence, currency)}/hr
                        </div>
                      </>
                    ) : (
                      <span className="badge badge-warning" style={{ fontSize: '11px' }}>
                        <AlertTriangle size={11} />
                        <span>No rate</span>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Secondary Payroll Quick Action Badges */}
      <div className="pr-dash-slot">
        <div
          className="pr-dash-badge-card"
          onClick={() => navigate('/payroll/queries')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') navigate('/payroll/queries');
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: 'var(--radius-md)',
                backgroundColor: openQueries > 0 ? 'var(--color-danger-bg)' : 'var(--color-info-bg)',
                color: openQueries > 0 ? 'var(--color-danger)' : 'var(--color-info)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <MessageSquareWarning size={20} />
            </div>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--color-text-muted)' }}>
                Pay queries to answer
              </div>
              <div className="pr-mono" style={{ fontSize: '21px', fontWeight: 800, color: 'var(--color-text)' }}>
                {ticketsLoading ? '…' : openQueries}
              </div>
            </div>
          </div>
          <ArrowRight size={16} style={{ color: 'var(--color-text-muted)' }} />
        </div>

        <div
          className="pr-dash-badge-card"
          onClick={() => navigate('/payroll/periods')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') navigate('/payroll/periods');
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: 'var(--radius-md)',
                backgroundColor:
                  inReviewCount > 0 ? 'var(--color-warning-bg)' : 'var(--color-success-bg)',
                color: inReviewCount > 0 ? 'var(--color-warning)' : 'var(--color-success)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <CalendarCheck2 size={20} />
            </div>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--color-text-muted)' }}>
                Pay weeks to approve
              </div>
              <div className="pr-mono" style={{ fontSize: '21px', fontWeight: 800, color: 'var(--color-text)' }}>
                {periodsLoading ? '…' : inReviewCount > 0 ? inReviewCount : weeksToApprove}
              </div>
            </div>
          </div>
          <ArrowRight size={16} style={{ color: 'var(--color-text-muted)' }} />
        </div>
      </div>
    </div>
  );
};
