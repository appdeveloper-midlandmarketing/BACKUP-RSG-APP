import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  History,
  Calendar,
  Clock,
  User,
  ArrowLeft,
  RotateCcw,
  Search,
  Filter,
  AlertTriangle,
  Trash2,
  UserMinus,
  CheckCircle2,
  CalendarDays,
} from 'lucide-react';
import { api } from '../api/client';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { Table } from '../components/common/Table';
import type { Column } from '../components/common/Table';
import { ErrorBanner } from '../components/common/ErrorBanner';
import {
  extractBranchTimeZone,
  formatDateTimeInZone,
  formatShiftRangeInZone,
  formatUtcTooltip,
  formatZoneDisplay,
} from '../utils/timezone';

export const ShiftHistory: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'shift_deleted' | 'assignment_removed'>('all');
  const [page, setPage] = useState(1);
  const [restoreMessage, setRestoreMessage] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['shiftHistory', page, search, dateFilter, typeFilter],
    queryFn: () =>
      api.getShiftHistory({
        page,
        limit: 50,
        search: search || undefined,
        date: dateFilter || undefined,
        type: typeFilter,
      }),
  });

  const historyItems = data?.items ?? [];

  const uniqueHistoryZones: string[] = Array.from(
    new Set<string>(
      historyItems
        .map((item: any) => item.branchTimeZone)
        .filter((z: unknown): z is string => typeof z === 'string' && z.length > 0)
    )
  );
  const shiftHistoryTzNote =
    uniqueHistoryZones.length === 1
      ? `Times are in ${formatZoneDisplay(uniqueHistoryZones[0])}`
      : 'Times are shown in each branch\u2019s local time zone (hover timestamps for UTC).';

  const restoreMutation = useMutation({
    mutationFn: (shiftId: string) => api.restoreShift(shiftId),
    onSuccess: (res: any) => {
      queryClient.invalidateQueries({ queryKey: ['shiftHistory'] });
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
      setRestoreMessage(res.message || 'Shift restored successfully');
      setRestoreError(null);
      setTimeout(() => setRestoreMessage(null), 4000);
    },
    onError: (err: any) => {
      setRestoreError(err.message || 'Failed to restore shift');
      setRestoreMessage(null);
    },
  });

  const columns: Column<any>[] = [
    {
      key: 'action',
      header: 'Event Type',
      render: (row) => {
        if (row.action === 'SHIFT_DELETED') {
          return (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '3px 8px',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'rgba(239, 68, 68, 0.15)',
                color: 'var(--color-danger)',
                fontWeight: 600,
                fontSize: '12px',
              }}
            >
              <Trash2 size={13} />
              Deleted Shift
            </span>
          );
        }
        if (row.action === 'SHIFT_ASSIGNMENT_REMOVED') {
          return (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '3px 8px',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--color-warning-bg)',
                color: 'var(--color-warning)',
                fontWeight: 600,
                fontSize: '12px',
              }}
            >
              <UserMinus size={13} />
              Removed Guard
            </span>
          );
        }
        return (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '3px 8px',
              borderRadius: 'var(--radius-sm)',
              backgroundColor: 'rgba(16, 185, 129, 0.15)',
              color: 'var(--color-success)',
              fontWeight: 600,
              fontSize: '12px',
            }}
          >
            <RotateCcw size={13} />
            Restored Shift
          </span>
        );
      },
    },
    {
      key: 'shift_name',
      header: 'Shift & Branch',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 700, color: 'var(--color-text)' }}>{row.shift_name}</div>
          <div style={{ fontSize: '12px', color: 'var(--color-text-dim)', marginTop: '2px' }}>
            {row.branch_name}
          </div>
        </div>
      ),
    },
    {
      key: 'time',
      header: 'Time Window',
      render: (row) => {
        const tz = extractBranchTimeZone(row);
        const label =
          row.start_time && row.end_time
            ? formatShiftRangeInZone(row.start_time, row.end_time, tz, row.created_at)
            : row.time;
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Clock size={13} style={{ color: 'var(--color-primary)' }} />
            <span style={{ fontFamily: 'monospace', fontWeight: 600, fontSize: '12px' }}>
              {label}
            </span>
          </div>
        );
      },
    },
    {
      key: 'employee_name',
      header: 'Assigned / Affected Guard',
      render: (row) => (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <User size={13} style={{ color: 'var(--color-text-dim)' }} />
            <span style={{ fontWeight: 600, fontSize: '13px', color: 'var(--color-text)' }}>
              {row.employee_name}
            </span>
          </div>
          {row.scope && (
            <div
              style={{
                fontSize: '11px',
                color: 'var(--color-text-muted)',
                marginTop: '2px',
                fontStyle: 'italic',
              }}
            >
              {row.scope === 'single_day'
                ? `Only ${row.target_date}`
                : `From ${row.target_date} onwards`}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'performed_by',
      header: 'Performed By',
      render: (row) => (
        <span style={{ fontSize: '13px', color: 'var(--color-text)' }}>
          {row.performed_by}
        </span>
      ),
    },
    {
      key: 'created_at',
      header: 'When (Branch Time)',
      render: (row) => {
        const tz = extractBranchTimeZone(row);
        const formatted = formatDateTimeInZone(row.created_at, tz);
        return (
          <span
            style={{ fontSize: '12px', color: 'var(--color-text-muted)', fontFamily: 'monospace' }}
            title={formatUtcTooltip(row.created_at)}
          >
            {formatted}
          </span>
        );
      },
    },
    {
      key: 'reason',
      header: 'Reason',
      render: (row) => (
        <span
          style={{
            fontSize: '12px',
            color: row.reason && row.reason !== '—' ? 'var(--color-text)' : 'var(--color-text-dim)',
            fontStyle: row.reason && row.reason !== '—' ? 'normal' : 'italic',
            maxWidth: '180px',
            display: 'inline-block',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
          title={row.reason || ''}
        >
          {row.reason}
        </span>
      ),
    },
    {
      key: 'restore_action',
      header: 'Action',
      align: 'right',
      render: (row) => {
        if (row.action === 'SHIFT_DELETED') {
          if (row.is_shift_deleted) {
            return (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<RotateCcw size={13} />}
                onClick={() => restoreMutation.mutate(row.shift_id)}
                isLoading={restoreMutation.isPending && (restoreMutation.variables === row.shift_id)}
                style={{
                  color: 'var(--color-success)',
                  borderColor: 'rgba(16, 185, 129, 0.4)',
                }}
              >
                Restore
              </Button>
            );
          } else {
            return (
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  color: 'var(--color-success)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <CheckCircle2 size={13} />
                Restored
              </span>
            );
          }
        }
        return <span style={{ color: 'var(--color-text-dim)', fontSize: '12px' }}>—</span>;
      },
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <ErrorBanner message={error ? (error as any).message : null} />

      {restoreMessage && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'rgba(16, 185, 129, 0.15)',
            border: '1px solid var(--color-success)',
            color: 'var(--color-success)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontSize: '14px',
            fontWeight: 600,
          }}
        >
          <CheckCircle2 size={16} />
          {restoreMessage}
        </div>
      )}

      {restoreError && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'rgba(239, 68, 68, 0.15)',
            border: '1px solid var(--color-danger)',
            color: 'var(--color-danger)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontSize: '14px',
          }}
        >
          <AlertTriangle size={16} />
          {restoreError}
        </div>
      )}

      {/* Header */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<ArrowLeft size={14} />}
              onClick={() => navigate('/shifts')}
            >
              Back to Rota
            </Button>
          </div>
          <h1 style={{ fontSize: '24px', fontWeight: 800, margin: '0 0 4px 0' }}>
            Shift History & Removal Log
          </h1>
          <p style={{ color: 'var(--color-text-muted)', margin: 0, fontSize: '14px' }}>
            Auditable, immutable archive of deleted shifts and removed guard assignments.
          </p>
          <p style={{ color: 'var(--color-text-dim)', margin: '4px 0 0 0', fontSize: '12px' }}>
            {shiftHistoryTzNote}
          </p>
        </div>

        <Button
          variant="secondary"
          leftIcon={<CalendarDays size={16} />}
          onClick={() => navigate('/shifts')}
        >
          View Shift Rota
        </Button>
      </div>

      {/* Filter / Search Bar */}
      <Card>
        <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ flex: 2, minWidth: '220px' }}>
            <Input
              placeholder="Search by shift, branch, guard, or reason..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div style={{ flex: 1, minWidth: '180px' }}>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as any)}
              style={{
                width: '100%',
                height: '40px',
                backgroundColor: 'var(--color-bg-darker)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--color-text)',
                padding: '0 12px',
                fontSize: '14px',
              }}
            >
              <option value="all">All Events</option>
              <option value="shift_deleted">Deleted Shifts</option>
              <option value="assignment_removed">Removed Guards</option>
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              style={{
                height: '40px',
                backgroundColor: 'var(--color-bg-darker)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--color-text)',
                padding: '0 12px',
                fontSize: '14px',
              }}
              title="Filter by specific date"
            />
            {dateFilter && (
              <Button size="sm" variant="ghost" onClick={() => setDateFilter('')}>
                Clear
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* History Table */}
      <Card>
        <Table
          columns={columns}
          data={historyItems}
          keyExtractor={(item) => item.id}
          isLoading={isLoading}
          emptyMessage="No shift history or removal logs found."
        />
      </Card>
    </div>
  );
};
