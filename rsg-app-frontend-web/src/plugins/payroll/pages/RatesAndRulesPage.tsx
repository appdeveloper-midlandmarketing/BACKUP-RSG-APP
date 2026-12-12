import React, { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../context/AuthContext';
import { Card } from '../../../components/common/Card';
import { Button } from '../../../components/common/Button';
import { ErrorBanner } from '../../../components/common/ErrorBanner';
import { AlertTriangle, ArrowLeft, Lock, PoundSterling, RefreshCw, Settings, Users } from 'lucide-react';
import { payrollApi } from '../api';
import { SettingsTab } from '../components/SettingsTab';
import { RateCardsTab } from '../components/RateCardsTab';
import type {
  BranchOption,
  BranchRateOverride,
  EmployeeRateSummary,
  PayrollSettings,
  UpdatePayrollSettingsPayload,
} from '../types';

export const RatesAndRulesPage: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const isSettingsView = location.hash === '#settings';

  const openSettingsView = () => {
    if (!isSettingsView) {
      navigate(`${location.pathname}${location.search}#settings`);
    }
  };

  const openRateCardsView = () => {
    if (isSettingsView) {
      navigate(`${location.pathname}${location.search}`);
    }
  };

  const [settings, setSettings] = useState<PayrollSettings | null>(null);
  const [employees, setEmployees] = useState<EmployeeRateSummary[]>([]);
  const [branchRates, setBranchRates] = useState<BranchRateOverride[]>([]);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(false);
  const [branchesError, setBranchesError] = useState<string | null>(null);
  const [asOf, setAsOf] = useState<string>(new Date().toISOString().slice(0, 10));
  const [missingRateCount, setMissingRateCount] = useState<number>(0);

  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [missingOnly, setMissingOnly] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadBranches = useCallback(async () => {
    if (!isAdmin) return;
    setBranchesLoading(true);
    setBranchesError(null);
    try {
      const list = await payrollApi.listAllBranches();
      setBranches(list);
    } catch (err: any) {
      setBranches([]);
      setBranchesError(err?.message || 'Failed to load branches.');
    } finally {
      setBranchesLoading(false);
    }
  }, [isAdmin]);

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
    queryClient.invalidateQueries({ queryKey: ['payrollLive'] });
  }, [search, branchFilter, missingOnly, queryClient]);

  const loadAll = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      await Promise.all([loadBranches(), loadSettings(), loadRates()]);
    } catch (err: any) {
      setError(err?.message || 'Failed to load payroll rates and rules.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, loadBranches, loadSettings, loadRates]);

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

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            flexShrink: 0,
          }}
        >
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw size={15} />}
            onClick={loadAll}
            isLoading={loading}
          >
            Refresh
          </Button>

          <button
            type="button"
            onClick={openSettingsView}
            title="Payroll settings"
            aria-label="Payroll settings"
            aria-pressed={isSettingsView}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '36px',
              height: '36px',
              borderRadius: 'var(--radius-md)',
              border: `1px solid ${isSettingsView ? 'var(--color-primary)' : 'var(--color-border)'}`,
              backgroundColor: isSettingsView ? 'var(--color-primary)' : 'var(--color-surface)',
              color: isSettingsView ? 'var(--color-text-on-primary)' : 'var(--color-text)',
              boxShadow: isSettingsView ? 'var(--shadow-sm)' : 'none',
              cursor: 'pointer',
              transition: 'all var(--transition-fast)',
              flexShrink: 0,
            }}
          >
            <Settings size={17} />
          </button>
        </div>
      </div>

      {error && <ErrorBanner message={error} />}

      {isSettingsView ? (
        <>
          {/* Settings View Top Bar */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              paddingBottom: '12px',
              borderBottom: '1px solid var(--color-border)',
            }}
          >
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<ArrowLeft size={15} />}
              onClick={openRateCardsView}
            >
              Back to Rate Cards
            </Button>
            <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-muted)' }}>
              Payroll Settings &amp; Rules
            </span>
          </div>

          <SettingsTab settings={settings} loading={loading} onSave={handleSaveSettings} />
        </>
      ) : (
        <>
          {/* Rate Cards Header Bar (Settings & Rules tab button removed; warning badge kept visible) */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              borderBottom: '1px solid var(--color-border)',
              paddingBottom: '12px',
            }}
          >
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '9px 18px',
                borderRadius: 'var(--radius-md)',
                fontSize: '14px',
                fontWeight: 600,
                backgroundColor: 'var(--color-primary)',
                color: 'var(--color-text-on-primary)',
                border: '1px solid var(--color-primary)',
              }}
            >
              <Users size={16} />
              <span>Rate Cards</span>
              {missingRateCount > 0 && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '2px 8px',
                    borderRadius: 'var(--radius-full)',
                    fontSize: '11px',
                    fontWeight: 700,
                    backgroundColor: 'var(--color-bg-darker)',
                    color: 'var(--color-warning)',
                    border: '1px solid var(--color-warning)',
                  }}
                >
                  <AlertTriangle size={12} />
                  {missingRateCount} missing
                </span>
              )}
            </div>
          </div>

          <RateCardsTab
            employees={employees}
            branchRates={branchRates}
            branches={branches}
            branchesLoading={branchesLoading}
            branchesError={branchesError}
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
            onRetryBranches={loadBranches}
            onRefresh={loadRates}
          />
        </>
      )}
    </div>
  );
};
