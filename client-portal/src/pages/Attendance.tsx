import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Filter, RefreshCw } from 'lucide-react';
import { clientApi } from '../api/client';
import { ClientAttendanceItem, ClientBranchItem } from '../types';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Table, Column } from '../components/common/Table';
import { Skeleton } from '../components/common/Skeleton';
import { ErrorBanner } from '../components/common/ErrorBanner';
import {
  addDaysPlain,
  buildBranchTimeZoneMap,
  formatDateTimeInZone,
  formatPlainDate,
  formatViewerLocalTooltip,
  getBranchTimeZone,
  getTodayInZone,
  getUniqueBranchTimeZones,
  getViewerTimeZone,
  resolveRecordTimeZone,
} from '../utils/timezone';

const getTodayStr = (tz?: string): string => getTodayInZone(tz || getViewerTimeZone());
const getDaysAgoStr = (daysAgo = 7, tz?: string): string =>
  addDaysPlain(getTodayStr(tz), -daysAgo);

export const Attendance: React.FC = () => {
  const [attendance, setAttendance] = useState<ClientAttendanceItem[]>([]);
  const [branches, setBranches] = useState<ClientBranchItem[]>([]);
  const [totalHoursFromApi, setTotalHoursFromApi] = useState<number | null>(null);
  const [pendingApprovalHours, setPendingApprovalHours] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [filters] = useSearchParams();
  const [branchFilter, setBranchFilter] = useState<string>(filters.get('branch_id') ?? '');
  const [startDate, setStartDate] = useState<string>(() =>
    filters.has('start_date') ? filters.get('start_date') ?? '' : getDaysAgoStr(7)
  );
  const [endDate, setEndDate] = useState<string>(() =>
    filters.has('end_date') ? filters.get('end_date') ?? '' : getTodayStr()
  );

  useEffect(() => {
    if (filters.has('branch_id') || filters.has('start_date') || filters.has('end_date')) {
      setBranchFilter(filters.get('branch_id') ?? '');
      setStartDate(filters.get('start_date') ?? '');
      setEndDate(filters.get('end_date') ?? '');
    }
  }, [filters]);

  // Load branches once on mount
  useEffect(() => {
    clientApi
      .getBranches()
      .then((res) => setBranches(res || []))
      .catch(() => {
        // Non-blocking; attendance query will surface auth/network errors
      });
  }, []);

  const loadData = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const attRes = await clientApi.getAttendance({
          branch_id: branchFilter || undefined,
          start_date: startDate || undefined,
          end_date: endDate || undefined,
        });
        setAttendance(attRes?.items || []);
        setTotalHoursFromApi(typeof attRes?.total_hours === 'number' ? attRes.total_hours : null);
        setPendingApprovalHours(Number(attRes?.pending_approval_hours || 0));
      } catch (err: any) {
        setError(err.message || 'Failed to load attendance logs.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [branchFilter, startDate, endDate]
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  const totalDeliveredHours =
    totalHoursFromApi !== null
      ? totalHoursFromApi
      : attendance.reduce((sum, item) => sum + (Number(item.total_hours) || 0), 0);
  const completedShifts = attendance.filter((a) => a.clock_out_time !== null).length;
  const activeShifts = attendance.filter(
    (a) => a.clock_out_time === null && Boolean(a.clock_in_time)
  ).length;

  const branchTzMap = useMemo(() => buildBranchTimeZoneMap(branches), [branches]);

  const activeFilterTz = useMemo(() => {
    if (branchFilter) {
      const b = branches.find((br) => br.id === branchFilter);
      if (b) return getBranchTimeZone(b);
    }
    const unique = getUniqueBranchTimeZones(branches);
    if (unique.length === 1) return unique[0];
    return undefined;
  }, [branchFilter, branches]);

  const formatBranchDateTime = (
    value: string | null | undefined,
    item: ClientAttendanceItem,
    fallbackDate?: string
  ) => {
    if (!value) {
      return fallbackDate ? (
        <span style={{ color: 'var(--color-text-muted)' }}>
          {formatPlainDate(fallbackDate, { includeYear: true })}
        </span>
      ) : (
        <span style={{ color: 'var(--color-text-dim)' }}>—</span>
      );
    }
    const rowTz = resolveRecordTimeZone(item, branchTzMap);
    return (
      <span
        style={{ fontVariantNumeric: 'tabular-nums' }}
        title={formatViewerLocalTooltip(value)}
      >
        {formatDateTimeInZone(value, rowTz, { includeYear: true })}
      </span>
    );
  };

  const getStatusStyle = (status: string, hasClockOut: boolean, hasClockIn: boolean) => {
    const s = (status || '').toLowerCase();
    if (s === 'absent') {
      return {
        bg: 'var(--color-danger-bg)',
        color: 'var(--color-danger)',
        label: 'Absent',
      };
    }
    if (s === 'late' || s === 'half_day') {
      return {
        bg: 'var(--color-warning-bg)',
        color: 'var(--color-warning)',
        label: s === 'half_day' ? 'Half Day' : 'Late',
      };
    }
    if (s === 'checked_in' || (hasClockIn && !hasClockOut)) {
      return {
        bg: 'var(--color-info-bg)',
        color: 'var(--color-info)',
        label: 'On Duty',
      };
    }
    if (s === 'present' || s === 'approved' || s === 'locked') {
      return {
        bg: 'var(--color-success-bg)',
        color: 'var(--color-success)',
        label: s.charAt(0).toUpperCase() + s.slice(1),
      };
    }
    return {
      bg: 'var(--color-bg-darker)',
      color: 'var(--color-text-muted)',
      label: status || 'Recorded',
    };
  };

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
      header: 'Clock In (Branch Time)',
      render: (item) => formatBranchDateTime(item.clock_in_time, item, item.work_date),
    },
    {
      key: 'clock_out_time',
      header: 'Clock Out (Branch Time)',
      render: (item) => {
        if (!item.clock_out_time) {
          if (!item.clock_in_time || item.status === 'absent') {
            return <span style={{ color: 'var(--color-text-dim)' }}>—</span>;
          }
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
        return formatBranchDateTime(item.clock_out_time, item);
      },
    },
    {
      key: 'checkin_checkout_count',
      header: 'Check-Ins / Outs',
      render: (item) => {
        const inCount = item.check_in_count ?? (item.clock_in_time && item.status !== 'absent' ? 1 : 0);
        const outCount = item.check_out_count ?? (item.clock_out_time ? 1 : 0);
        return (
          <div style={{ fontSize: '0.75rem', lineHeight: 1.4 }}>
            <div style={{ fontWeight: 600, color: 'var(--color-text)' }}>In: {inCount}</div>
            <div style={{ color: 'var(--color-text-muted)' }}>Out: {outCount}</div>
          </div>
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
        const badge = getStatusStyle(item.status, Boolean(item.clock_out_time), Boolean(item.clock_in_time));
        return (
          <span
            style={{
              padding: '0.2rem 0.6rem',
              borderRadius: 'var(--radius-sm)',
              fontSize: '0.75rem',
              fontWeight: 600,
              backgroundColor: badge.bg,
              color: badge.color,
              border: '1px solid var(--color-border)',
            }}
          >
            {badge.label}
          </span>
        );
      },
    },
  ];

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '1rem',
          marginBottom: '1.5rem',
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
            Attendance Summary
          </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
            Review delivered guard shifts and hours across your specified date range.
          </p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => loadData(true)}
          loading={refreshing}
          icon={<RefreshCw size={15} className={refreshing ? 'spin' : ''} />}
        >
          Refresh
        </Button>
      </div>

      {error && <ErrorBanner message={error} type="error" onDismiss={() => setError(null)} />}

      {/* Summary KPI Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
          gap: '1rem',
          marginBottom: '1.5rem',
        }}
      >
        <Card>
          <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>
            TOTAL HOURS IN RANGE
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--color-text)', marginTop: '0.5rem' }}>
            {totalDeliveredHours.toFixed(2)}{' '}
            <span style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>hrs</span>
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
            ACTIVE ON DUTY
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, color: activeShifts > 0 ? 'var(--color-success)' : 'var(--color-text)', marginTop: '0.5rem' }}>
            {activeShifts}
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

        {pendingApprovalHours > 0 && (
          <Card>
            <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>
              PENDING APPROVAL
            </div>
            <div style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--color-warning)', marginTop: '0.5rem' }}>
              {pendingApprovalHours.toFixed(2)}{' '}
              <span style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>hrs</span>
            </div>
          </Card>
        )}
      </div>

      {/* Filter Toolbar */}
      <Card style={{ marginBottom: '1.5rem' }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '0.875rem',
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

          {/* Quick date presets */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setStartDate(getDaysAgoStr(7, activeFilterTz));
                setEndDate(getTodayStr(activeFilterTz));
              }}
            >
              Last 7 Days
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setStartDate(getDaysAgoStr(30, activeFilterTz));
                setEndDate(getTodayStr(activeFilterTz));
              }}
            >
              Last 30 Days
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setBranchFilter('');
                setStartDate('');
                setEndDate('');
              }}
            >
              Show All
            </Button>
          </div>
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
