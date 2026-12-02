import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { QrCode, Filter, AlertCircle, CheckCircle2, Shield } from 'lucide-react';
import { clientApi } from '../api/client';
import { ClientPatrolLogItem, ClientBranchItem } from '../types';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Table, Column } from '../components/common/Table';
import { Skeleton } from '../components/common/Skeleton';
import { ErrorBanner } from '../components/common/ErrorBanner';

export const Patrols: React.FC = () => {
  const [patrolLogs, setPatrolLogs] = useState<ClientPatrolLogItem[]>([]);
  const [branches, setBranches] = useState<ClientBranchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [filters] = useSearchParams();
  const [branchFilter, setBranchFilter] = useState<string>(filters.get('branch_id') ?? '');
  const [startDate, setStartDate] = useState<string>(() => {
    if (filters.has('start_date')) return filters.get('start_date') ?? '';
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return d.toISOString().split('T')[0];
  });
  const [endDate, setEndDate] = useState<string>(() => {
    if (filters.has('end_date')) return filters.get('end_date') ?? '';
    return new Date().toISOString().split('T')[0];
  });
  useEffect(() => {
    if (filters.has('branch_id') || filters.has('start_date') || filters.has('end_date')) {
      setBranchFilter(filters.get('branch_id') ?? '');
      setStartDate(filters.get('start_date') ?? '');
      setEndDate(filters.get('end_date') ?? '');
    }
  }, [filters]);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [patrolRes, branchRes] = await Promise.all([
        clientApi.getPatrols({
          branch_id: branchFilter || undefined,
          start_date: startDate || undefined,
          end_date: endDate || undefined,
        }),
        clientApi.getBranches(),
      ]);
      setPatrolLogs(patrolRes.items || []);
      setBranches(branchRes || []);
    } catch (err: any) {
      setError(err.message || 'Failed to retrieve patrol scans.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [branchFilter, startDate, endDate]);

  const columns: Column<ClientPatrolLogItem>[] = [
    {
      key: 'checkpoint_name',
      header: 'Checkpoint',
      render: (item) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
          <div
            style={{
              width: '28px',
              height: '28px',
              borderRadius: 'var(--radius-sm)',
              backgroundColor: 'var(--color-bg-darker)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--color-primary)',
            }}
          >
            <QrCode size={16} />
          </div>
          <strong style={{ color: 'var(--color-text)' }}>{item.checkpoint_name}</strong>
        </div>
      ),
    },
    {
      key: 'branch_name',
      header: 'Branch',
      render: (item) => <span style={{ color: 'var(--color-text-muted)' }}>{item.branch_name}</span>,
    },
    {
      key: 'guard_name',
      header: 'Patrol Officer',
      render: (item) => <span style={{ color: 'var(--color-text)' }}>{item.guard_name}</span>,
    },
    {
      key: 'scan_time',
      header: 'Scan Timestamp (UTC)',
      render: (item) => {
        const d = new Date(item.scan_time);
        return (
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>
            {isNaN(d.getTime()) ? item.scan_time : d.toLocaleString([], { dateStyle: 'short', timeStyle: 'medium' })}
          </span>
        );
      },
    },
    {
      key: 'verification_status',
      header: 'Status',
      render: (item) => {
        const isVerified = item.verification_status === 'verified';
        return (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
              padding: '0.2rem 0.6rem',
              borderRadius: 'var(--radius-sm)',
              fontSize: '0.75rem',
              fontWeight: 600,
              backgroundColor: isVerified ? 'var(--color-success-bg)' : 'var(--color-warning-bg)',
              color: isVerified ? 'var(--color-success)' : 'var(--color-warning)',
              border: '1px solid var(--color-border)',
            }}
          >
            {isVerified ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
            {isVerified ? 'Verified Scan' : 'Unverified'}
          </span>
        );
      },
    },
  ];

  return (
    <div>
      <div style={{ marginBottom: '1.5rem' }}>
        <h1
          style={{
            fontSize: '1.625rem',
            fontWeight: 800,
            color: 'var(--color-text)',
            margin: '0 0 0.25rem 0',
          }}
        >
          Patrol Scans & Checkpoints
        </h1>
        <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          Real-time verification of security officer rounds and checkpoint tag interactions.
        </p>
      </div>

      {/* Mandatory QR disclaimer note as per Domain Rule & User Requirement */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.75rem',
          padding: '0.875rem 1.25rem',
          backgroundColor: 'var(--color-surface)',
          borderLeft: '4px solid var(--color-primary)',
          borderRadius: 'var(--radius-md)',
          boxShadow: 'var(--shadow-sm)',
          marginBottom: '1.5rem',
          fontSize: '0.875rem',
          color: 'var(--color-text)',
        }}
      >
        <Shield size={20} color="var(--color-primary)" style={{ flexShrink: 0 }} />
        <div>
          <strong style={{ color: 'var(--color-text)' }}>Security Notice: </strong>
          <span style={{ color: 'var(--color-text-muted)' }}>
            A QR scan confirms the scan, not all conditions.
          </span>
        </div>
      </div>

      {error && <ErrorBanner message={error} type="error" onDismiss={() => setError(null)} />}

      {/* Filter Bar */}
      <Card style={{ marginBottom: '1.5rem' }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '1rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--color-text-muted)' }}>
            <Filter size={16} />
            <span style={{ fontSize: '0.875rem', fontWeight: 600 }}>Filters:</span>
          </div>

          <div style={{ minWidth: '180px' }}>
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              style={{
                width: '100%',
                padding: '0.5rem 0.75rem',
                backgroundColor: 'var(--color-input-bg)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                fontSize: '0.875rem',
                outline: 'none',
              }}
            >
              <option value="">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>From:</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              style={{
                padding: '0.45rem 0.65rem',
                backgroundColor: 'var(--color-input-bg)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                fontSize: '0.875rem',
                outline: 'none',
              }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>To:</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              style={{
                padding: '0.45rem 0.65rem',
                backgroundColor: 'var(--color-input-bg)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                fontSize: '0.875rem',
                outline: 'none',
              }}
            />
          </div>
        </div>
      </Card>

      {/* Scans Table */}
      <Card padded={false}>
        {loading ? (
          <div style={{ padding: '1.5rem' }}>
            <Skeleton height="3rem" style={{ marginBottom: '0.5rem' }} />
            <Skeleton height="3rem" style={{ marginBottom: '0.5rem' }} />
            <Skeleton height="3rem" />
          </div>
        ) : (
          <Table
            columns={columns}
            data={patrolLogs}
            keyExtractor={(item) => item.id}
            emptyMessage="No checkpoint scan records found for this period."
          />
        )}
      </Card>
    </div>
  );
};
