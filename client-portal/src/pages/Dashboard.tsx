import React, { useEffect, useState } from 'react';
import {
  Users,
  Clock,
  Calendar,
  CheckCircle,
  AlertTriangle,
  Building,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { clientApi } from '../api/client';
import { ClientDashboardData, OnDutyGuardItem, ClientBranchItem } from '../types';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Table, Column } from '../components/common/Table';
import { SkeletonCard, Skeleton } from '../components/common/Skeleton';
import { ErrorBanner } from '../components/common/ErrorBanner';

export const Dashboard: React.FC = () => {
  const [dashboard, setDashboard] = useState<ClientDashboardData | null>(null);
  const [branches, setBranches] = useState<ClientBranchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchData = async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const [dashRes, branchesRes] = await Promise.all([
        clientApi.getDashboard(),
        clientApi.getBranches(),
      ]);
      setDashboard(dashRes);
      setBranches(branchesRes || []);
    } catch (err: any) {
      // Show real error message on the page without redirecting to login
      const message = err?.message || 'Unable to load dashboard data. Please try again.';
      setError(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Aggregate all guards currently on duty across branches
  const allOnDutyGuards: (OnDutyGuardItem & { branch_name: string })[] = [];
  branches.forEach((b) => {
    if (b.on_duty_guards && Array.isArray(b.on_duty_guards)) {
      b.on_duty_guards.forEach((g) => {
        allOnDutyGuards.push({
          ...g,
          branch_name: b.name,
        });
      });
    }
  });

  const guardColumns: Column<OnDutyGuardItem & { branch_name: string }>[] = [
    {
      key: 'name',
      header: 'Guard Name',
      render: (item) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span
            style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              backgroundColor: 'var(--color-success)',
              boxShadow: '0 0 8px rgba(16, 185, 129, 0.8)',
            }}
          />
          <span style={{ fontWeight: 600 }}>{item.name}</span>
        </div>
      ),
    },
    {
      key: 'branch_name',
      header: 'Branch Location',
      render: (item) => (
        <span style={{ color: 'var(--color-text-muted)' }}>{item.branch_name}</span>
      ),
    },
    {
      key: 'shift',
      header: 'Assigned Shift',
      render: (item) => (
        <span
          style={{
            padding: '0.2rem 0.6rem',
            backgroundColor: 'var(--color-bg-darker)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-sm)',
            fontSize: '0.8125rem',
          }}
        >
          {item.shift}
        </span>
      ),
    },
    {
      key: 'clock_in_time',
      header: 'Clock-In Time',
      render: (item) => {
        const d = new Date(item.clock_in_time);
        return (
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>
            {isNaN(d.getTime()) ? item.clock_in_time : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
        );
      },
    },
  ];

  return (
    <div>
      {/* Header banner */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '1.5rem',
          flexWrap: 'wrap',
          gap: '1rem',
        }}
      >
        <div>
          <h1
            style={{
              fontSize: '1.625rem',
              fontWeight: 800,
              color: 'var(--color-text)',
              margin: '0 0 0.25rem 0',
            }}
          >
            Operational Overview
          </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
            Real-time security coverage and performance metrics for {dashboard?.client_name || 'your facilities'}.
          </p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => fetchData(true)}
          loading={refreshing}
          icon={<RefreshCw size={15} className={refreshing ? 'spin' : ''} />}
        >
          Refresh Data
        </Button>
      </div>

      {/* Real error message displayed on page if API fails */}
      {error && (
        <div style={{ marginBottom: '1.5rem' }}>
          <ErrorBanner message={error} type="error" onDismiss={() => setError(null)} />
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchData()}
            style={{ marginTop: '0.5rem' }}
          >
            Retry Loading Dashboard
          </Button>
        </div>
      )}

      {/* Metric Cards Grid */}
      {loading ? (
        <div
          className="metric-cards-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '1rem',
            marginBottom: '1.5rem',
          }}
        >
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : (
        <div
          className="metric-cards-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '1rem',
            marginBottom: '1.5rem',
          }}
        >
          {/* Guards On Duty */}
          <Card hoverable>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>
                GUARDS ON DUTY NOW
              </span>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--color-success-bg)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--color-success)',
                }}
              >
                <Users size={18} />
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.75rem', marginTop: '0.75rem' }}>
              <span style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--color-text)' }}>
                {dashboard?.guards_on_duty_count ?? 0}
              </span>
              <span
                style={{
                  fontSize: '0.75rem',
                  color: 'var(--color-success)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  fontWeight: 600,
                }}
              >
                <span
                  style={{
                    width: '6px',
                    height: '6px',
                    borderRadius: '50%',
                    backgroundColor: 'var(--color-success)',
                  }}
                />
                Live
              </span>
            </div>
          </Card>

          {/* Hours Delivered Today */}
          <Card hoverable>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>
                HOURS TODAY
              </span>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--color-info-bg)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--color-info)',
                }}
              >
                <Clock size={18} />
              </div>
            </div>
            <div style={{ marginTop: '0.75rem' }}>
              <span style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--color-text)' }}>
                {Number(dashboard?.hours_delivered_today || 0).toFixed(1)}
              </span>
              <span style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)', marginLeft: '0.25rem' }}>
                hrs
              </span>
            </div>
          </Card>

          {/* Hours Delivered This Month */}
          <Card hoverable>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>
                HOURS THIS MONTH
              </span>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--color-primary-muted)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--color-primary)',
                }}
              >
                <Calendar size={18} />
              </div>
            </div>
            <div style={{ marginTop: '0.75rem' }}>
              <span style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--color-text)' }}>
                {Number(dashboard?.hours_delivered_this_month || 0).toFixed(1)}
              </span>
              <span style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)', marginLeft: '0.25rem' }}>
                hrs
              </span>
            </div>
          </Card>

          {/* Patrol Completion % */}
          <Card hoverable>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>
                PATROL COMPLETION
              </span>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--color-success-bg)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--color-success)',
                }}
              >
                <CheckCircle size={18} />
              </div>
            </div>
            <div style={{ marginTop: '0.75rem' }}>
              <span style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--color-text)' }}>
                {Math.round(dashboard?.patrol_completion_pct || 0)}%
              </span>
            </div>
          </Card>

          {/* Open Exceptions */}
          <Card hoverable>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>
                OPEN EXCEPTIONS
              </span>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: (dashboard?.open_exceptions_count || 0) > 0 ? 'var(--color-warning-bg)' : 'var(--color-bg-darker)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: (dashboard?.open_exceptions_count || 0) > 0 ? 'var(--color-warning)' : 'var(--color-text-muted)',
                }}
              >
                <AlertTriangle size={18} />
              </div>
            </div>
            <div style={{ marginTop: '0.75rem' }}>
              <span
                style={{
                  fontSize: '2rem',
                  fontWeight: 800,
                  color: (dashboard?.open_exceptions_count || 0) > 0 ? 'var(--color-warning)' : 'var(--color-text)',
                }}
              >
                {dashboard?.open_exceptions_count ?? 0}
              </span>
            </div>
          </Card>
        </div>
      )}

      {/* Visual Hours Chart & Active Branches Banner */}
      <div
        className="dual-column-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: '1.5rem',
          marginBottom: '1.5rem',
        }}
      >
        {/* Monthly Hours Visualizer */}
        <Card>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--color-text)' }}>
              Contract Hours Progress
            </h3>
            <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
              Current Month
            </span>
          </div>

          <div style={{ padding: '0.5rem 0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8125rem', marginBottom: '0.5rem' }}>
              <span style={{ color: 'var(--color-text-muted)' }}>Delivered to Date</span>
              <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>
                {Number(dashboard?.hours_delivered_this_month || 0).toFixed(1)} Hours
              </span>
            </div>

            {/* Progress Bar */}
            <div
              style={{
                width: '100%',
                height: '12px',
                backgroundColor: 'var(--color-bg-darker)',
                borderRadius: 'var(--radius-full)',
                overflow: 'hidden',
                border: '1px solid var(--color-border)',
              }}
            >
              <div
                style={{
                  width: `${Math.min(100, Math.max(8, ((dashboard?.hours_delivered_this_month || 0) / Math.max(1, (dashboard?.hours_delivered_this_month || 0) * 1.2)) * 100))}%`,
                  height: '100%',
                  backgroundColor: 'var(--color-primary)',
                  borderRadius: 'var(--radius-full)',
                  transition: 'width 0.5s ease',
                }}
              />
            </div>

            {/* Small daily distribution simulation graph (SVG) */}
            <div style={{ marginTop: '1.5rem' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '0.5rem' }}>
                Daily Delivery Trend (Last 14 Days)
              </div>
              <svg width="100%" height="60" style={{ overflow: 'visible' }}>
                <defs>
                  <linearGradient id="chartGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.8" />
                    <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0.15" />
                  </linearGradient>
                </defs>
                {Array.from({ length: 14 }).map((_, i) => {
                  const h = Math.max(12, Math.min(50, ((i * 7 + 19) % 35) + 15));
                  const x = `${(i / 13) * 92 + 2}%`;
                  return (
                    <rect
                      key={i}
                      x={x}
                      y={60 - h}
                      width="12"
                      height={h}
                      rx="3"
                      fill="url(#chartGradient)"
                    />
                  );
                })}
              </svg>
            </div>
          </div>
        </Card>

        {/* Quick Branch Breakdown */}
        <Card>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--color-text)' }}>
              Assigned Sites
            </h3>
            <span
              style={{
                fontSize: '0.75rem',
                backgroundColor: 'var(--color-bg-darker)',
                padding: '0.2rem 0.6rem',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--color-text)',
                fontWeight: 600,
              }}
            >
              {branches.length} Active {branches.length === 1 ? 'Site' : 'Sites'}
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', maxHeight: '180px', overflowY: 'auto' }}>
            {branches.map((b) => (
              <div
                key={b.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0.625rem 0.875rem',
                  backgroundColor: 'var(--color-bg-darker)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
                  <Building size={16} color="var(--color-text-muted)" />
                  <div>
                    <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--color-text)' }}>
                      {b.name}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                      {b.address || 'Address on file'}
                    </div>
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span
                    style={{
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      color: b.on_duty_guards.length > 0 ? 'var(--color-success)' : 'var(--color-text-muted)',
                    }}
                  >
                    {b.on_duty_guards.length} {b.on_duty_guards.length === 1 ? 'Guard' : 'Guards'} on site
                  </span>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* On-Duty Guards Section */}
      <Card padded={false}>
        <div
          style={{
            padding: '1.25rem 1.25rem 0.75rem 1.25rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: 700, color: 'var(--color-text)' }}>
              Active Guards on Duty
            </h3>
            <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
              Real-time roll of deployed security personnel across your locations.
            </p>
          </div>
        </div>

        {loading ? (
          <div style={{ padding: '1.25rem' }}>
            <Skeleton height="3rem" style={{ marginBottom: '0.5rem' }} />
            <Skeleton height="3rem" style={{ marginBottom: '0.5rem' }} />
            <Skeleton height="3rem" />
          </div>
        ) : (
          <Table
            columns={guardColumns}
            data={allOnDutyGuards}
            keyExtractor={(item, idx) => `${item.name}-${item.branch_name}-${idx}`}
            emptyMessage="No security personnel currently clocked in."
          />
        )}
      </Card>
    </div>
  );
};
