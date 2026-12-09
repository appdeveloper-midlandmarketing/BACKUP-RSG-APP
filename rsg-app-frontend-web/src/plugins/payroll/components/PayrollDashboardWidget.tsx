import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, CalendarCheck2, MessageSquareWarning } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { payrollApi } from '../api';
import '../payroll.css';

export const PayrollDashboardWidget: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const isAdmin = user?.role === 'admin';

  const { data: ticketSummary, isLoading: ticketsLoading } = useQuery({
    queryKey: ['payrollDashboardTicketsSummary'],
    queryFn: () => payrollApi.getTicketsSummary(),
    enabled: isAdmin,
    refetchInterval: 30000,
  });

  const { data: periodsRes, isLoading: periodsLoading } = useQuery({
    queryKey: ['payrollDashboardPeriods'],
    queryFn: () => payrollApi.listPeriods({ limit: 20, offset: 0 }),
    enabled: isAdmin,
    refetchInterval: 60000,
  });

  if (!isAdmin) return null;

  const openQueries = ticketSummary?.total_open_count ?? 0;
  const periods = periodsRes?.periods ?? [];
  const weeksToApprove = periods.filter(
    (p) => p.status === 'IN_REVIEW' || p.status === 'OPEN'
  ).length;
  const inReviewCount = periods.filter((p) => p.status === 'IN_REVIEW').length;

  return (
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
            <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--color-text-muted)' }}>
              Pay queries to answer
            </div>
            <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--color-text)' }}>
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
              backgroundColor: inReviewCount > 0 ? 'var(--color-warning-bg)' : 'var(--color-success-bg)',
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
            <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--color-text-muted)' }}>
              Pay weeks to approve
            </div>
            <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--color-text)' }}>
              {periodsLoading ? '…' : inReviewCount > 0 ? inReviewCount : weeksToApprove}
            </div>
          </div>
        </div>
        <ArrowRight size={16} style={{ color: 'var(--color-text-muted)' }} />
      </div>
    </div>
  );
};
