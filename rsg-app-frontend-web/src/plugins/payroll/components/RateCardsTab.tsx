import React, { useState } from 'react';
import { Card } from '../../../components/common/Card';
import { Button } from '../../../components/common/Button';
import { Input } from '../../../components/common/Input';
import { Modal } from '../../../components/common/Modal';
import { Table, type Column } from '../../../components/common/Table';
import {
  AlertTriangle,
  Building2,
  Edit3,
  History,
  Plus,
  Search,
} from 'lucide-react';
import {
  createRequestId,
  formatPence,
  payrollApi,
  penceToPoundsInput,
  poundsStringToPence,
} from '../api';
import type {
  BranchOption,
  BranchRateOverride,
  EmployeeRateHistoryResponse,
  EmployeeRateSummary,
  PayrollSettings,
  RateType,
} from '../types';

interface RateCardsTabProps {
  employees: EmployeeRateSummary[];
  branchRates: BranchRateOverride[];
  branches: BranchOption[];
  branchesLoading: boolean;
  branchesError: string | null;
  settings: PayrollSettings | null;
  asOf: string;
  missingRateCount: number;
  loading: boolean;
  search: string;
  branchFilter: string;
  missingOnly: boolean;
  onSearchChange: (v: string) => void;
  onBranchFilterChange: (v: string) => void;
  onMissingOnlyChange: (v: boolean) => void;
  onRetryBranches: () => void;
  onRefresh: () => Promise<void>;
}

const selectStyle: React.CSSProperties = {
  width: '100%',
  height: '40px',
  backgroundColor: 'var(--color-input-bg, var(--color-bg-darker))',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  color: 'var(--color-text)',
  padding: '0 12px',
  fontSize: '14px',
  outline: 'none',
};

const labelStyle: React.CSSProperties = {
  fontSize: '13px',
  fontWeight: 600,
  color: 'var(--color-text-muted)',
  marginBottom: '6px',
  display: 'block',
};

const getTodayLocal = () => new Date().toISOString().slice(0, 10);

