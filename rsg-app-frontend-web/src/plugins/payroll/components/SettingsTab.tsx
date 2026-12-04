import React, { useEffect, useState } from 'react';
import { Card } from '../../../components/common/Card';
import { Button } from '../../../components/common/Button';
import { Input } from '../../../components/common/Input';
import {
  Calendar,
  Clock,
  CheckCircle2,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { createRequestId, penceToPoundsInput, poundsStringToPence } from '../api';
import type {
  LeavePayRule,
  PayFrequency,
  PayrollSettings,
  RateType,
  UpdatePayrollSettingsPayload,
  WeekdayName,
} from '../types';

interface SettingsTabProps {
  settings: PayrollSettings | null;
  loading: boolean;
  onSave: (payload: UpdatePayrollSettingsPayload) => Promise<void>;
}

const WEEKDAYS: { value: WeekdayName; label: string; short: string }[] = [
  { value: 'monday', label: 'Monday', short: 'Mon' },
  { value: 'tuesday', label: 'Tuesday', short: 'Tue' },
  { value: 'wednesday', label: 'Wednesday', short: 'Wed' },
  { value: 'thursday', label: 'Thursday', short: 'Thu' },
  { value: 'friday', label: 'Friday', short: 'Fri' },
  { value: 'saturday', label: 'Saturday', short: 'Sat' },
  { value: 'sunday', label: 'Sunday', short: 'Sun' },
];

const EXCEPTION_LABELS: { key: string; label: string }[] = [
  { key: 'missing_clock_out', label: 'Missing clock-out' },
  { key: 'system_generated_clock_out', label: 'System-generated clock-out' },
  { key: 'pending_sync_or_unverified', label: 'Pending sync / unverified' },
  { key: 'outside_geofence', label: 'Outside geofence' },
  { key: 'fraud_flag', label: 'Fraud flag' },
  { key: 'overlapping_attendance', label: 'Overlapping attendance' },
  { key: 'no_pay_rate', label: 'No pay rate' },
  { key: 'extra_time_above_limit', label: 'Extra time above limit' },
  { key: 'extra_time_not_allowed', label: 'Extra time not allowed' },
  { key: 'absent_without_leave', label: 'Absent without leave' },
];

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

export const SettingsTab: React.FC<SettingsTabProps> = ({ settings, loading, onSave }) => {
  const [payFrequency, setPayFrequency] = useState<PayFrequency>('weekly');
  const [weekStartDay, setWeekStartDay] = useState<WeekdayName>('monday');
  const [monthStartDay, setMonthStartDay] = useState<string>('1');
  const [timezone, setTimezone] = useState('Europe/London');
  const [currency, setCurrency] = useState('GBP');
  const [dailyGenTime, setDailyGenTime] = useState('06:00');
  const [queryReopenDays, setQueryReopenDays] = useState('7');
  const [blockApprovalOpenQueries, setBlockApprovalOpenQueries] = useState(false);

  // Overtime default
  const [otType, setOtType] = useState<RateType>('multiplier');
  const [otPounds, setOtPounds] = useState('18.00');
  const [otMultiplier, setOtMultiplier] = useState('1.5');

  // Night premium
  const [nightEnabled, setNightEnabled] = useState(true);
  const [nightType, setNightType] = useState<RateType>('multiplier');
  const [nightPounds, setNightPounds] = useState('14.00');
  const [nightMultiplier, setNightMultiplier] = useState('1.0');
  const [nightStart, setNightStart] = useState('22:00');
  const [nightEnd, setNightEnd] = useState('06:00');

  // Weekend premium
  const [weekendEnabled, setWeekendEnabled] = useState(true);
  const [weekendType, setWeekendType] = useState<RateType>('multiplier');
  const [weekendPounds, setWeekendPounds] = useState('15.00');
  const [weekendMultiplier, setWeekendMultiplier] = useState('1.0');
  const [weekendDays, setWeekendDays] = useState<WeekdayName[]>(['saturday', 'sunday']);

  // Bank holiday premium
  const [bhEnabled, setBhEnabled] = useState(true);
  const [bhType, setBhType] = useState<RateType>('multiplier');
  const [bhPounds, setBhPounds] = useState('20.00');
  const [bhMultiplier, setBhMultiplier] = useState('1.0');
  const [bhDates, setBhDates] = useState<string[]>([]);
  const [newBhDate, setNewBhDate] = useState('');

  // Leave pay & blocking exceptions
  const [leaveRules, setLeaveRules] = useState<LeavePayRule[]>([]);
  const [blockingExceptions, setBlockingExceptions] = useState<string[]>([]);
  const [changeReason, setChangeReason] = useState('');

  const [saving, setSaving] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!settings) return;
    setPayFrequency(settings.pay_frequency);
    setWeekStartDay(settings.week_start_day);
    setMonthStartDay(String(settings.month_start_day || 1));
    setTimezone(settings.timezone);
    setCurrency(settings.currency);
    setDailyGenTime(settings.daily_pay_generation_time);
    setQueryReopenDays(String(settings.query_reopen_days));
    setBlockApprovalOpenQueries(settings.block_approval_with_open_queries);

    setOtType(settings.default_overtime.type);
    setOtPounds(
      settings.default_overtime.rate_pence !== null
        ? penceToPoundsInput(settings.default_overtime.rate_pence)
        : '18.00'
    );
    setOtMultiplier(
      settings.default_overtime.multiplier !== null
        ? String(settings.default_overtime.multiplier)
        : '1.5'
    );

    setNightEnabled(settings.night_premium.enabled);
    setNightType(settings.night_premium.type);
    setNightPounds(
      settings.night_premium.rate_pence !== null
        ? penceToPoundsInput(settings.night_premium.rate_pence)
        : '14.00'
    );
    setNightMultiplier(
      settings.night_premium.multiplier !== null
        ? String(settings.night_premium.multiplier)
        : '1.0'
    );
    setNightStart(settings.night_premium.window_start);
    setNightEnd(settings.night_premium.window_end);

    setWeekendEnabled(settings.weekend_premium.enabled);
    setWeekendType(settings.weekend_premium.type);
    setWeekendPounds(
      settings.weekend_premium.rate_pence !== null
        ? penceToPoundsInput(settings.weekend_premium.rate_pence)
        : '15.00'
    );
    setWeekendMultiplier(
      settings.weekend_premium.multiplier !== null
        ? String(settings.weekend_premium.multiplier)
        : '1.0'
    );
    setWeekendDays(settings.weekend_premium.days || ['saturday', 'sunday']);

    setBhEnabled(settings.bank_holiday_premium.enabled);
    setBhType(settings.bank_holiday_premium.type);
    setBhPounds(
      settings.bank_holiday_premium.rate_pence !== null
        ? penceToPoundsInput(settings.bank_holiday_premium.rate_pence)
        : '20.00'
    );
    setBhMultiplier(
      settings.bank_holiday_premium.multiplier !== null
        ? String(settings.bank_holiday_premium.multiplier)
        : '1.0'
    );
    setBhDates(settings.bank_holiday_premium.dates || []);

    setLeaveRules(settings.leave_pay_rules || []);
    setBlockingExceptions(settings.blocking_exception_types || []);
  }, [settings]);

  const toggleWeekendDay = (day: WeekdayName) => {
    setWeekendDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const toggleBlockingException = (key: string) => {
    setBlockingExceptions((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleLeavePaid = (leaveTypeId: string, isPaid: boolean) => {
    setLeaveRules((prev) =>
      prev.map((r) => (r.leave_type_id === leaveTypeId ? { ...r, is_paid: isPaid } : r))
    );
  };

  const handleAddBankHoliday = () => {
    setValidationError(null);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newBhDate)) {
      setValidationError('Please select a valid bank holiday date.');
      return;
    }
    if (bhDates.includes(newBhDate)) {
      setValidationError(`Bank holiday ${newBhDate} is already in the calendar.`);
      return;
    }
    setBhDates((prev) => [...prev, newBhDate].sort());
    setNewBhDate('');
  };

  const handleRemoveBankHoliday = (d: string) => {
    setBhDates((prev) => prev.filter((x) => x !== d));
  };

  const validateRateRule = (
    label: string,
    enabled: boolean,
    type: RateType,
    poundsStr: string,
    multStr: string
  ): { rate_pence: number | null; multiplier: number | null } | string => {
    if (!enabled) {
      return { rate_pence: null, multiplier: null };
    }
    if (type === 'fixed') {
      const pence = poundsStringToPence(poundsStr);
      if (pence === null || pence < 0) {
        return `${label}: enter a valid fixed hourly rate in pounds (up to 2 decimal places, e.g. 18.00).`;
      }
      return { rate_pence: pence, multiplier: null };
    }
    const mult = Number(multStr);
    if (Number.isNaN(mult) || mult <= 0 || mult > 10) {
      return `${label}: enter a valid multiplier greater than 0 and up to 10 (e.g. 1.5).`;
    }
    return { rate_pence: null, multiplier: Number(mult.toFixed(3)) };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    setSuccessMsg(null);

    if (!timezone.trim()) {
      setValidationError('Company time zone is required.');
      return;
    }
    try {
      Intl.DateTimeFormat(undefined, { timeZone: timezone.trim() });
    } catch {
      setValidationError(`"${timezone}" is not a valid IANA time zone (e.g. Europe/London).`);
      return;
    }

    const cur = currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(cur)) {
      setValidationError('Currency must be a 3-letter ISO code (e.g. GBP).');
      return;
    }

    const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!hhmm.test(dailyGenTime)) {
      setValidationError('Daily pay generation time must be in HH:mm format (e.g. 06:00).');
      return;
    }
    if (!hhmm.test(nightStart) || !hhmm.test(nightEnd)) {
      setValidationError('Night hours window must use HH:mm format (e.g. 22:00 to 06:00).');
      return;
    }

    const reopenInt = Number(queryReopenDays);
    if (!Number.isInteger(reopenInt) || reopenInt < 0 || reopenInt > 365) {
      setValidationError('Query reopen days must be a whole number between 0 and 365.');
      return;
    }

    const monthDayInt = Number(monthStartDay);
    if (!Number.isInteger(monthDayInt) || monthDayInt < 1 || monthDayInt > 28) {
      setValidationError('Monthly start day must be between 1 and 28.');
      return;
    }

    const otResult = validateRateRule('Default Overtime Rate', true, otType, otPounds, otMultiplier);
    if (typeof otResult === 'string') {
      setValidationError(otResult);
      return;
    }
    if (otType === 'fixed' && (otResult.rate_pence ?? 0) <= 0) {
      setValidationError('Default Overtime Rate fixed amount must be greater than £0.00.');
      return;
    }

    const nightResult = validateRateRule('Night Premium', nightEnabled, nightType, nightPounds, nightMultiplier);
    if (typeof nightResult === 'string') {
      setValidationError(nightResult);
      return;
    }

    const weekendResult = validateRateRule(
      'Weekend Premium',
      weekendEnabled,
      weekendType,
      weekendPounds,
      weekendMultiplier
    );
    if (typeof weekendResult === 'string') {
      setValidationError(weekendResult);
      return;
    }

    const bhResult = validateRateRule('Bank Holiday Premium', bhEnabled, bhType, bhPounds, bhMultiplier);
    if (typeof bhResult === 'string') {
      setValidationError(bhResult);
      return;
    }

    setSaving(true);
    try {
      await onSave({
        request_id: createRequestId('payroll-settings'),
        pay_frequency: payFrequency,
        week_start_day: weekStartDay,
        month_start_day: monthDayInt,
        timezone: timezone.trim(),
        currency: cur,
        daily_pay_generation_time: dailyGenTime,
        query_reopen_days: reopenInt,
        block_approval_with_open_queries: blockApprovalOpenQueries,
        overtime_mode: 'after_scheduled_end',
        default_overtime: {
          type: otType,
          rate_pence: otResult.rate_pence,
          multiplier: otResult.multiplier,
        },
        night_premium: {
          enabled: nightEnabled,
          type: nightType,
          rate_pence: nightResult.rate_pence,
          multiplier: nightResult.multiplier,
          window_start: nightStart,
          window_end: nightEnd,
        },
        weekend_premium: {
          enabled: weekendEnabled,
          type: weekendType,
          rate_pence: weekendResult.rate_pence,
          multiplier: weekendResult.multiplier,
          days: weekendDays,
        },
        bank_holiday_premium: {
          enabled: bhEnabled,
          type: bhType,
          rate_pence: bhResult.rate_pence,
          multiplier: bhResult.multiplier,
          dates: bhDates,
        },
        blocking_exception_types: blockingExceptions,
        leave_pay_rules: leaveRules.map((r) => ({
          leave_type_id: r.leave_type_id,
          is_paid: r.is_paid,
        })),
        reason: changeReason.trim() || null,
      });
      setChangeReason('');
      setSuccessMsg('Payroll settings saved and audited successfully.');
    } catch (err: any) {
      setValidationError(err?.message || 'Failed to save payroll settings.');
    } finally {
      setSaving(false);
    }
  };

  if (loading && !settings) {
    return (
      <div style={{ padding: '48px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
        Loading payroll settings...
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {validationError && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-danger-bg)',
            border: '1px solid var(--color-danger)',
            color: 'var(--color-danger)',
            fontSize: '13px',
            fontWeight: 500,
          }}
        >
          {validationError}
        </div>
      )}

      {successMsg && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-success-bg)',
            border: '1px solid var(--color-success)',
            color: 'var(--color-success)',
            fontSize: '13px',
            fontWeight: 500,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <CheckCircle2 size={16} />
          <span>{successMsg}</span>
        </div>
      )}

      {/* 1. Pay Period & Operations */}
      <Card
        title="Pay Period, Time Zone & Daily Pay Operations"
        subtitle={
          settings
            ? `Settings version v${settings.version}${settings.changed_by_name ? ` • Last updated by ${settings.changed_by_name}` : ''}`
            : undefined
        }
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '16px',
          }}
        >
          <div>
            <label style={labelStyle}>Pay Period Frequency</label>
            <select
              value={payFrequency}
              onChange={(e) => setPayFrequency(e.target.value as PayFrequency)}
              style={selectStyle}
            >
              <option value="weekly">Weekly (Monday to Sunday default)</option>
              <option value="fortnightly">Fortnightly (2 weeks)</option>
              <option value="monthly">Monthly</option>
            </select>
          </div>

          {payFrequency === 'monthly' ? (
            <Input
              label="Month Start Day (1–28)"
              type="number"
              min={1}
              max={28}
              value={monthStartDay}
              onChange={(e) => setMonthStartDay(e.target.value)}
            />
          ) : (
            <div>
              <label style={labelStyle}>Pay Period Start Day</label>
              <select
                value={weekStartDay}
                onChange={(e) => setWeekStartDay(e.target.value as WeekdayName)}
                style={selectStyle}
              >
                {WEEKDAYS.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <Input
            label="Company Time Zone (IANA)"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            placeholder="Europe/London"
            helperText="Default: Europe/London"
          />

          <Input
            label="Currency (ISO)"
            value={currency}
            maxLength={3}
            onChange={(e) => setCurrency(e.target.value.toUpperCase())}
            placeholder="GBP"
            helperText="Amounts stored internally in integer pence"
          />

          <Input
            label="Daily Pay Generation Time"
            type="time"
            value={dailyGenTime}
            onChange={(e) => setDailyGenTime(e.target.value)}
            leftIcon={<Clock size={16} />}
            helperText="Default: 06:00 (previous day's provisional pay)"
          />

          <Input
            label="Guard Query Reopen Window (Days)"
            type="number"
            min={0}
            max={365}
            value={queryReopenDays}
            onChange={(e) => setQueryReopenDays(e.target.value)}
            helperText="Days a guard can reopen a resolved pay query (default: 7)"
          />
        </div>

        <div
          style={{
            marginTop: '18px',
            padding: '12px 14px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-bg-darker)',
            border: '1px solid var(--color-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div>
            <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text)' }}>
              Block Approval While Queries Are Open
            </div>
            <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
              When enabled, an open pay query prevents approving that weekly pay period (default: off).
            </div>
          </div>
          <input
            type="checkbox"
            checked={blockApprovalOpenQueries}
            onChange={(e) => setBlockApprovalOpenQueries(e.target.checked)}
            style={{ width: '18px', height: '18px', accentColor: 'var(--color-primary)', cursor: 'pointer' }}
          />
        </div>
      </Card>

      {/* 2. Overtime Default Rate */}
      <Card
        title="Default Overtime Rate"
        subtitle="Overtime applies only to worked time after the scheduled shift end (within the shift limit). Used unless overridden by an employee or branch rate card."
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '16px',
            alignItems: 'end',
          }}
        >
          <div>
            <label style={labelStyle}>Overtime Calculation Type</label>
            <select
              value={otType}
              onChange={(e) => setOtType(e.target.value as RateType)}
              style={selectStyle}
            >
              <option value="multiplier">Multiplier of hourly rate (e.g. 1.5x)</option>
              <option value="fixed">Fixed hourly amount (£/hr)</option>
            </select>
          </div>

          {otType === 'fixed' ? (
            <Input
              label="Default Fixed Overtime Rate (£ / hour)"
              type="number"
              step="0.01"
              min="0.01"
              value={otPounds}
              onChange={(e) => setOtPounds(e.target.value)}
              placeholder="18.00"
              helperText={`Stored as ${poundsStringToPence(otPounds) ?? '—'} pence`}
            />
          ) : (
            <Input
              label="Default Overtime Multiplier"
              type="number"
              step="0.05"
              min="0.01"
              max="10"
              value={otMultiplier}
              onChange={(e) => setOtMultiplier(e.target.value)}
              placeholder="1.5"
              helperText="Applied to the employee's active hourly rate for that date"
            />
          )}
        </div>
      </Card>

      {/* 3. Premiums (Night, Weekend, Bank Holiday) */}
      <Card
        title="Shift Premiums (Night, Weekend & Bank Holiday)"
        subtitle="Set by admin as a fixed hourly rate (£) or multiplier. Rates never stack — the single highest applicable rate applies per minute."
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {/* Night Premium */}
          <div
            style={{
              padding: '16px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-bg-darker)',
              border: '1px solid var(--color-border)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--color-text)' }}>
                  Night Premium
                </div>
                <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
                  Applies to paid minutes inside the configured night window.
                </div>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={nightEnabled}
                  onChange={(e) => setNightEnabled(e.target.checked)}
                  style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)' }}
                />
                Enabled
              </label>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '14px' }}>
              <div>
                <label style={labelStyle}>Rate Type</label>
                <select
                  disabled={!nightEnabled}
                  value={nightType}
                  onChange={(e) => setNightType(e.target.value as RateType)}
                  style={{ ...selectStyle, opacity: nightEnabled ? 1 : 0.5 }}
                >
                  <option value="multiplier">Multiplier (x)</option>
                  <option value="fixed">Fixed hourly (£)</option>
                </select>
              </div>
              {nightType === 'fixed' ? (
                <Input
                  label="Night Rate (£ / hr)"
                  type="number"
                  step="0.01"
                  min="0"
                  disabled={!nightEnabled}
                  value={nightPounds}
                  onChange={(e) => setNightPounds(e.target.value)}
                />
              ) : (
                <Input
                  label="Night Multiplier (x)"
                  type="number"
                  step="0.05"
                  min="0.01"
                  max="10"
                  disabled={!nightEnabled}
                  value={nightMultiplier}
                  onChange={(e) => setNightMultiplier(e.target.value)}
                />
              )}
              <Input
                label="Night Window Start"
                type="time"
                disabled={!nightEnabled}
                value={nightStart}
                onChange={(e) => setNightStart(e.target.value)}
              />
              <Input
                label="Night Window End"
                type="time"
                disabled={!nightEnabled}
                value={nightEnd}
                onChange={(e) => setNightEnd(e.target.value)}
              />
            </div>
          </div>

          {/* Weekend Premium */}
          <div
            style={{
              padding: '16px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-bg-darker)',
              border: '1px solid var(--color-border)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--color-text)' }}>
                  Weekend Premium
                </div>
                <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
                  Applies to paid minutes falling on the selected weekend days.
                </div>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={weekendEnabled}
                  onChange={(e) => setWeekendEnabled(e.target.checked)}
                  style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)' }}
                />
                Enabled
              </label>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px', marginBottom: '12px' }}>
              <div>
                <label style={labelStyle}>Rate Type</label>
                <select
                  disabled={!weekendEnabled}
                  value={weekendType}
                  onChange={(e) => setWeekendType(e.target.value as RateType)}
                  style={{ ...selectStyle, opacity: weekendEnabled ? 1 : 0.5 }}
                >
                  <option value="multiplier">Multiplier (x)</option>
                  <option value="fixed">Fixed hourly (£)</option>
                </select>
              </div>
              {weekendType === 'fixed' ? (
                <Input
                  label="Weekend Rate (£ / hr)"
                  type="number"
                  step="0.01"
                  min="0"
                  disabled={!weekendEnabled}
                  value={weekendPounds}
                  onChange={(e) => setWeekendPounds(e.target.value)}
                />
              ) : (
                <Input
                  label="Weekend Multiplier (x)"
                  type="number"
                  step="0.05"
                  min="0.01"
                  max="10"
                  disabled={!weekendEnabled}
                  value={weekendMultiplier}
                  onChange={(e) => setWeekendMultiplier(e.target.value)}
                />
              )}
            </div>

            <div>
              <label style={labelStyle}>Weekend Days</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {WEEKDAYS.map((day) => {
                  const selected = weekendDays.includes(day.value);
                  return (
                    <button
                      key={day.value}
                      type="button"
                      disabled={!weekendEnabled}
                      onClick={() => toggleWeekendDay(day.value)}
                      style={{
                        padding: '6px 14px',
                        borderRadius: 'var(--radius-full)',
                        fontSize: '13px',
                        fontWeight: 600,
                        border: `1px solid ${selected ? 'var(--color-primary)' : 'var(--color-border)'}`,
                        backgroundColor: selected ? 'var(--color-primary)' : 'var(--color-surface)',
                        color: selected ? 'var(--color-text-on-primary)' : 'var(--color-text-muted)',
                        opacity: weekendEnabled ? 1 : 0.5,
                        cursor: weekendEnabled ? 'pointer' : 'not-allowed',
                      }}
                    >
                      {day.short}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Bank Holiday Premium */}
          <div
            style={{
              padding: '16px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-bg-darker)',
              border: '1px solid var(--color-border)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--color-text)' }}>
                  Bank Holiday Premium & Calendar
                </div>
                <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
                  Applies on the bank holiday dates listed below (branch local date).
                </div>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={bhEnabled}
                  onChange={(e) => setBhEnabled(e.target.checked)}
                  style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)' }}
                />
                Enabled
              </label>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px', marginBottom: '12px' }}>
              <div>
                <label style={labelStyle}>Rate Type</label>
                <select
                  disabled={!bhEnabled}
                  value={bhType}
                  onChange={(e) => setBhType(e.target.value as RateType)}
                  style={{ ...selectStyle, opacity: bhEnabled ? 1 : 0.5 }}
                >
                  <option value="multiplier">Multiplier (x)</option>
                  <option value="fixed">Fixed hourly (£)</option>
                </select>
              </div>
              {bhType === 'fixed' ? (
                <Input
                  label="Bank Holiday Rate (£ / hr)"
                  type="number"
                  step="0.01"
                  min="0"
                  disabled={!bhEnabled}
                  value={bhPounds}
                  onChange={(e) => setBhPounds(e.target.value)}
                />
              ) : (
                <Input
                  label="Bank Holiday Multiplier (x)"
                  type="number"
                  step="0.05"
                  min="0.01"
                  max="10"
                  disabled={!bhEnabled}
                  value={bhMultiplier}
                  onChange={(e) => setBhMultiplier(e.target.value)}
                />
              )}
            </div>

            <div>
              <label style={labelStyle}>Bank Holiday Dates</label>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', maxWidth: '380px', marginBottom: '10px' }}>
                <Input
                  type="date"
                  value={newBhDate}
                  onChange={(e) => setNewBhDate(e.target.value)}
                  leftIcon={<Calendar size={15} />}
                />
                <Button type="button" variant="secondary" size="md" onClick={handleAddBankHoliday} leftIcon={<Plus size={15} />}>
                  Add
                </Button>
              </div>

              {bhDates.length === 0 ? (
                <div style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
                  No bank holiday dates configured yet.
                </div>
              ) : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {bhDates.map((d) => (
                    <span
                      key={d}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '5px 10px',
                        borderRadius: 'var(--radius-full)',
                        backgroundColor: 'var(--color-surface)',
                        border: '1px solid var(--color-border)',
                        fontSize: '12px',
                        fontWeight: 600,
                        color: 'var(--color-text)',
                      }}
                    >
                      {d}
                      <button
                        type="button"
                        onClick={() => handleRemoveBankHoliday(d)}
                        title={`Remove ${d}`}
                        style={{
                          display: 'inline-flex',
                          color: 'var(--color-danger)',
                          padding: '2px',
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* 4. Leave Pay Rules */}
      <Card
        title="Leave Pay Rules"
        subtitle="Choose whether each leave type is paid (at normal hourly rate) or unpaid."
      >
        {leaveRules.length === 0 ? (
          <div style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
            No leave types found.
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
            {leaveRules.map((rule) => (
              <div
                key={rule.leave_type_id}
                style={{
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--color-bg-darker)',
                  border: '1px solid var(--color-border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                }}
              >
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text)' }}>
                    {rule.leave_type_name}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--color-text-dim)' }}>
                    Key: {rule.leave_type_key}
                  </div>
                </div>
                <div style={{ display: 'flex', borderRadius: 'var(--radius-md)', overflow: 'hidden', border: '1px solid var(--color-border)' }}>
                  <button
                    type="button"
                    onClick={() => toggleLeavePaid(rule.leave_type_id, true)}
                    style={{
                      padding: '5px 10px',
                      fontSize: '12px',
                      fontWeight: 600,
                      backgroundColor: rule.is_paid ? 'var(--color-success)' : 'var(--color-surface)',
                      color: rule.is_paid ? 'var(--color-text-on-primary)' : 'var(--color-text-muted)',
                    }}
                  >
                    Paid
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleLeavePaid(rule.leave_type_id, false)}
                    style={{
                      padding: '5px 10px',
                      fontSize: '12px',
                      fontWeight: 600,
                      backgroundColor: !rule.is_paid ? 'var(--color-warning)' : 'var(--color-surface)',
                      color: !rule.is_paid ? 'var(--color-text-on-primary)' : 'var(--color-text-muted)',
                    }}
                  >
                    Unpaid
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* 5. Blocking Exceptions */}
      <Card
        title="Approval Blocking Exceptions"
        subtitle="Select which exception types must be resolved before a weekly pay period can be approved (default: all)."
      >
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
          {EXCEPTION_LABELS.map((ex) => {
            const checked = blockingExceptions.includes(ex.key);
            return (
              <label
                key={ex.key}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--color-bg-darker)',
                  border: `1px solid ${checked ? 'var(--color-primary-border)' : 'var(--color-border)'}`,
                  fontSize: '13px',
                  color: 'var(--color-text)',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleBlockingException(ex.key)}
                  style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)' }}
                />
                <ShieldAlert size={14} style={{ color: checked ? 'var(--color-warning)' : 'var(--color-text-dim)' }} />
                <span>{ex.label}</span>
              </label>
            );
          })}
        </div>
      </Card>

      {/* Save Footer */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          padding: '16px',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-lg)',
        }}
      >
        <div style={{ flex: 1, minWidth: '240px' }}>
          <Input
            placeholder="Optional audit note for this settings change..."
            value={changeReason}
            onChange={(e) => setChangeReason(e.target.value)}
          />
        </div>
        <Button type="submit" variant="primary" isLoading={saving} leftIcon={<Save size={16} />}>
          Save Payroll Settings
        </Button>
      </div>
    </form>
  );
};
