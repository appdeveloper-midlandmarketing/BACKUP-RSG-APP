import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { api } from '../../../api/client';
import { Card } from '../../../components/common/Card';
import { Button } from '../../../components/common/Button';
import { ErrorBanner } from '../../../components/common/ErrorBanner';
import { Lock, PoundSterling, RefreshCw, Settings, Users } from 'lucide-react';
import { payrollApi } from '../api';
import { SettingsTab } from '../components/SettingsTab';
import { RateCardsTab } from '../components/RateCardsTab';
import type {
  BranchRateOverride,
  EmployeeRateSummary,
  PayrollSettings,
  UpdatePayrollSettingsPayload,
} from '../types';

export const RatesAndRulesPage: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [activeTab, setActiveTab] = useState<'settings' | 'rates'>('settings');
  const [settings, setSettings] = useState<PayrollSettings | null>(null);
  const [employees, setEmployees] = useState<EmployeeRateSummary[]>([]);
  const [branchRates, setBranchRates] = useState<BranchRateOverride[]>([]);
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [asOf, setAsOf] = useState<string>(new Date().toISOString().slice(0, 10));
  const [missingRateCount, setMissingRateCount] = useState<number>(0);

  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [missingOnly, setMissingOnly] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    const s = await payrollApi.getSettings();
    setSettings(s);
    return s;
  }, []);

  const loadRates = useCallback(async () => {
    const [ratesRes, brRes] = await Promise.all([
      payrollApi.listRates({
        search: search.trim() || undefined,
        branch_id: branchFilter || undefined,
        missing_rate_only: missingOnly,
      }),
      payrollApi.listBranchRates({
        branch_id: branchFilter || undefined,
      }),
    ]);
    setEmployees(ratesRes.employees || []);
    setAsOf(ratesRes.as_of);
    setMissingRateCount(ratesRes.missing_rate_count || 0);
    setBranchRates(brRes.branch_rates || []);
  }, [search, branchFilter, missingOnly]);

  const loadAll = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const [branchList] = await Promise.all([
        api.getBranches().catch(() => []),
        loadSettings(),
        loadRates(),
      ]);
      if (Array.isArray(branchList)) {
        setBranches(branchList);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load payroll rates and rules.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, loadSettings, loadRates]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveSettings = async (payload: UpdatePayrollSettingsPayload) => {
    const updated = await payrollApi.updateSettings(payload);
    setSettings(updated);
  };

  if (!isAdmin) {
    return (
      <div style={{ maxWidth: '580px', margin: '48px auto' }}>
        <Card>
          <div style={{ textAlign: 'center', padding: '24px 12px' }}>
            <div
              style={{
                width: '56px',
                height: '56px',
                borderRadius: 'var(--radius-full)',
                backgroundColor: 'var(--color-danger-bg)',
                color: 'var(--color-danger)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: '16px',
              }}
            >
              <Lock size={28} />
            </div>
            <h2 style={{ fontSize: '20px', fontWeight: 700, color: 'var(--color-text)', marginBottom: '8px' }}>
              Administrator Access Only
            </h2>
            <p style={{ fontSize: '14px', color: 'var(--color-text-muted)', margin: 0 }}>
              Payroll rates, premiums, and rules are restricted to the <strong>admin</strong> role.
              Your account ({user?.role || 'unknown'}) does not have permission to view or edit payroll data.
            </p>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Page Header */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: 'var(--radius-lg)',
              backgroundColor: 'var(--color-primary-muted)',
              border: '1px solid var(--color-primary-border)',
              color: 'var(--color-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <PoundSterling size={22} />
          </div>
          <div>
            <h1 style={{ fontSize: '24px', fontWeight: 800, color: 'var(--color-text)', margin: 0 }}>
              Payroll — Rates & Rules
            </h1>
            <p style={{ fontSize: '13px', color: 'var(--color-text-muted)', margin: '2px 0 0' }}>
              Configure pay periods, overtime defaults, night/weekend/bank holiday premiums, leave pay, and employee rate cards.
            </p>
          </div>
        </div>

        <Button
          variant="secondary"
          size="sm"
          leftIcon={<RefreshCw size={15} />}
          onClick={loadAll}
          isLoading={loading}
        >
          Refresh
        </Button>
      </div>

      {error && <ErrorBanner message={error} />}

      {/* Tab Switcher */}
      <div
        style={{
          display: 'flex',
          gap: '8px',
          borderBottom: '1px solid var(--color-border)',
          paddingBottom: '12px',
        }}
      >
        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '9px 18px',
            borderRadius: 'var(--radius-md)',
            fontSize: '14px',
            fontWeight: 600,
            backgroundColor: activeTab === 'settings' ? 'var(--color-primary)' : 'var(--color-surface)',
            color: activeTab === 'settings' ? 'var(--color-text-on-primary)' : 'var(--color-text-muted)',
            border: `1px solid ${activeTab === 'settings' ? 'var(--color-primary)' : 'var(--color-border)'}`,
            transition: 'all var(--transition-fast)',
          }}
        >
          <Settings size={16} />
          Settings & Rules
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('rates')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '9px 18px',
            borderRadius: 'var(--radius-md)',
            fontSize: '14px',
            fontWeight: 600,
            backgroundColor: activeTab === 'rates' ? 'var(--color-primary)' : 'var(--color-surface)',
            color: activeTab === 'rates' ? 'var(--color-text-on-primary)' : 'var(--color-text-muted)',
            border: `1px solid ${activeTab === 'rates' ? 'var(--color-primary)' : 'var(--color-border)'}`,
            transition: 'all var(--transition-fast)',
          }}
        >
          <Users size={16} />
          Rate Cards
          {missingRateCount > 0 && (
            <span
              style={{
                padding: '1px 7px',
                borderRadius: 'var(--radius-full)',
                fontSize: '11px',
                fontWeight: 700,
                backgroundColor:
                  activeTab === 'rates' ? 'rgba(255, 255, 255, 0.25)' : 'var(--color-warning-bg)',
                color: activeTab === 'rates' ? 'var(--color-text-on-primary)' : 'var(--color-warning)',
              }}
            >
              {missingRateCount} missing
            </span>
          )}
        </button>
      </div>

      {/* Tab Body */}
      {activeTab === 'settings' ? (
        <SettingsTab settings={settings} loading={loading} onSave={handleSaveSettings} />
      ) : (
        <RateCardsTab
          employees={employees}
          branchRates={branchRates}
          branches={branches}
          settings={settings}
          asOf={asOf}
          missingRateCount={missingRateCount}
          loading={loading}
          search={search}
          branchFilter={branchFilter}
          missingOnly={missingOnly}
          onSearchChange={setSearch}
          onBranchFilterChange={setBranchFilter}
          onMissingOnlyChange={setMissingOnly}
          onRefresh={loadRates}
        />
      )}
    </div>
  );
};
