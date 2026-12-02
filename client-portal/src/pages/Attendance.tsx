import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarCheck, Filter, Download, Clock } from 'lucide-react';
import { clientApi } from '../api/client';
import { ClientAttendanceItem, ClientBranchItem } from '../types';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Table, Column } from '../components/common/Table';
import { Skeleton } from '../components/common/Skeleton';
import { ErrorBanner } from '../components/common/ErrorBanner';

export const Attendance: React.FC = () => {
  const [attendance, setAttendance] = useState<ClientAttendanceItem[]>([]);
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
      const [attRes, branchRes] = await Promise.all([
        clientApi.getAttendance({
          branch_id: branchFilter || undefined,
          start_date: startDate || undefined,
          end_date: endDate || undefined,
        }),
        clientApi.getBranches(),
      ]);
      setAttendance(attRes.items || []);
      setBranches(branchRes || []);
    } catch (err: any) {
      setError(err.message || 'Failed to load attendance logs.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [branchFilter, startDate, endDate]);

  const totalDeliveredHours = attendance.reduce((sum, item) => sum + (Number(item.total_hours) || 0), 0);
  const completedShifts = attendance.filter((a) => a.clock_out_time !== null).length;

  const columns: Column<ClientAttendanceItem>[] = [
    {
      key: 'guard_name',
      header: 'Guard Name',
      render: (item) => <strong style={{ color: 'var(--color-text)' }}>{item.guard_name}</strong>,
    },
    {
      key: 'branch_name',
      header: 'Branch',
      render: (item) => <span style={{ color: 'var(--color-text-muted)' }}>{item.branch_name}</span>,
    },
    {
      key: 'shift_name',
      header: 'Shift',
      render: (item) => (
        <span
          style={{
            padding: '0.2rem 0.5rem',
            backgroundColor: 'var(--color-bg-darker)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-sm)',
            fontSize: '0.75rem',
          }}
        >
          {item.shift_name}
        </span>
      ),
    },
    {
      key: 'clock_in_time',
      header: 'Clock In',
      render: (item) => {
        const d = new Date(item.clock_in_time);
        return (
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>
            {isNaN(d.getTime()) ? item.clock_in_time : d.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
          </span>
        );
      },
    },
    {
      key: 'clock_out_time',
      header: 'Clock Out',
      render: (item) => {
        if (!item.clock_out_time) {
          return (
            <span
              style={{
                fontSize: '0.75rem',
                color: 'var(--color-success)',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.25rem',
              }}
            >
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--color-success)' }} />
              On Duty
            </span>
          );
        }
        const d = new Date(item.clock_out_time);
        return (
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>
            {isNaN(d.getTime()) ? item.clock_out_time : d.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
          </span>
        );
      },
    },
    {
      key: 'total_hours',
      header: 'Delivered Hours',
      render: (item) => (
        <span style={{ fontWeight: 600, color: 'var(--color-text)' }}>
          {Number(item.total_hours || 0).toFixed(2)} hrs
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (item) => {
        const isPresent = item.status === 'present' || !item.clock_out_time;
        return (
          <span
            style={{
              padding: '0.2rem 0.6rem',
              borderRadius: 'var(--radius-sm)',
              fontSize: '0.75rem',
              fontWeight: 600,
              textTransform: 'capitalize',
              backgroundColor: isPresent ? 'var(--color-success-bg)' : 'var(--color-bg-darker)',
              color: isPresent ? 'var(--color-success)' : 'var(--color-text-muted)',
              border: '1px solid var(--color-border)',
            }}
          >
            {item.status}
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
          Attendance Summary
        </h1>
        <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          Review delivered guard shifts and hours across your specified date range.
        </p>
      </div>

      {error && <ErrorBanner message={error} type="error" onDismiss={() => setError(null)} />}

      {/* Summary KPI Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '1rem',
          marginBottom: '1.5rem',
        }}
      >
        <Card>
          <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>
            TOTAL HOURS IN RANGE
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--color-text)', marginTop: '0.5rem' }}>
            {totalDeliveredHours.toFixed(1)} <span style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>hrs</span>
          </div>
        </Card>

        <Card>
          <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>
            COMPLETED SHIFTS
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--color-text)', marginTop: '0.5rem' }}>
            {completedShifts}
          </div>
        </Card>

        <Card>
          <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>
            TOTAL SHIFT RECORDS
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--color-text)', marginTop: '0.5rem' }}>
            {attendance.length}
          </div>
        </Card>
      </div>

      {/* Filter Toolbar */}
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

          {/* Branch Selector */}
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

          {/* Date from */}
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

          {/* Date to */}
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

          {(branchFilter || startDate || endDate) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setBranchFilter('');
                const d = new Date();
                d.setDate(d.getDate() - 7);
                setStartDate(d.toISOString().split('T')[0]);
                setEndDate(new Date().toISOString().split('T')[0]);
              }}
            >
              Reset
            </Button>
          )}
        </div>
      </Card>

      {/* Data Table */}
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
            data={attendance}
            keyExtractor={(item) => item.id}
            emptyMessage="No attendance records match your filter criteria."
          />
        )}
      </Card>
    </div>
  );
};
