import React, { useState } from 'react';
import { Button } from '../../../components/common/Button';
import { Modal } from '../../../components/common/Modal';
import { Search, Edit2, AlertCircle, CheckCircle } from 'lucide-react';
import type { LeaveBalance } from '../types';

interface BranchOption {
  id: string;
  name: string;
}

interface BalancesTabProps {
  balances: LeaveBalance[];
  loading: boolean;
  branches: BranchOption[];
  selectedBranchId: string;
  onBranchChange: (id: string) => void;
  year: number;
  onYearChange: (year: number) => void;
  search: string;
  onSearchChange: (search: string) => void;
  onUpdateBalance: (balanceId: string, entitlementDays: number) => Promise<void>;
  onRefresh: () => void;
}

export const BalancesTab: React.FC<BalancesTabProps> = ({
  balances,
  loading,
  branches,
  selectedBranchId,
  onBranchChange,
  year,
  onYearChange,
  search,
  onSearchChange,
  onUpdateBalance,
  onRefresh,
}) => {
  const [editingBalance, setEditingBalance] = useState<LeaveBalance | null>(null);
  const [entitlementDays, setEntitlementDays] = useState<number>(0);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenEdit = (b: LeaveBalance) => {
    setEditingBalance(b);
    setEntitlementDays(b.entitlement_days);
    setError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBalance) return;
    if (entitlementDays < 0 || entitlementDays > 365) {
      setError('Entitlement days must be between 0 and 365.');
      return;
    }

    setIsSaving(true);
    try {
      setError(null);
      await onUpdateBalance(editingBalance.id, entitlementDays);
      setEditingBalance(null);
      onRefresh();
    } catch (err: any) {
      setError(err.message || 'Failed to update entitlement');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div>
      {/* Filters Toolbar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '12px',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '16px',
          padding: '14px',
          backgroundColor: 'var(--color-surface)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--color-border)',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
          {/* Branch Filter */}
          <select
            value={selectedBranchId}
            onChange={(e) => onBranchChange(e.target.value)}
            style={{
              padding: '7px 12px',
              backgroundColor: 'var(--color-input-bg)',
              color: 'var(--color-text)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-sm)',
              fontSize: '13px',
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

          {/* Year Filter */}
          <select
            value={year}
            onChange={(e) => onYearChange(Number(e.target.value))}
            style={{
              padding: '7px 12px',
              backgroundColor: 'var(--color-input-bg)',
              color: 'var(--color-text)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-sm)',
              fontSize: '13px',
              outline: 'none',
            }}
          >
            <option value={2025}>2025</option>
            <option value={2026}>2026</option>
            <option value={2027}>2027</option>
          </select>

          {/* Search Guard */}
          <div style={{ position: 'relative' }}>
            <Search
              size={15}
              style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-dim)' }}
            />
            <input
              type="text"
              placeholder="Search guard name..."
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              style={{
                padding: '7px 12px 7px 32px',
                backgroundColor: 'var(--color-input-bg)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-sm)',
                fontSize: '13px',
                outline: 'none',
              }}
            />
          </div>
        </div>
      </div>

      {/* Balances Table */}
      <div
        style={{
          backgroundColor: 'var(--color-surface)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--color-border)',
          overflow: 'hidden',
        }}
      >
        {loading ? (
          <div style={{ padding: '40px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
            Loading employee balances...
          </div>
        ) : balances.length === 0 ? (
          <div style={{ padding: '50px 20px', textAlign: 'center' }}>
            <p style={{ color: 'var(--color-text-muted)', fontSize: '14px', margin: 0 }}>
              No leave balances found for {year}.
            </p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
              <thead>
                <tr
                  style={{
                    backgroundColor: 'rgba(0, 0, 0, 0.2)',
                    borderBottom: '1px solid var(--color-border)',
                    color: 'var(--color-text-muted)',
                    textTransform: 'uppercase',
                    fontSize: '11px',
                    letterSpacing: '0.5px',
                  }}
                >
                  <th style={{ padding: '12px 16px' }}>Employee</th>
                  <th style={{ padding: '12px 16px' }}>Branch</th>
                  <th style={{ padding: '12px 16px' }}>Leave Type</th>
                  <th style={{ padding: '12px 16px', textAlign: 'center' }}>Entitlement</th>
                  <th style={{ padding: '12px 16px', textAlign: 'center' }}>Used</th>
                  <th style={{ padding: '12px 16px', textAlign: 'center' }}>Pending</th>
                  <th style={{ padding: '12px 16px', textAlign: 'center' }}>Remaining</th>
                  <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {balances.map((b) => (
                  <tr
                    key={b.id}
                    style={{
                      borderBottom: '1px solid var(--color-border)',
                      transition: 'background-color 0.15s',
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--color-surface-hover)')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                  >
                    <td style={{ padding: '12px 16px' }}>
                      <strong style={{ color: 'var(--color-text)' }}>{b.user_name || 'Guard'}</strong>
                      <div style={{ fontSize: '11px', color: 'var(--color-text-dim)' }}>{b.user_email}</div>
                    </td>
                    <td style={{ padding: '12px 16px', color: 'var(--color-text-muted)' }}>
                      {b.branch_name || 'HQ / Unassigned'}
                    </td>
                    <td style={{ padding: '12px 16px' }}>
                      <span
                        style={{
                          fontWeight: 600,
                          padding: '2px 8px',
                          borderRadius: 'var(--radius-sm)',
                          backgroundColor: 'rgba(255, 255, 255, 0.06)',
                          fontSize: '12px',
                        }}
                      >
                        {b.leave_type_label || b.leave_type_name}
                      </span>
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'center', fontWeight: 700 }}>
                      {b.entitlement_days} d
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                      {b.used_days} d
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'center', color: '#fbbf24' }}>
                      {b.pending_days} d
                    </td>
                    <td
                      style={{
                        padding: '12px 16px',
                        textAlign: 'center',
                        fontWeight: 700,
                        color: b.remaining_days > 0 ? 'var(--color-success)' : 'var(--color-danger)',
                      }}
                    >
                      {b.remaining_days} d
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                      <Button variant="outline" size="sm" onClick={() => handleOpenEdit(b)}>
                        <Edit2 size={13} style={{ marginRight: '4px' }} />
                        Edit
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Balance Modal */}
      {editingBalance && (
        <Modal
          isOpen={!!editingBalance}
          onClose={() => setEditingBalance(null)}
          title={`Edit Leave Entitlement - ${editingBalance.user_name}`}
          maxWidth="450px"
        >
          <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {error && (
              <div
                style={{
                  padding: '10px 14px',
                  backgroundColor: 'var(--color-danger-bg)',
                  color: 'var(--color-danger)',
                  border: '1px solid var(--color-danger)',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '13px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <AlertCircle size={16} />
                <span>{error}</span>
              </div>
            )}

            <div>
              <span style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>Leave Type:</span>
              <div style={{ fontWeight: 600, marginTop: '2px' }}>
                {editingBalance.leave_type_label || editingBalance.leave_type_name} ({editingBalance.year})
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                Yearly Entitlement Days <span style={{ color: 'var(--color-primary)' }}>*</span>
              </label>
              <input
                type="number"
                min="0"
                max="365"
                step="0.5"
                value={entitlementDays}
                onChange={(e) => setEntitlementDays(Number(e.target.value))}
                required
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  backgroundColor: 'var(--color-input-bg)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  outline: 'none',
                  fontSize: '14px',
                }}
              />
              <span style={{ fontSize: '12px', color: 'var(--color-text-dim)', marginTop: '4px', display: 'block' }}>
                Currently used: {editingBalance.used_days}d | Pending: {editingBalance.pending_days}d
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
              <Button variant="outline" type="button" onClick={() => setEditingBalance(null)} disabled={isSaving}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" disabled={isSaving}>
                {isSaving ? 'Saving...' : 'Save Entitlement'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
