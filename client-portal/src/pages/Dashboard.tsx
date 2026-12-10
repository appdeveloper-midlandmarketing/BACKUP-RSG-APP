import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Users,
  Clock,
  Calendar,
  CheckCircle,
  AlertTriangle,
  Building,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { clientApi } from '../api/client';
import { ClientDashboardData, OnDutyGuardItem, ClientBranchItem } from '../types';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Table, Column } from '../components/common/Table';
import { SkeletonCard, Skeleton } from '../components/common/Skeleton';
import { ErrorBanner } from '../components/common/ErrorBanner';

export const Dashboard: React.FC = () => {
  const navigate = useNavigate();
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

  // Build real 14-day daily delivery trend from dashboard.branch_daily_hours
  const dailyTrend = React.useMemo(() => {
    const byDate = new Map<string, number>();
    (dashboard?.branch_daily_hours || []).forEach((row) => {
      const prev = byDate.get(row.date) || 0;
      byDate.set(row.date, prev + Number(row.approved_hours || 0));
    });

    const days: Array<{ date: string; label: string; hours: number }> = [];
    const now = new Date();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const key = `${y}-${m}-${day}`;
      days.push({
        date: key,
        label: `${day}/${m}`,
        hours: Math.round((byDate.get(key) || 0) * 100) / 100,
      });
    }
    return days;
  }, [dashboard?.branch_daily_hours]);

  const maxTrendHours = Math.max(1, ...dailyTrend.map((d) => d.hours));
  const hasAnyTrendHours = dailyTrend.some((d) => d.hours > 0);
  const openExceptions = dashboard?.open_exceptions || [];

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

          {/* Incidents This Month */}
          <Card hoverable onClick={() => navigate('/incidents')} style={{ cursor: 'pointer' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>
                INCIDENTS THIS MONTH
              </span>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: (dashboard?.incidents_this_month_count || 0) > 0 ? 'var(--color-danger-bg)' : 'var(--color-bg-darker)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: (dashboard?.incidents_this_month_count || 0) > 0 ? 'var(--color-danger)' : 'var(--color-text-muted)',
                }}
              >
                <ShieldAlert size={18} />
              </div>
            </div>
            <div style={{ marginTop: '0.75rem' }}>
              <span style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--color-text)' }}>
                {dashboard?.incidents_this_month_count ?? 0}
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
              Monthly Hours Delivery
            </h3>
            <Button variant="ghost" size="sm" onClick={() => navigate('/attendance')}>
              View Attendance
            </Button>
          </div>

          <div style={{ padding: '0.5rem 0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8125rem', marginBottom: '0.5rem' }}>
              <span style={{ color: 'var(--color-text-muted)' }}>Delivered This Month</span>
              <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>
                {Number(dashboard?.hours_delivered_this_month || 0).toFixed(1)} Hours
              </span>
            </div>
            {(dashboard?.pending_approval_hours_this_month || 0) > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', marginBottom: '0.5rem' }}>
                <span style={{ color: 'var(--color-text-muted)' }}>Pending Approval</span>
                <span style={{ fontWeight: 600, color: 'var(--color-warning)' }}>
                  {Number(dashboard?.pending_approval_hours_this_month || 0).toFixed(1)} Hours
                </span>
              </div>
            )}

            {/* Real 14-day Daily Delivery Trend */}
            <div style={{ marginTop: '1.25rem' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '0.5rem' }}>
                Daily Delivery Trend (Last 14 Days)
              </div>
              {hasAnyTrendHours ? (
                <div>
                  <svg width="100%" height="76" viewBox="0 0 280 76" preserveAspectRatio="none" style={{ overflow: 'visible', display: 'block' }}>
                    <defs>
                      <linearGradient id="chartGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.9" />
                        <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0.25" />
                      </linearGradient>
                    </defs>
                    {dailyTrend.map((day, i) => {
                      const barH = day.hours > 0 ? Math.max(6, Math.round((day.hours / maxTrendHours) * 60)) : 2;
                      const x = i * 20 + 4;
                      return (
                        <g key={day.date}>
                          <rect
                            x={x}
                            y={66 - barH}
                            width="12"
                            height={barH}
                            rx="3"
                            fill={day.hours > 0 ? 'url(#chartGradient)' : 'var(--color-border)'}
                          >
                            <title>{`${day.date}: ${day.hours.toFixed(2)} hrs`}</title>
                          </rect>
                        </g>
                      );
                    })}
                  </svg>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '0.6875rem',
                      color: 'var(--color-text-dim)',
                      marginTop: '0.25rem',
                    }}
                  >
                    <span>{dailyTrend[0]?.label}</span>
                    <span>{dailyTrend[Math.floor(dailyTrend.length / 2)]?.label}</span>
                    <span>{dailyTrend[dailyTrend.length - 1]?.label}</span>
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    padding: '1rem',
                    backgroundColor: 'var(--color-bg-darker)',
                    border: '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-md)',
                    fontSize: '0.8125rem',
                    color: 'var(--color-text-muted)',
                    textAlign: 'center',
                  }}
                >
                  No delivered shift hours recorded in the last 14 days.
                </div>
              )}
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
            {branches.length === 0 ? (
              <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', padding: '0.5rem 0' }}>
                No active branches assigned.
              </div>
            ) : (
              branches.map((b) => {
                const guardsCount = Array.isArray(b.on_duty_guards) ? b.on_duty_guards.length : 0;
                return (
                  <div
                    key={b.id}
                    onClick={() => navigate('/branches')}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '0.625rem 0.875rem',
                      backgroundColor: 'var(--color-bg-darker)',
                      border: '1px solid var(--color-border)',
                      borderRadius: 'var(--radius-md)',
                      cursor: 'pointer',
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
                          color: guardsCount > 0 ? 'var(--color-success)' : 'var(--color-text-muted)',
                        }}
                      >
                        {guardsCount} {guardsCount === 1 ? 'Guard' : 'Guards'} on site
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </Card>
      </div>

      {/* Open Exceptions / Active Operational Alerts (when any exist) */}
      {openExceptions.length > 0 && (
        <Card style={{ marginBottom: '1.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.875rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <AlertTriangle size={18} color="var(--color-warning)" />
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--color-text)' }}>
                Active Operational Exceptions ({openExceptions.length})
              </h3>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.625rem' }}>
            {openExceptions.map((ex) => {
              const dt = new Date(ex.created_at);
              const isHigh = ex.severity === 'critical' || ex.severity === 'high';
              return (
                <div
                  key={ex.id}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: '1rem',
                    flexWrap: 'wrap',
                    padding: '0.75rem 1rem',
                    backgroundColor: 'var(--color-bg-darker)',
                    border: '1px solid var(--color-border)',
                    borderLeft: `3px solid ${isHigh ? 'var(--color-danger)' : 'var(--color-warning)'}`,
                    borderRadius: 'var(--radius-md)',
                  }}
                >
                  <div style={{ flex: 1, minWidth: '220px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem', flexWrap: 'wrap' }}>
                      <span
                        style={{
                          padding: '0.125rem 0.5rem',
                          borderRadius: 'var(--radius-sm)',
                          fontSize: '0.6875rem',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          backgroundColor: isHigh ? 'var(--color-danger-bg)' : 'var(--color-warning-bg)',
                          color: isHigh ? 'var(--color-danger)' : 'var(--color-warning)',
                        }}
                      >
                        {ex.severity}
                      </span>
                      {ex.branch_name && (
                        <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-text)' }}>
                          {ex.branch_name}
                        </span>
                      )}
                      <span style={{ fontSize: '0.75rem', color: 'var(--color-text-dim)', textTransform: 'capitalize' }}>
                        {ex.type.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', lineHeight: 1.4 }}>
                      {ex.message}
                    </div>
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--color-text-dim)', whiteSpace: 'nowrap' }}>
                    {isNaN(dt.getTime()) ? ex.created_at : dt.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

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