export const RateCardsTab: React.FC<RateCardsTabProps> = ({
  employees,
  branchRates,
  branches,
  branchesLoading,
  branchesError,
  settings,
  asOf,
  missingRateCount,
  loading,
  search,
  branchFilter,
  missingOnly,
  onSearchChange,
  onBranchFilterChange,
  onMissingOnlyChange,
  onRetryBranches,
  onRefresh,
}) => {
  const currency = settings?.currency || 'GBP';

  // Edit employee rate modal
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [selectedEmp, setSelectedEmp] = useState<EmployeeRateSummary | null>(null);
  const [hourlyPounds, setHourlyPounds] = useState('');
  const [otMode, setOtMode] = useState<'default' | 'fixed' | 'multiplier'>('default');
  const [otPounds, setOtPounds] = useState('');
  const [otMultiplier, setOtMultiplier] = useState('1.5');
  const [effectiveFrom, setEffectiveFrom] = useState(getTodayLocal());
  const [effectiveTo, setEffectiveTo] = useState('');
  const [reason, setReason] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);

  // History modal
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyData, setHistoryData] = useState<EmployeeRateHistoryResponse | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);

  // Branch override modal
  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [brBranchId, setBrBranchId] = useState('');
  const [brUserId, setBrUserId] = useState('');
  const [brHourlyPounds, setBrHourlyPounds] = useState('');
  const [brOtMode, setBrOtMode] = useState<'none' | 'fixed' | 'multiplier'>('none');
  const [brOtPounds, setBrOtPounds] = useState('');
  const [brOtMultiplier, setBrOtMultiplier] = useState('1.5');
  const [brEffectiveFrom, setBrEffectiveFrom] = useState(getTodayLocal());
  const [brEffectiveTo, setBrEffectiveTo] = useState('');
  const [brReason, setBrReason] = useState('');
  const [brError, setBrError] = useState<string | null>(null);
  const [brSubmitting, setBrSubmitting] = useState(false);

  const openEditModal = (emp: EmployeeRateSummary) => {
    setSelectedEmp(emp);
    setHourlyPounds(
      emp.current_rate ? penceToPoundsInput(emp.current_rate.hourly_rate_pence) : ''
    );
    if (emp.current_rate?.overtime_type === 'fixed') {
      setOtMode('fixed');
      setOtPounds(penceToPoundsInput(emp.current_rate.overtime_rate_pence));
      setOtMultiplier('1.5');
    } else if (emp.current_rate?.overtime_type === 'multiplier') {
      setOtMode('multiplier');
      setOtMultiplier(String(emp.current_rate.overtime_multiplier ?? 1.5));
      setOtPounds('');
    } else {
      setOtMode('default');
      setOtPounds('');
      setOtMultiplier('1.5');
    }
    setEffectiveFrom(asOf || getTodayLocal());
    setEffectiveTo('');
    setReason('');
    setEditError(null);
    setEditModalOpen(true);
  };

  const handleSaveEmployeeRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmp) return;
    setEditError(null);

    const hourlyPence = poundsStringToPence(hourlyPounds);
    if (hourlyPence === null || hourlyPence <= 0) {
      setEditError('Please enter a valid hourly rate in pounds (e.g. 12.50), greater than 0.');
      return;
    }

    let overtimeType: RateType | null = null;
    let overtimeRatePence: number | null = null;
    let overtimeMult: number | null = null;

    if (otMode === 'fixed') {
      const p = poundsStringToPence(otPounds);
      if (p === null || p <= 0) {
        setEditError('Please enter a valid fixed overtime hourly rate in pounds (e.g. 18.00).');
        return;
      }
      overtimeType = 'fixed';
      overtimeRatePence = p;
    } else if (otMode === 'multiplier') {
      const m = Number(otMultiplier);
      if (Number.isNaN(m) || m <= 0 || m > 10) {
        setEditError('Please enter a valid overtime multiplier between 0.01 and 10.');
        return;
      }
      overtimeType = 'multiplier';
      overtimeMult = Number(m.toFixed(3));
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) {
      setEditError('Please select a valid effective-from date.');
      return;
    }
    if (effectiveTo && effectiveTo < effectiveFrom) {
      setEditError('Effective-to date cannot be earlier than effective-from date.');
      return;
    }
    if (reason.trim().length < 2) {
      setEditError('A reason is required for every rate change (at least 2 characters).');
      return;
    }

    setEditSubmitting(true);
    try {
      await payrollApi.createEmployeeRate({
        request_id: createRequestId('emp-rate'),
        user_id: selectedEmp.user_id,
        hourly_rate_pence: hourlyPence,
        overtime_type: overtimeType,
        overtime_rate_pence: overtimeRatePence,
        overtime_multiplier: overtimeMult,
        effective_from: effectiveFrom,
        effective_to: effectiveTo || null,
        reason: reason.trim(),
      });
      setEditModalOpen(false);
      await onRefresh();
    } catch (err: any) {
      setEditError(err?.message || 'Failed to save employee rate card.');
    } finally {
      setEditSubmitting(false);
    }
  };

  const openHistoryModal = async (emp: EmployeeRateSummary) => {
    setSelectedEmp(emp);
    setHistoryData(null);
    setHistoryError(null);
    setHistoryLoading(true);
    setHistoryModalOpen(true);
    try {
      const res = await payrollApi.getEmployeeHistory(emp.user_id, asOf);
      setHistoryData(res);
    } catch (err: any) {
      setHistoryError(err?.message || 'Failed to load rate history.');
    } finally {
      setHistoryLoading(false);
    }
  };

  const openBranchModal = () => {
    setBrBranchId(branches[0]?.id || '');
    setBrUserId('');
    setBrHourlyPounds('');
    setBrOtMode('none');
    setBrOtPounds('');
    setBrOtMultiplier('1.5');
    setBrEffectiveFrom(asOf || getTodayLocal());
    setBrEffectiveTo('');
    setBrReason('');
    setBrError(null);
    setBranchModalOpen(true);
  };

  const handleSaveBranchOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    setBrError(null);

    if (!brBranchId) {
      setBrError('Please select a branch.');
      return;
    }

    let hourlyPence: number | null = null;
    if (brHourlyPounds.trim()) {
      const p = poundsStringToPence(brHourlyPounds);
      if (p === null || p <= 0) {
        setBrError('Please enter a valid hourly rate in pounds (e.g. 14.00) or leave blank.');
        return;
      }
      hourlyPence = p;
    }

    let overtimeType: RateType | null = null;
    let overtimeRatePence: number | null = null;
    let overtimeMult: number | null = null;

    if (brOtMode === 'fixed') {
      const p = poundsStringToPence(brOtPounds);
      if (p === null || p <= 0) {
        setBrError('Please enter a valid fixed overtime rate in pounds.');
        return;
      }
      overtimeType = 'fixed';
      overtimeRatePence = p;
    } else if (brOtMode === 'multiplier') {
      const m = Number(brOtMultiplier);
      if (Number.isNaN(m) || m <= 0 || m > 10) {
        setBrError('Please enter a valid overtime multiplier between 0.01 and 10.');
        return;
      }
      overtimeType = 'multiplier';
      overtimeMult = Number(m.toFixed(3));
    }

    if (hourlyPence === null && overtimeType === null) {
      setBrError('Enter an hourly rate override, an overtime override, or both.');
      return;
    }
    if (hourlyPence !== null && !brUserId) {
      setBrError('An hourly rate branch override must target a specific employee (per Section 5 rules).');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(brEffectiveFrom)) {
      setBrError('Please select a valid effective-from date.');
      return;
    }
    if (brEffectiveTo && brEffectiveTo < brEffectiveFrom) {
      setBrError('Effective-to date cannot be earlier than effective-from date.');
      return;
    }
    if (brReason.trim().length < 2) {
      setBrError('A reason is required (at least 2 characters).');
      return;
    }

    setBrSubmitting(true);
    try {
      await payrollApi.createBranchRate({
        request_id: createRequestId('branch-rate'),
        branch_id: brBranchId,
        user_id: brUserId || null,
        hourly_rate_pence: hourlyPence,
        overtime_type: overtimeType,
        overtime_rate_pence: overtimeRatePence,
        overtime_multiplier: overtimeMult,
        effective_from: brEffectiveFrom,
        effective_to: brEffectiveTo || null,
        reason: brReason.trim(),
      });
      setBranchModalOpen(false);
      await onRefresh();
    } catch (err: any) {
      setBrError(err?.message || 'Failed to create branch rate override.');
    } finally {
      setBrSubmitting(false);
    }
  };

  const renderOvertimeDisplay = (emp: EmployeeRateSummary) => {
    const rate = emp.current_rate;
    if (rate?.overtime_type === 'fixed' && rate.overtime_rate_pence !== null) {
      return (
        <div>
          <div style={{ fontWeight: 600 }}>{formatPence(rate.overtime_rate_pence, currency)} / hr</div>
          <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>Employee fixed override</div>
        </div>
      );
    }
    if (rate?.overtime_type === 'multiplier' && rate.overtime_multiplier !== null) {
      const computedPence = Math.round(
        (rate.hourly_rate_pence * Math.round(rate.overtime_multiplier * 1000)) / 1000
      );
      return (
        <div>
          <div style={{ fontWeight: 600 }}>
            {rate.overtime_multiplier}x ({formatPence(computedPence, currency)} / hr)
          </div>
          <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>Employee multiplier override</div>
        </div>
      );
    }

    if (settings) {
      const def = settings.default_overtime;
      if (def.type === 'fixed' && def.rate_pence !== null) {
        return (
          <div>
            <div style={{ color: 'var(--color-text-muted)' }}>{formatPence(def.rate_pence, currency)} / hr</div>
            <div style={{ fontSize: '11px', color: 'var(--color-text-dim)' }}>Global default (fixed)</div>
          </div>
        );
      }
      if (def.type === 'multiplier' && def.multiplier !== null) {
        const computed =
          rate &&
          Math.round((rate.hourly_rate_pence * Math.round(def.multiplier * 1000)) / 1000);
        return (
          <div>
            <div style={{ color: 'var(--color-text-muted)' }}>
              {def.multiplier}x{computed ? ` (${formatPence(computed, currency)})` : ''}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--color-text-dim)' }}>Global default</div>
          </div>
        );
      }
    }
    return <span style={{ color: 'var(--color-text-dim)' }}>—</span>;
  };

  const columns: Column<EmployeeRateSummary>[] = [
    {
      key: 'name',
      header: 'Employee',
      render: (emp) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {!emp.has_rate && (
            <span
              title="No active pay rate configured"
              aria-label="No pay rate warning"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '28px',
                height: '28px',
                borderRadius: 'var(--radius-full)',
                backgroundColor: 'var(--color-warning-bg)',
                color: 'var(--color-warning)',
                flexShrink: 0,
              }}
            >
              <AlertTriangle size={15} />
            </span>
          )}
          <div>
            <div style={{ fontWeight: 600, color: 'var(--color-text)' }}>{emp.name}</div>
            <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
              {emp.position || emp.role} • {emp.email}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'branch_name',
      header: 'Branch',
      render: (emp) => {
        const activeBranches = emp.current_branches || [];
        if (activeBranches.length === 0) {
          return <span style={{ color: 'var(--color-text-dim)' }}>-</span>;
        }
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {activeBranches.map((b) => (
              <span key={b.id} style={{ color: 'var(--color-text-muted)', fontSize: '13px' }}>
                {b.client_name ? `${b.name} (${b.client_name})` : b.name}
              </span>
            ))}
          </div>
        );
      },
    },
    {
      key: 'hourly_rate',
      header: 'Current Hourly Rate',
      render: (emp) =>
        emp.current_rate ? (
          <div>
            <div style={{ fontWeight: 700, fontSize: '15px', color: 'var(--color-text)' }}>
              {formatPence(emp.current_rate.hourly_rate_pence, currency)} / hr
            </div>
            <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
              Since {emp.current_rate.effective_from}
            </div>
            {emp.upcoming_rate && (
              <div style={{ fontSize: '11px', color: 'var(--color-info)', marginTop: '2px' }}>
                Next: {formatPence(emp.upcoming_rate.hourly_rate_pence, currency)} on{' '}
                {emp.upcoming_rate.effective_from}
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span className="badge badge-warning">
              <AlertTriangle size={12} />
              No pay rate
            </span>
          </div>
        ),
    },
    {
      key: 'overtime_rate',
      header: 'Overtime Rate',
      render: (emp) => renderOvertimeDisplay(emp),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (emp) => (
        <div style={{ display: 'inline-flex', gap: '8px' }}>
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<Edit3 size={14} />}
            onClick={() => openEditModal(emp)}
          >
            {emp.current_rate ? 'Edit Rate' : 'Set Rate'}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            leftIcon={<History size={14} />}
            onClick={() => openHistoryModal(emp)}
          >
            History ({emp.history_count})
          </Button>
        </div>
      ),
    },
  ];

  const branchColumns: Column<BranchRateOverride>[] = [
    {
      key: 'branch_name',
      header: 'Branch',
      render: (br) => {
        const display = br.branch_client_name
          ? `${br.branch_name || br.branch_id} (${br.branch_client_name})`
          : br.branch_name || br.branch_id;
        return <span style={{ fontWeight: 600 }}>{display}</span>;
      },
    },
    {
      key: 'scope',
      header: 'Applies To',
      render: (br) =>
        br.user_id ? (
          <span>{br.user_name || br.user_id} (Employee + Branch)</span>
        ) : (
          <span className="badge badge-info">All Branch Shifts</span>
        ),
    },
    {
      key: 'hourly_rate_pence',
      header: 'Hourly Override',
      render: (br) =>
        br.hourly_rate_pence !== null ? (
          <span style={{ fontWeight: 600 }}>{formatPence(br.hourly_rate_pence, currency)} / hr</span>
        ) : (
          <span style={{ color: 'var(--color-text-dim)' }}>—</span>
        ),
    },
    {
      key: 'overtime',
      header: 'Overtime Override',
      render: (br) =>
        br.overtime_type === 'fixed' && br.overtime_rate_pence !== null ? (
          <span>{formatPence(br.overtime_rate_pence, currency)} / hr</span>
        ) : br.overtime_type === 'multiplier' && br.overtime_multiplier !== null ? (
          <span>{br.overtime_multiplier}x</span>
        ) : (
          <span style={{ color: 'var(--color-text-dim)' }}>—</span>
        ),
    },
    {
      key: 'effective',
      header: 'Effective Window',
      render: (br) => (
        <div>
          <div style={{ fontSize: '13px' }}>
            {br.effective_from} → {br.computed_effective_to || 'Ongoing'}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>{br.reason}</div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (br) => (
        <span
          className={`badge ${
            br.status === 'active'
              ? 'badge-success'
              : br.status === 'upcoming'
              ? 'badge-info'
              : 'badge-neutral'
          }`}
        >
          {br.status || 'active'}
        </span>
      ),
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Warning banner when employees lack a pay rate */}
      {missingRateCount > 0 && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-warning-bg)',
            border: '1px solid var(--color-warning)',
            color: 'var(--color-warning)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px', fontWeight: 600 }}>
            <AlertTriangle size={18} />
            <span>
              {missingRateCount} {missingRateCount === 1 ? 'employee has' : 'employees have'} no active
              pay rate as of {asOf}. Shifts without a rate will trigger a "No pay rate" exception.
            </span>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onMissingOnlyChange(!missingOnly)}
          >
            {missingOnly ? 'Show All Employees' : 'Filter Missing Rates'}
          </Button>
        </div>
      )}

      {/* Filter Bar */}
      <Card>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '12px',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', flex: 1, minWidth: '260px' }}>
            <div style={{ flex: 1, minWidth: '200px', maxWidth: '320px' }}>
              <Input
                placeholder="Search employee name, email, role..."
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                leftIcon={<Search size={16} />}
              />
            </div>

            <div style={{ minWidth: '220px' }}>
              <select
                aria-label="Filter by branch"
                value={branchFilter}
                disabled={branchesLoading || Boolean(branchesError)}
                onChange={(e) => onBranchFilterChange(e.target.value)}
                style={{
                  ...selectStyle,
                  opacity: branchesLoading || branchesError ? 0.7 : 1,
                }}
              >
                {branchesLoading ? (
                  <option value="">Loading branches...</option>
                ) : branchesError ? (
                  <option value="">Failed to load branches</option>
                ) : branches.length === 0 ? (
                  <>
                    <option value="">All Branches</option>
                    <option value="__empty" disabled>
                      No branches available
                    </option>
                  </>
                ) : (
                  <>
                    <option value="">All Branches</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label}
                      </option>
                    ))}
                  </>
                )}
              </select>
            </div>

            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '0 12px',
                height: '40px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                backgroundColor: 'var(--color-bg-darker)',
                fontSize: '13px',
                color: 'var(--color-text)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={missingOnly}
                onChange={(e) => onMissingOnlyChange(e.target.checked)}
                style={{ accentColor: 'var(--color-primary)' }}
              />
              Missing rate only
            </label>
          </div>

          <Button
            variant="secondary"
            leftIcon={<Building2 size={16} />}
            onClick={openBranchModal}
          >
            Add Branch Override
          </Button>
        </div>

        {branchesError && (
          <div
            style={{
              marginTop: '12px',
              padding: '10px 14px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-danger-bg)',
              border: '1px solid var(--color-danger)',
              color: 'var(--color-danger)',
              fontSize: '13px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <span>Failed to load branches: {branchesError}</span>
            <Button size="sm" variant="secondary" onClick={onRetryBranches}>
              Retry
            </Button>
          </div>
        )}

        {!branchesLoading && !branchesError && branches.length === 0 && (
          <div
            style={{
              marginTop: '12px',
              fontSize: '12px',
              color: 'var(--color-text-muted)',
            }}
          >
            No branches found. Create branches under Clients &gt; Branches to filter or configure branch overrides.
          </div>
        )}
      </Card>

      {/* Employee Rate Cards Table */}
      <Table
        columns={columns}
        data={employees}
        keyExtractor={(emp) => emp.user_id}
        isLoading={loading}
        emptyMessage="No employees match the current filters."
      />

      {/* Optional Branch Rate Overrides Section */}
      <Card
        title="Branch Rate Overrides"
        subtitle="Optional per-branch overtime overrides or employee+branch hourly overrides. History is never overwritten."
        action={
          <Button size="sm" variant="primary" leftIcon={<Plus size={14} />} onClick={openBranchModal}>
            New Branch Override
          </Button>
        }
      >
        <Table
          columns={branchColumns}
          data={branchRates}
          keyExtractor={(br) => br.id}
          isLoading={loading}
          emptyMessage="No branch rate overrides configured."
        />
      </Card>

      {/* Edit / Set Employee Rate Modal */}
      <Modal
        isOpen={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        title={selectedEmp ? `Rate Card — ${selectedEmp.name}` : 'Edit Rate Card'}
        maxWidth="520px"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditModalOpen(false)} disabled={editSubmitting}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={handleSaveEmployeeRate}
              isLoading={editSubmitting}
            >
              Save New Rate Row
            </Button>
          </>
        }
      >
        <form onSubmit={handleSaveEmployeeRate} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-bg-darker)',
              border: '1px solid var(--color-border)',
              fontSize: '12px',
              color: 'var(--color-text-muted)',
            }}
          >
            Saving creates a new rate card row from the effective date. Past rate history is never overwritten.
          </div>

          {editError && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--color-danger-bg)',
                border: '1px solid var(--color-danger)',
                color: 'var(--color-danger)',
                fontSize: '13px',
              }}
            >
              {editError}
            </div>
          )}

          <Input
            label={`Hourly Rate (${currency} £ / hour) *`}
            type="number"
            step="0.01"
            min="0.01"
            placeholder="12.00"
            value={hourlyPounds}
            onChange={(e) => setHourlyPounds(e.target.value)}
            helperText={`Stored as ${poundsStringToPence(hourlyPounds) ?? '—'} pence`}
          />

          <div>
            <label style={labelStyle}>Overtime Rate Override (Optional)</label>
            <select
              value={otMode}
              onChange={(e) => setOtMode(e.target.value as 'default' | 'fixed' | 'multiplier')}
              style={selectStyle}
            >
              <option value="default">Use Branch / Global Default Overtime Rule</option>
              <option value="fixed">Fixed Overtime Rate (£ / hour)</option>
              <option value="multiplier">Multiplier of Hourly Rate (e.g. 1.5x)</option>
            </select>
          </div>

          {otMode === 'fixed' && (
            <Input
              label={`Fixed Overtime Rate (${currency} £ / hour) *`}
              type="number"
              step="0.01"
              min="0.01"
              placeholder="18.00"
              value={otPounds}
              onChange={(e) => setOtPounds(e.target.value)}
              helperText={`Stored as ${poundsStringToPence(otPounds) ?? '—'} pence`}
            />
          )}

          {otMode === 'multiplier' && (
            <Input
              label="Overtime Multiplier *"
              type="number"
              step="0.05"
              min="0.01"
              max="10"
              placeholder="1.5"
              value={otMultiplier}
              onChange={(e) => setOtMultiplier(e.target.value)}
            />
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <Input
              label="Effective From *"
              type="date"
              value={effectiveFrom}
              onChange={(e) => setEffectiveFrom(e.target.value)}
            />
            <Input
              label="Effective To (Optional)"
              type="date"
              value={effectiveTo}
              onChange={(e) => setEffectiveTo(e.target.value)}
            />
          </div>

          <Input
            label="Reason for Change *"
            placeholder="e.g. Annual pay review, SIA licence upgrade..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </form>
      </Modal>

      {/* Rate History Modal */}
      <Modal
        isOpen={historyModalOpen}
        onClose={() => setHistoryModalOpen(false)}
        title={selectedEmp ? `Rate History — ${selectedEmp.name}` : 'Rate History'}
        maxWidth="680px"
        footer={
          <Button variant="secondary" onClick={() => setHistoryModalOpen(false)}>
            Close
          </Button>
        }
      >
        {historyLoading ? (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
            Loading rate card history...
          </div>
        ) : historyError ? (
          <div style={{ color: 'var(--color-danger)', fontSize: '13px' }}>{historyError}</div>
        ) : historyData ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            <div>
              <h4 style={{ fontSize: '14px', fontWeight: 700, marginBottom: '10px', color: 'var(--color-text)' }}>
                Employee Rate Cards ({historyData.employee_rates.length})
              </h4>
              {historyData.employee_rates.length === 0 ? (
                <div style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
                  No rate cards recorded yet for this employee.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {historyData.employee_rates.map((r) => (
                    <div
                      key={r.id}
                      style={{
                        padding: '12px 14px',
                        borderRadius: 'var(--radius-md)',
                        backgroundColor: 'var(--color-bg-darker)',
                        border: '1px solid var(--color-border)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: '12px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                          <span style={{ fontSize: '15px', fontWeight: 700, color: 'var(--color-text)' }}>
                            {formatPence(r.hourly_rate_pence, currency)} / hr
                          </span>
                          <span
                            className={`badge ${
                              r.status === 'active'
                                ? 'badge-success'
                                : r.status === 'upcoming'
                                ? 'badge-info'
                                : 'badge-neutral'
                            }`}
                          >
                            {r.status}
                          </span>
                          {r.overtime_type === 'fixed' && r.overtime_rate_pence !== null && (
                            <span className="badge badge-neutral">
                              OT: {formatPence(r.overtime_rate_pence, currency)}/hr
                            </span>
                          )}
                          {r.overtime_type === 'multiplier' && r.overtime_multiplier !== null && (
                            <span className="badge badge-neutral">OT: {r.overtime_multiplier}x</span>
                          )}
                        </div>
                        <div style={{ fontSize: '12px', color: 'var(--color-text)' }}>{r.reason}</div>
                        <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', marginTop: '4px' }}>
                          Added by {r.created_by_name || 'Admin'} on {new Date(r.created_at).toLocaleString()}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', fontSize: '12px', color: 'var(--color-text-muted)' }}>
                        <div>
                          From: <strong style={{ color: 'var(--color-text)' }}>{r.effective_from}</strong>
                        </div>
                        <div>
                          To:{' '}
                          <strong style={{ color: 'var(--color-text)' }}>
                            {r.computed_effective_to || 'Ongoing'}
                          </strong>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {historyData.branch_overrides.length > 0 && (
              <div>
                <h4 style={{ fontSize: '14px', fontWeight: 700, marginBottom: '10px', color: 'var(--color-text)' }}>
                  Employee + Branch Overrides ({historyData.branch_overrides.length})
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {historyData.branch_overrides.map((b) => (
                    <div
                      key={b.id}
                      style={{
                        padding: '12px 14px',
                        borderRadius: 'var(--radius-md)',
                        backgroundColor: 'var(--color-bg-darker)',
                        border: '1px solid var(--color-border)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: '12px',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '13px', color: 'var(--color-text)' }}>
                          {b.branch_name || b.branch_id}{' '}
                          <span className="badge badge-info">{b.status}</span>
                        </div>
                        <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginTop: '2px' }}>
                          {b.hourly_rate_pence !== null
                            ? `Hourly: ${formatPence(b.hourly_rate_pence, currency)}/hr`
                            : 'Hourly: base rate'}
                          {b.overtime_type === 'fixed' && b.overtime_rate_pence !== null
                            ? ` • OT: ${formatPence(b.overtime_rate_pence, currency)}/hr`
                            : b.overtime_type === 'multiplier' && b.overtime_multiplier !== null
                            ? ` • OT: ${b.overtime_multiplier}x`
                            : ''}
                        </div>
                        <div style={{ fontSize: '12px', color: 'var(--color-text)', marginTop: '4px' }}>
                          {b.reason}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', fontSize: '12px', color: 'var(--color-text-muted)' }}>
                        <div>{b.effective_from}</div>
                        <div>→ {b.computed_effective_to || 'Ongoing'}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      {/* Add Branch Rate Override Modal */}
      <Modal
        isOpen={branchModalOpen}
        onClose={() => setBranchModalOpen(false)}
        title="Add Branch Rate Override"
        maxWidth="520px"
        footer={
          <>
            <Button variant="ghost" onClick={() => setBranchModalOpen(false)} disabled={brSubmitting}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleSaveBranchOverride} isLoading={brSubmitting}>
              Save Branch Override
            </Button>
          </>
        }
      >
        <form onSubmit={handleSaveBranchOverride} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {brError && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--color-danger-bg)',
                border: '1px solid var(--color-danger)',
                color: 'var(--color-danger)',
                fontSize: '13px',
              }}
            >
              {brError}
            </div>
          )}

          <div>
            <label style={labelStyle}>Branch *</label>
            {branchesError ? (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--color-danger-bg)',
                  border: '1px solid var(--color-danger)',
                  color: 'var(--color-danger)',
                  fontSize: '13px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                }}
              >
                <span>{branchesError}</span>
                <Button size="sm" variant="secondary" type="button" onClick={onRetryBranches}>
                  Retry
                </Button>
              </div>
            ) : (
              <select
                aria-label="Branch for override"
                value={brBranchId}
                disabled={branchesLoading || branches.length === 0}
                onChange={(e) => setBrBranchId(e.target.value)}
                style={{
                  ...selectStyle,
                  opacity: branchesLoading || branches.length === 0 ? 0.7 : 1,
                }}
              >
                {branchesLoading ? (
                  <option value="">Loading branches...</option>
                ) : branches.length === 0 ? (
                  <option value="">No branches available</option>
                ) : (
                  <>
                    <option value="">Select branch...</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label}
                      </option>
                    ))}
                  </>
                )}
              </select>
            )}
          </div>

          <div>
            <label style={labelStyle}>Employee (Optional — leave blank for branch-wide overtime override)</label>
            <select
              value={brUserId}
              onChange={(e) => setBrUserId(e.target.value)}
              style={selectStyle}
            >
              <option value="">All employees at this branch (overtime override only)</option>
              {employees.map((emp) => (
                <option key={emp.user_id} value={emp.user_id}>
                  {emp.name} ({emp.email})
                </option>
              ))}
            </select>
          </div>

          <Input
            label={`Hourly Rate Override (${currency} £ / hr, employee+branch only)`}
            type="number"
            step="0.01"
            min="0.01"
            disabled={!brUserId}
            placeholder={brUserId ? '14.00' : 'Select an employee above to override hourly rate'}
            value={brHourlyPounds}
            onChange={(e) => setBrHourlyPounds(e.target.value)}
          />

          <div>
            <label style={labelStyle}>Overtime Override</label>
            <select
              value={brOtMode}
              onChange={(e) => setBrOtMode(e.target.value as 'none' | 'fixed' | 'multiplier')}
              style={selectStyle}
            >
              <option value="none">No overtime override</option>
              <option value="fixed">Fixed hourly overtime (£/hr)</option>
              <option value="multiplier">Multiplier (x)</option>
            </select>
          </div>

          {brOtMode === 'fixed' && (
            <Input
              label={`Fixed Overtime Rate (${currency} £ / hr) *`}
              type="number"
              step="0.01"
              min="0.01"
              value={brOtPounds}
              onChange={(e) => setBrOtPounds(e.target.value)}
            />
          )}

          {brOtMode === 'multiplier' && (
            <Input
              label="Overtime Multiplier *"
              type="number"
              step="0.05"
              min="0.01"
              max="10"
              value={brOtMultiplier}
              onChange={(e) => setBrOtMultiplier(e.target.value)}
            />
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <Input
              label="Effective From *"
              type="date"
              value={brEffectiveFrom}
              onChange={(e) => setBrEffectiveFrom(e.target.value)}
            />
            <Input
              label="Effective To (Optional)"
              type="date"
              value={brEffectiveTo}
              onChange={(e) => setBrEffectiveTo(e.target.value)}
            />
          </div>

          <Input
            label="Reason *"
            placeholder="e.g. Client site rate uplift"
            value={brReason}
            onChange={(e) => setBrReason(e.target.value)}
          />
        </form>
      </Modal>
    </div>
  );
};
