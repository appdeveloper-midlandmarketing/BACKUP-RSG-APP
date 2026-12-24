import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  HeartPulse,
  CheckCircle2,
  AlertTriangle,
  Clock,
  MapPin,
  RefreshCw,
  Building2,
  Calendar,
  FileCheck,
  Settings,
} from 'lucide-react';
import { api } from '../../../api/client';
import { Card } from '../../../components/common/Card';
import { Button } from '../../../components/common/Button';
import { Table } from '../../../components/common/Table';
import type { Column } from '../../../components/common/Table';
import { ErrorBanner } from '../../../components/common/ErrorBanner';
import { welfareApi } from '../api';
import type { WelfareCheckItem } from '../api';
import { ShiftWelfareSettingsModal } from '../components/ShiftWelfareSettingsModal';
import {
  extractBranchTimeZone,
  formatDateInZone,
  formatTimeInZone,
  formatUtcTooltip,
} from '../../../utils/timezone';

export const WelfareChecksPage: React.FC = () => {
  const [branchFilter, setBranchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'answered' | 'missed' | 'pending'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);

  // Load branches
  const { data: branchesData } = useQuery({
    queryKey: ['branchesList'],
    queryFn: () => api.getBranches({ limit: 100 }),
  });
  const allBranches = branchesData?.items ?? [];

  // Load Welfare Stats
  const { data: stats, refetch: refetchStats } = useQuery({
    queryKey: ['welfareStats', branchFilter],
    queryFn: () => welfareApi.getStats(branchFilter || undefined),
    refetchInterval: 15000,
  });

  // Load Welfare Records
  const {
    data: recordsData,
    isLoading,
    error: queryError,
    refetch: refetchRecords,
  } = useQuery({
    queryKey: ['welfareRecords', page, branchFilter, statusFilter, startDate, endDate],
    queryFn: () =>
      welfareApi.getWelfareChecks({
        branch_id: branchFilter || undefined,
        status: statusFilter === 'all' ? undefined : statusFilter,
        start_date: startDate || undefined,
        end_date: endDate || undefined,
        page,
        limit: 15,
      }),
    refetchInterval: 15000,
  });

  const records = recordsData?.items ?? [];
  const pagination = recordsData?.pagination;

  const handleRefresh = () => {
    refetchStats();
    refetchRecords();
  };

  const columns: Column<WelfareCheckItem>[] = [
    {
      key: 'scheduled_time',
      header: 'Time Due (Branch Time)',
      render: (row) => {
        const tz = extractBranchTimeZone(row);
        return (
          <div
            style={{ fontFamily: 'monospace', fontSize: '13px' }}
            title={formatUtcTooltip(row.scheduled_time)}
          >
            <div style={{ fontWeight: 600, color: 'var(--color-text)' }}>
              {formatTimeInZone(row.scheduled_time, tz, { includeSeconds: true })}
            </div>
            <div style={{ color: 'var(--color-text-dim)', fontSize: '11px', marginTop: '2px' }}>
              {formatDateInZone(row.scheduled_time, tz)}
            </div>
          </div>
        );
      },
    },
    {
      key: 'user',
      header: 'Security Officer',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 600, color: 'var(--color-text)', fontSize: '13px' }}>
            {row.user_name || 'Officer'}
          </div>
          <div style={{ color: 'var(--color-text-dim)', fontSize: '11px' }}>
            {row.user_email || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'shift',
      header: 'Shift & Branch',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 600, color: 'var(--color-text)', fontSize: '13px' }}>
            {row.shift_name || 'Active Shift'}
          </div>
          <div style={{ color: 'var(--color-text-dim)', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Building2 size={12} />
            {row.branch_name || 'Branch'}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => {
        if (row.status === 'answered') {
          return (
            <span
              className="badge badge-success"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
            >
              <CheckCircle2 size={12} />
              Answered Safe
            </span>
          );
        }
        if (row.status === 'missed') {
          return (
            <span
              className="badge badge-danger"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
            >
              <AlertTriangle size={12} />
              Missed (Escalated)
            </span>
          );
        }
        return (
          <span
            className="badge badge-warning"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
          >
            <Clock size={12} />
            Pending (10m window)
          </span>
        );
      },
    },
    {
      key: 'response',
      header: 'Response Time & Latency',
      render: (row) => {
        if (!row.answered_at) {
          return (
            <span style={{ color: 'var(--color-text-dim)', fontSize: '12px' }}>
              {row.status === 'missed' ? 'No response in 10m' : 'Awaiting confirmation'}
            </span>
          );
        }
        const due = new Date(row.scheduled_time).getTime();
        const ans = new Date(row.answered_at).getTime();
        const latencySec = Math.max(0, Math.round((ans - due) / 1000));
        const latencyMins = Math.floor(latencySec / 60);
        const remSec = latencySec % 60;
        const latencyStr = latencyMins > 0 ? `${latencyMins}m ${remSec}s` : `${remSec}s`;

        return (
          <div style={{ fontSize: '12px' }}>
            <div
              style={{ color: 'var(--color-success)', fontWeight: 600 }}
              title={formatUtcTooltip(row.answered_at)}
            >
              {formatTimeInZone(row.answered_at, extractBranchTimeZone(row), { includeSeconds: true })}
            </div>
            <div style={{ color: 'var(--color-text-dim)', fontSize: '11px' }}>
              Lag: {latencyStr}
            </div>
          </div>
        );
      },
    },
    {
      key: 'location',
      header: 'GPS Location',
      render: (row) => {
        if (row.lat != null && row.lng != null) {
          return (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontFamily: 'monospace' }}>
              <MapPin size={13} style={{ color: 'var(--color-primary)' }} />
              <span>
                {row.lat.toFixed(5)}, {row.lng.toFixed(5)}
              </span>
              {row.accuracy_m != null && (
                <span style={{ color: 'var(--color-text-dim)', fontSize: '10px' }}>
                  (±{Math.round(row.accuracy_m)}m)
                </span>
              )}
            </div>
          );
        }
        return <span style={{ color: 'var(--color-text-dim)', fontSize: '12px' }}>No GPS</span>;
      },
    },
    {
      key: 'alert_resolution',
      header: 'Triage / Note',
      render: (row) => {
        if (row.resolution_note) {
          return (
            <div style={{ maxWidth: '280px', fontSize: '12px', lineHeight: 1.3 }}>
              <div style={{ color: 'var(--color-success)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
                <FileCheck size={12} />
                Resolved
              </div>
              <div style={{ color: 'var(--color-text)', fontStyle: 'italic', marginTop: '2px' }}>
                "{row.resolution_note}"
              </div>
              {row.resolved_by_name && (
                <div style={{ color: 'var(--color-text-dim)', fontSize: '10px' }}>
                  by {row.resolved_by_name}
                </div>
              )}
            </div>
          );
        }
        if (row.status === 'missed') {
          return (
            <span style={{ color: 'var(--color-danger)', fontSize: '12px', fontWeight: 600 }}>
              Alert in Queue (Needs verification)
            </span>
          );
        }
        return <span style={{ color: 'var(--color-text-dim)', fontSize: '12px' }}>—</span>;
      },
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <ErrorBanner message={queryError ? (queryError as any).message : null} />

      {/* Page Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '8px',
                backgroundColor: 'rgba(235, 5, 5, 0.15)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--color-primary)',
              }}
            >
              <HeartPulse size={22} />
            </div>
            <h1 style={{ fontSize: '24px', fontWeight: 800, margin: 0 }}>
              Guard Welfare Safety Checks
            </h1>
          </div>
          <p style={{ color: 'var(--color-text-muted)', margin: '6px 0 0 0', fontSize: '14px' }}>
            Periodic officer safety intervals, automated 5-minute reminders, 10-minute alert escalation, and audit trails.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Settings size={14} />}
            onClick={() => setSettingsModalOpen(true)}
          >
            Shift Intervals
          </Button>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw size={14} />}
            onClick={handleRefresh}
          >
            Refresh Live Data
          </Button>
        </div>
      </div>

      {/* KPI Metric Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Compliance Rate
              </div>
              <div style={{ fontSize: '28px', fontWeight: 800, color: (stats?.complianceRate ?? 100) >= 90 ? 'var(--color-success)' : 'var(--color-danger)', marginTop: '4px' }}>
                {stats?.complianceRate ?? 100}%
              </div>
            </div>
            <div style={{ padding: '10px', borderRadius: '50%', backgroundColor: 'rgba(16, 185, 129, 0.1)', color: 'var(--color-success)' }}>
              <CheckCircle2 size={24} />
            </div>
          </div>
        </Card>

        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Total Executed Checks
              </div>
              <div style={{ fontSize: '28px', fontWeight: 800, color: 'var(--color-text)', marginTop: '4px' }}>
                {stats?.total ?? 0}
              </div>
            </div>
            <div style={{ padding: '10px', borderRadius: '50%', backgroundColor: 'rgba(59, 130, 246, 0.1)', color: '#3b82f6' }}>
              <HeartPulse size={24} />
            </div>
          </div>
        </Card>

        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Answered "I AM SAFE"
              </div>
              <div style={{ fontSize: '28px', fontWeight: 800, color: 'var(--color-success)', marginTop: '4px' }}>
                {stats?.answered ?? 0}
              </div>
            </div>
            <div style={{ padding: '10px', borderRadius: '50%', backgroundColor: 'rgba(16, 185, 129, 0.1)', color: 'var(--color-success)' }}>
              <CheckCircle2 size={24} />
            </div>
          </div>
        </Card>

        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Missed / Escalated
              </div>
              <div style={{ fontSize: '28px', fontWeight: 800, color: (stats?.missed ?? 0) > 0 ? 'var(--color-danger)' : 'var(--color-text)', marginTop: '4px' }}>
                {stats?.missed ?? 0}
              </div>
            </div>
            <div style={{ padding: '10px', borderRadius: '50%', backgroundColor: 'rgba(239, 68, 68, 0.1)', color: 'var(--color-danger)' }}>
              <AlertTriangle size={24} />
            </div>
          </div>
        </Card>
      </div>

      {/* Filter Bar */}
      <Card>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
          {/* Status Tabs */}
          <div style={{ display: 'flex', gap: '8px' }}>
            {(['all', 'answered', 'missed', 'pending'] as const).map((st) => (
              <Button
                key={st}
                size="sm"
                variant={statusFilter === st ? 'primary' : 'secondary'}
                onClick={() => {
                  setStatusFilter(st);
                  setPage(1);
                }}
              >
                {st.toUpperCase()}
              </Button>
            ))}
          </div>

          {/* Operational Branch Dropdown & Date Filters */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <div style={{ minWidth: '180px' }}>
              <select
                value={branchFilter}
                onChange={(e) => {
                  setBranchFilter(e.target.value);
                  setPage(1);
                }}
                style={{
                  width: '100%',
                  height: '38px',
                  backgroundColor: 'var(--color-bg-darker)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  color: 'var(--color-text)',
                  padding: '0 12px',
                  fontSize: '13px',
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

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setPage(1);
                }}
                style={{
                  height: '38px',
                  backgroundColor: 'var(--color-bg-darker)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  color: 'var(--color-text)',
                  padding: '0 8px',
                  fontSize: '13px',
                }}
              />
              <span style={{ color: 'var(--color-text-dim)', fontSize: '12px' }}>to</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setPage(1);
                }}
                style={{
                  height: '38px',
                  backgroundColor: 'var(--color-bg-darker)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  color: 'var(--color-text)',
                  padding: '0 8px',
                  fontSize: '13px',
                }}
              />
            </div>
          </div>
        </div>
      </Card>

      {/* Main Welfare Checks Table */}
      <Table
        columns={columns}
        data={records}
        keyExtractor={(item) => item.id}
        isLoading={isLoading}
        emptyMessage="No welfare safety checks found for this filter selection."
        pagination={
          pagination
            ? {
                currentPage: pagination.page,
                totalPages: pagination.totalPages,
                onPageChange: (p) => setPage(p),
              }
            : undefined
        }
      />
      <ShiftWelfareSettingsModal
        isOpen={settingsModalOpen}
        onClose={() => setSettingsModalOpen(false)}
      />
    </div>
  );
};
