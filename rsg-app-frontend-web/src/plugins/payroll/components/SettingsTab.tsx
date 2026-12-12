import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Card } from '../../../components/common/Card';
import { Button } from '../../../components/common/Button';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  RotateCcw,
  Save,
  Sparkles,
} from 'lucide-react';
import { createRequestId, penceToPoundsInput, poundsStringToPence } from '../api';
import type {
  LeavePayRule,
  LivePayUpdateMode,
  PayFrequency,
  PayrollSettings,
  RateType,
  UpdatePayrollSettingsPayload,
  WeekdayName,
} from '../types';
import {
  BankHolidayPicker,
  DayChips,
  MoneyInput,
  MultiplierInput,
  NumberStepper,
  SegmentedControl,
  SettingField,
  TimePickerInput,
  TimezoneSelect,
  ToggleSwitch,
} from './SettingsControls';
import './SettingsTab.css';

interface SettingsTabProps {
  settings: PayrollSettings | null;
  loading: boolean;
  onSave: (payload: UpdatePayrollSettingsPayload) => Promise<void>;
}

const EXCEPTION_OPTIONS: { key: string; label: string; description: string }[] = [
  {
    key: 'missing_clock_out',
    label: 'Missing clock-out',
    description: 'Guard clocked in for a shift but has no clock-out record.',
  },
  {
    key: 'system_generated_clock_out',
    label: 'Automatic clock-out',
    description: 'System closed the shift automatically instead of the guard clocking out.',
  },
  {
    key: 'pending_sync_or_unverified',
    label: 'Pending sync or unverified',
    description: 'Offline clock-in/out has not finished syncing or verifying yet.',
  },
  {
    key: 'outside_geofence',
    label: 'Outside site boundary',
    description: 'Clock-in or clock-out happened outside the branch geofence.',
  },
  {
    key: 'fraud_flag',
    label: 'Flagged attendance check',
    description: 'Attendance was flagged for review (such as mock location or mismatch).',
  },
  {
    key: 'overlapping_attendance',
    label: 'Overlapping shift times',
    description: 'Two attendance records overlap on the same day for the same guard.',
  },
  {
    key: 'no_pay_rate',
    label: 'Missing hourly pay rate',
    description: 'Guard does not have an active pay rate set in Rate Cards for that date.',
  },
  {
    key: 'extra_time_above_limit',
    label: 'Extra time over shift limit',
    description: 'Guard worked beyond the shift maximum overtime limit.',
  },
  {
    key: 'extra_time_not_allowed',
    label: 'Extra time when overtime is off',
    description: 'Guard stayed late on a shift where overtime is turned off.',
  },
  {
    key: 'absent_without_leave',
    label: 'Absent without approved leave',
    description: 'Guard missed a scheduled shift with no clock-in and no approved leave.',
  },
];

const ALL_EXCEPTION_KEYS = EXCEPTION_OPTIONS.map((e) => e.key);
const DEFAULT_WEEKEND_DAYS: WeekdayName[] = ['saturday', 'sunday'];

const COMMON_CURRENCIES: { code: string; label: string }[] = [
  { code: 'GBP', label: 'GBP — British Pound (£)' },
  { code: 'EUR', label: 'EUR — Euro (€)' },
  { code: 'USD', label: 'USD — US Dollar ($)' },
];

const SAMPLE_BASE_PENCE = 1200; // £12.00/hour

function computeMultiplierPence(basePence: number, multiplier: number): number {
  const milli = Math.round(multiplier * 1000);
  return Math.round((basePence * milli) / 1000);
}

function formatGbp(pence: number): string {
  return `£${(pence / 100).toFixed(2)}`;
}

function getCurrencySymbol(code: string): string {
  const upper = code.trim().toUpperCase();
  if (upper === 'GBP') return '£';
  if (upper === 'EUR') return '€';
  if (upper === 'USD') return '$';
  return `${upper} `;
}

function formatSavedTimestamp(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

function sortStrings(arr: string[]): string[] {
  return [...arr].sort();
}

function sameStringSet(a: string[], b: string[]): boolean {
  const sa = sortStrings(Array.from(new Set(a)));
  const sb = sortStrings(Array.from(new Set(b)));
  if (sa.length !== sb.length) return false;
  return sa.every((v, i) => v === sb[i]);
}

function resolveExampleHourlyPence(
  enabled: boolean,
  type: RateType,
  poundsStr: string,
  multStr: string
): number | null {
  if (!enabled) return SAMPLE_BASE_PENCE;
  if (type === 'fixed') {
    const pence = poundsStringToPence(poundsStr);
    if (pence === null || pence < 0) return null;
    return pence;
  }
  const mult = Number(multStr);
  if (Number.isNaN(mult) || mult <= 0 || mult > 10) return null;
  return computeMultiplierPence(SAMPLE_BASE_PENCE, mult);
}

type FieldErrors = Partial<
  Record<
    | 'timezone'
    | 'currency'
    | 'monthStartDay'
    | 'dailyGenTime'
    | 'otValue'
    | 'nightValue'
    | 'nightHours'
    | 'weekendValue'
    | 'bhValue'
    | 'queryReopenDays',
    string
  >
>;

export const SettingsTab: React.FC<SettingsTabProps> = ({ settings, loading, onSave }) => {
  const formRef = useRef<HTMLFormElement | null>(null);

  const [payFrequency, setPayFrequency] = useState<PayFrequency>('weekly');
  const [weekStartDay, setWeekStartDay] = useState<WeekdayName>('monday');
  const [monthStartDay, setMonthStartDay] = useState<string>('1');
  const [timezone, setTimezone] = useState('Europe/London');
  const [currency, setCurrency] = useState('GBP');
  const [dailyGenTime, setDailyGenTime] = useState('06:00');
  const [liveUpdateMode, setLiveUpdateMode] = useState<LivePayUpdateMode>('HOURLY');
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
  const [weekendDays, setWeekendDays] = useState<WeekdayName[]>(DEFAULT_WEEKEND_DAYS);

  // Bank holiday premium
  const [bhEnabled, setBhEnabled] = useState(true);
  const [bhType, setBhType] = useState<RateType>('multiplier');
  const [bhPounds, setBhPounds] = useState('20.00');
  const [bhMultiplier, setBhMultiplier] = useState('1.0');
  const [bhDates, setBhDates] = useState<string[]>([]);

  // Leave pay & blocking exceptions
  const [leaveRules, setLeaveRules] = useState<LeavePayRule[]>([]);
  const [blockingExceptions, setBlockingExceptions] = useState<string[]>(ALL_EXCEPTION_KEYS);
  const [changeReason, setChangeReason] = useState('');

  // UI state
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [savedSuccess, setSavedSuccess] = useState(false);

  const hydrateFromSettings = (s: PayrollSettings) => {
    setPayFrequency(s.pay_frequency);
    setWeekStartDay(s.week_start_day);
    setMonthStartDay(String(s.month_start_day || 1));
    setTimezone(s.timezone);
    setCurrency(s.currency);
    setDailyGenTime(s.daily_pay_generation_time);
    setLiveUpdateMode(s.live_update_mode === 'EVERY_MINUTE' ? 'EVERY_MINUTE' : 'HOURLY');
    setQueryReopenDays(String(s.query_reopen_days));
    setBlockApprovalOpenQueries(s.block_approval_with_open_queries);

    setOtType(s.default_overtime.type);
    setOtPounds(
      s.default_overtime.rate_pence !== null
        ? penceToPoundsInput(s.default_overtime.rate_pence)
        : '18.00'
    );
    setOtMultiplier(
      s.default_overtime.multiplier !== null
        ? String(s.default_overtime.multiplier)
        : '1.5'
    );

    setNightEnabled(s.night_premium.enabled);
    setNightType(s.night_premium.type);
    setNightPounds(
      s.night_premium.rate_pence !== null
        ? penceToPoundsInput(s.night_premium.rate_pence)
        : '14.00'
    );
    setNightMultiplier(
      s.night_premium.multiplier !== null
        ? String(s.night_premium.multiplier)
        : '1.0'
    );
    setNightStart(s.night_premium.window_start);
    setNightEnd(s.night_premium.window_end);

    setWeekendEnabled(s.weekend_premium.enabled);
    setWeekendType(s.weekend_premium.type);
    setWeekendPounds(
      s.weekend_premium.rate_pence !== null
        ? penceToPoundsInput(s.weekend_premium.rate_pence)
        : '15.00'
    );
    setWeekendMultiplier(
      s.weekend_premium.multiplier !== null
        ? String(s.weekend_premium.multiplier)
        : '1.0'
    );
    setWeekendDays(s.weekend_premium.days || DEFAULT_WEEKEND_DAYS);

    setBhEnabled(s.bank_holiday_premium.enabled);
    setBhType(s.bank_holiday_premium.type);
    setBhPounds(
      s.bank_holiday_premium.rate_pence !== null
        ? penceToPoundsInput(s.bank_holiday_premium.rate_pence)
        : '20.00'
    );
    setBhMultiplier(
      s.bank_holiday_premium.multiplier !== null
        ? String(s.bank_holiday_premium.multiplier)
        : '1.0'
    );
    setBhDates(s.bank_holiday_premium.dates || []);

    setLeaveRules(s.leave_pay_rules || []);
    setBlockingExceptions(s.blocking_exception_types || ALL_EXCEPTION_KEYS);
  };

  useEffect(() => {
    if (!settings) return;
    hydrateFromSettings(settings);
    setFieldErrors({});
    setSubmitError(null);
  }, [settings]);

  const clearFieldError = (key: keyof FieldErrors) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setSubmitError(null);
  };

  // Dirty check against saved settings
  const isDirty = useMemo(() => {
    if (!settings) return false;

    const rateRuleChanged = (
      saved: { type: RateType; rate_pence: number | null; multiplier: number | null },
      enabled: boolean,
      savedEnabled: boolean,
      curType: RateType,
      curPounds: string,
      curMult: string
    ) => {
      if (enabled !== savedEnabled) return true;
      if (!enabled) return false;
      if (curType !== saved.type) return true;
      if (curType === 'fixed') {
        const curPence = poundsStringToPence(curPounds);
        return curPence !== saved.rate_pence;
      }
      const curM = Number(curMult);
      if (Number.isNaN(curM)) return true;
      return Number(curM.toFixed(3)) !== Number((saved.multiplier ?? 0).toFixed(3));
    };

    if (payFrequency !== settings.pay_frequency) return true;
    if (weekStartDay !== settings.week_start_day) return true;
    if (Number(monthStartDay) !== Number(settings.month_start_day || 1)) return true;
    if (timezone.trim() !== settings.timezone) return true;
    if (currency.trim().toUpperCase() !== settings.currency) return true;
    if (dailyGenTime !== settings.daily_pay_generation_time) return true;
    if (liveUpdateMode !== (settings.live_update_mode || 'HOURLY')) return true;
    if (queryReopenDays === '' || Number(queryReopenDays) !== Number(settings.query_reopen_days)) {
      return true;
    }
    if (blockApprovalOpenQueries !== settings.block_approval_with_open_queries) return true;

    if (rateRuleChanged(settings.default_overtime, true, true, otType, otPounds, otMultiplier)) {
      return true;
    }

    if (
      rateRuleChanged(
        settings.night_premium,
        nightEnabled,
        settings.night_premium.enabled,
        nightType,
        nightPounds,
        nightMultiplier
      )
    ) {
      return true;
    }
    if (nightStart !== settings.night_premium.window_start) return true;
    if (nightEnd !== settings.night_premium.window_end) return true;

    if (
      rateRuleChanged(
        settings.weekend_premium,
        weekendEnabled,
        settings.weekend_premium.enabled,
        weekendType,
        weekendPounds,
        weekendMultiplier
      )
    ) {
      return true;
    }
    if (!sameStringSet(weekendDays, settings.weekend_premium.days || [])) return true;

    if (
      rateRuleChanged(
        settings.bank_holiday_premium,
        bhEnabled,
        settings.bank_holiday_premium.enabled,
        bhType,
        bhPounds,
        bhMultiplier
      )
    ) {
      return true;
    }
    if (!sameStringSet(bhDates, settings.bank_holiday_premium.dates || [])) return true;

    if (!sameStringSet(blockingExceptions, settings.blocking_exception_types || [])) return true;

    const savedLeaveMap = new Map(
      (settings.leave_pay_rules || []).map((r) => [r.leave_type_id, r.is_paid])
    );
    for (const rule of leaveRules) {
      if (savedLeaveMap.get(rule.leave_type_id) !== rule.is_paid) return true;
    }

    return false;
  }, [
    settings,
    payFrequency,
    weekStartDay,
    monthStartDay,
    timezone,
    currency,
    dailyGenTime,
    liveUpdateMode,
    queryReopenDays,
    blockApprovalOpenQueries,
    otType,
    otPounds,
    otMultiplier,
    nightEnabled,
    nightType,
    nightPounds,
    nightMultiplier,
    nightStart,
    nightEnd,
    weekendEnabled,
    weekendType,
    weekendPounds,
    weekendMultiplier,
    weekendDays,
    bhEnabled,
    bhType,
    bhPounds,
    bhMultiplier,
    bhDates,
    blockingExceptions,
    leaveRules,
  ]);

  const handleDiscard = () => {
    if (!settings) return;
    hydrateFromSettings(settings);
    setChangeReason('');
    setFieldErrors({});
    setSubmitError(null);
    setSavedSuccess(false);
  };

  const toggleLeavePaid = (leaveTypeId: string, isPaid: boolean) => {
    setSavedSuccess(false);
    setLeaveRules((prev) =>
      prev.map((r) => (r.leave_type_id === leaveTypeId ? { ...r, is_paid: isPaid } : r))
    );
  };

  const toggleBankHolidayDate = (ymd: string) => {
    setSavedSuccess(false);
    setBhDates((prev) =>
      prev.includes(ymd) ? prev.filter((d) => d !== ymd) : [...prev, ymd].sort()
    );
  };

  const removeBankHolidayDate = (ymd: string) => {
    setSavedSuccess(false);
    setBhDates((prev) => prev.filter((d) => d !== ymd));
  };

  const toggleBlockingException = (key: string) => {
    setSavedSuccess(false);
    setBlockingExceptions((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const validateRateRule = (
    enabled: boolean,
    type: RateType,
    poundsStr: string,
    multStr: string,
    requirePositiveFixed = false
  ): { rate_pence: number | null; multiplier: number | null } | string => {
    if (!enabled) {
      return { rate_pence: null, multiplier: null };
    }
    if (type === 'fixed') {
      const pence = poundsStringToPence(poundsStr);
      if (pence === null || pence < 0 || pence > 10_000_000) {
        return 'Enter a valid hourly amount in pounds (for example 18.00).';
      }
      if (requirePositiveFixed && pence <= 0) {
        return 'Enter an hourly amount greater than £0.00 (for example 18.00).';
      }
      return { rate_pence: pence, multiplier: null };
    }
    const mult = Number(multStr);
    if (!multStr.trim() || Number.isNaN(mult) || mult <= 0 || mult > 10) {
      return 'Enter a multiplier between 0.01 and 10 (for example 1.5).';
    }
    return { rate_pence: null, multiplier: Number(mult.toFixed(3)) };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSavedSuccess(false);

    const errors: FieldErrors = {};

    if (!timezone.trim()) {
      errors.timezone = 'Choose a company time zone (for example Europe/London).';
    } else {
      try {
        Intl.DateTimeFormat(undefined, { timeZone: timezone.trim() });
      } catch {
        errors.timezone = `"${timezone}" is not a valid time zone. Choose one from the list.`;
      }
    }

    const cur = currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(cur)) {
      errors.currency = 'Choose a valid 3-letter currency code (for example GBP).';
    }

    const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!hhmm.test(dailyGenTime)) {
      errors.dailyGenTime = 'Choose a valid 24-hour time (for example 06:00).';
    }

    if (payFrequency === 'monthly') {
      const monthDayInt = Number(monthStartDay);
      if (!monthStartDay.trim() || !Number.isInteger(monthDayInt) || monthDayInt < 1 || monthDayInt > 28) {
        errors.monthStartDay = 'Enter a day of the month between 1 and 28.';
      }
    }

    const reopenInt = Number(queryReopenDays);
    if (
      !queryReopenDays.trim() ||
      !Number.isInteger(reopenInt) ||
      reopenInt < 0 ||
      reopenInt > 365
    ) {
      errors.queryReopenDays = 'Enter a whole number of days between 0 and 365.';
    }

    const otResult = validateRateRule(true, otType, otPounds, otMultiplier, true);
    if (typeof otResult === 'string') {
      errors.otValue = otResult;
    }

    const nightResult = validateRateRule(nightEnabled, nightType, nightPounds, nightMultiplier);
    if (typeof nightResult === 'string') {
      errors.nightValue = nightResult;
    }
    if (nightEnabled && (!hhmm.test(nightStart) || !hhmm.test(nightEnd))) {
      errors.nightHours = 'Choose valid start and end times (for example 22:00 to 06:00).';
    }

    const weekendResult = validateRateRule(
      weekendEnabled,
      weekendType,
      weekendPounds,
      weekendMultiplier
    );
    if (typeof weekendResult === 'string') {
      errors.weekendValue = weekendResult;
    }

    const bhResult = validateRateRule(bhEnabled, bhType, bhPounds, bhMultiplier);
    if (typeof bhResult === 'string') {
      errors.bhValue = bhResult;
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitError('Please fix the highlighted settings below before saving.');
      window.setTimeout(() => {
        const firstBad = formRef.current?.querySelector('[data-has-error="true"]');
        firstBad?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 20);
      return;
    }

    setFieldErrors({});
    setSaving(true);
    try {
      const monthDayInt =
        payFrequency === 'monthly' ? Number(monthStartDay) : Number(settings?.month_start_day || 1);

      await onSave({
        request_id: createRequestId('payroll-settings'),
        pay_frequency: payFrequency,
        week_start_day: weekStartDay,
        month_start_day: Number.isInteger(monthDayInt) && monthDayInt >= 1 && monthDayInt <= 28 ? monthDayInt : 1,
        timezone: timezone.trim(),
        currency: cur,
        daily_pay_generation_time: dailyGenTime,
        live_update_mode: liveUpdateMode,
        query_reopen_days: reopenInt,
        block_approval_with_open_queries: blockApprovalOpenQueries,
        overtime_mode: 'after_scheduled_end',
        default_overtime: {
          type: otType,
          rate_pence: (otResult as { rate_pence: number | null; multiplier: number | null }).rate_pence,
          multiplier: (otResult as { rate_pence: number | null; multiplier: number | null }).multiplier,
        },
        night_premium: {
          enabled: nightEnabled,
          type: nightType,
          rate_pence: (nightResult as { rate_pence: number | null; multiplier: number | null }).rate_pence,
          multiplier: (nightResult as { rate_pence: number | null; multiplier: number | null }).multiplier,
          window_start: nightStart,
          window_end: nightEnd,
        },
        weekend_premium: {
          enabled: weekendEnabled,
          type: weekendType,
          rate_pence: (weekendResult as { rate_pence: number | null; multiplier: number | null }).rate_pence,
          multiplier: (weekendResult as { rate_pence: number | null; multiplier: number | null }).multiplier,
          days: weekendDays,
        },
        bank_holiday_premium: {
          enabled: bhEnabled,
          type: bhType,
          rate_pence: (bhResult as { rate_pence: number | null; multiplier: number | null }).rate_pence,
          multiplier: (bhResult as { rate_pence: number | null; multiplier: number | null }).multiplier,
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
      setSavedSuccess(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      setSubmitError(err?.message || 'Could not save payroll settings. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  // Live example calculations
  const otExampleHourlyPence = resolveExampleHourlyPence(true, otType, otPounds, otMultiplier);
  const nightExampleHourlyPence = resolveExampleHourlyPence(
    nightEnabled,
    nightType,
    nightPounds,
    nightMultiplier
  );
  const weekendExampleHourlyPence = resolveExampleHourlyPence(
    weekendEnabled,
    weekendType,
    weekendPounds,
    weekendMultiplier
  );
  const bhExampleHourlyPence = resolveExampleHourlyPence(
    bhEnabled,
    bhType,
    bhPounds,
    bhMultiplier
  );

  const highestEnabledPremiumPence = useMemo(() => {
    const candidates = [
      nightEnabled ? nightExampleHourlyPence : null,
      weekendEnabled ? weekendExampleHourlyPence : null,
      bhEnabled ? bhExampleHourlyPence : null,
    ].filter((v): v is number => v !== null);
    if (candidates.length === 0) return null;
    return Math.max(...candidates);
  }, [
    nightEnabled,
    nightExampleHourlyPence,
    weekendEnabled,
    weekendExampleHourlyPence,
    bhEnabled,
    bhExampleHourlyPence,
  ]);

  const currencySymbol = getCurrencySymbol(currency);
  const currencyInList = COMMON_CURRENCIES.some((c) => c.code === currency.toUpperCase());
  const savedDateLabel = formatSavedTimestamp(settings?.created_at);

  const isOtModified =
    otType !== 'multiplier' || Number(otMultiplier) !== 1.5 || Number.isNaN(Number(otMultiplier));
  const isNightValueModified =
    nightType !== 'multiplier' ||
    Number(nightMultiplier) !== 1.0 ||
    Number.isNaN(Number(nightMultiplier));
  const isWeekendValueModified =
    weekendType !== 'multiplier' ||
    Number(weekendMultiplier) !== 1.0 ||
    Number.isNaN(Number(weekendMultiplier));
  const isBhValueModified =
    bhType !== 'multiplier' || Number(bhMultiplier) !== 1.0 || Number.isNaN(Number(bhMultiplier));

  if (loading && !settings) {
    return (
      <div style={{ padding: '48px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
        Loading payroll settings...
      </div>
    );
  }

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      className={`ps-form ${isDirty ? 'ps-form--dirty' : ''}`}
      noValidate
    >
      {/* Top future-only notice + current version pill */}
      <div className="ps-notice-banner">
        <div className="ps-notice-banner__main">
          <Info size={18} className="ps-notice-banner__icon" />
          <span>
            <strong>Changes apply to future calculations only.</strong> Approved pay weeks
            never change.
          </span>
        </div>

        {settings && (
          <div className="ps-version-pill">
            <span>Version v{settings.version}</span>
            {settings.changed_by_name && <span>• {settings.changed_by_name}</span>}
            {savedDateLabel && <span>• {savedDateLabel}</span>}
          </div>
        )}
      </div>

      {/* Save Success Banner */}
      {savedSuccess && settings && (
        <div className="ps-alert ps-alert--success" role="status">
          <CheckCircle2 size={18} className="ps-alert__icon" />
          <div>
            <div className="ps-alert__title">Payroll settings saved</div>
            <div className="ps-alert__meta">
              Now on <strong>version v{settings.version}</strong>
              {settings.changed_by_name ? ` • Changed by ${settings.changed_by_name}` : ''}
              {savedDateLabel ? ` • ${savedDateLabel}` : ''}
            </div>
          </div>
        </div>
      )}

      {/* Save / Validation Summary Error */}
      {submitError && (
        <div className="ps-alert ps-alert--danger" role="alert">
          <AlertCircle size={18} className="ps-alert__icon" />
          <div>{submitError}</div>
        </div>
      )}

      {/* 1. Pay Period */}
      <Card
        title="Pay Period"
        subtitle="How often guards are paid, when each pay week begins, and your site time zone."
      >
        <div className="ps-stack">
          <div className="ps-grid-2">
            <SettingField
              label="Pay frequency"
              helpText="How often guards are paid. Weekly gives one pay sheet per week, Monday to Sunday."
              tip="Weekly creates one pay sheet every 7 days. Fortnightly groups 2 weeks together. Monthly creates one pay sheet per calendar month."
              defaultLabel="Weekly"
              isModified={payFrequency !== 'weekly'}
              onReset={() => {
                setSavedSuccess(false);
                setPayFrequency('weekly');
              }}
            >
              <SegmentedControl
                ariaLabel="Pay frequency"
                fullWidth
                value={payFrequency}
                onChange={(val) => {
                  setSavedSuccess(false);
                  setPayFrequency(val);
                }}
                options={[
                  { value: 'weekly', label: 'Weekly' },
                  { value: 'fortnightly', label: 'Fortnightly' },
                  { value: 'monthly', label: 'Monthly' },
                ]}
              />
            </SettingField>

            {payFrequency === 'monthly' ? (
              <SettingField
                label="Month starts on"
                helpText="The day of the month each pay period begins (between the 1st and 28th)."
                tip="Capped at day 28 so every month, including February, always has a matching start date."
                defaultLabel="1"
                isModified={monthStartDay !== '1'}
                onReset={() => {
                  setSavedSuccess(false);
                  clearFieldError('monthStartDay');
                  setMonthStartDay('1');
                }}
                error={fieldErrors.monthStartDay}
                htmlFor="ps-month-start-day"
              >
                <NumberStepper
                  id="ps-month-start-day"
                  value={monthStartDay}
                  onChange={(val) => {
                    setSavedSuccess(false);
                    clearFieldError('monthStartDay');
                    setMonthStartDay(val);
                  }}
                  min={1}
                  max={28}
                  unit="day of month"
                  error={Boolean(fieldErrors.monthStartDay)}
                />
              </SettingField>
            ) : (
              <SettingField
                label="Week starts on"
                helpText="The first day of each pay week. Default Monday."
                tip="For example, if set to Monday, each pay week runs from Monday morning through Sunday night."
                defaultLabel="Monday"
                isModified={weekStartDay !== 'monday'}
                onReset={() => {
                  setSavedSuccess(false);
                  setWeekStartDay('monday');
                }}
              >
                <DayChips
                  mode="single"
                  value={weekStartDay}
                  onChange={(day) => {
                    setSavedSuccess(false);
                    setWeekStartDay(day);
                  }}
                />
              </SettingField>
            )}
          </div>

          <div className="ps-grid-2">
            <SettingField
              label="Time zone"
              helpText="Decides which day a shift belongs to. Keep Europe/London for UK sites."
              tip="Shift timestamps are converted into this local time zone to decide the work date and night hours. Europe/London automatically adjusts between GMT and BST."
              defaultLabel="Europe/London"
              isModified={timezone.trim() !== 'Europe/London'}
              onReset={() => {
                setSavedSuccess(false);
                clearFieldError('timezone');
                setTimezone('Europe/London');
              }}
              error={fieldErrors.timezone}
              htmlFor="ps-timezone"
            >
              <TimezoneSelect
                id="ps-timezone"
                value={timezone}
                onChange={(tz) => {
                  setSavedSuccess(false);
                  clearFieldError('timezone');
                  setTimezone(tz);
                }}
                error={Boolean(fieldErrors.timezone)}
              />
            </SettingField>

            <SettingField
              label="Currency"
              helpText="The currency shown on all pay screens (GBP)."
              tip="All pay values are stored safely in whole pence (e.g. £12.00 is stored as 1200 pence) so rounding errors never happen."
              defaultLabel="GBP"
              isModified={currency.trim().toUpperCase() !== 'GBP'}
              onReset={() => {
                setSavedSuccess(false);
                clearFieldError('currency');
                setCurrency('GBP');
              }}
              error={fieldErrors.currency}
              htmlFor="ps-currency"
            >
              <select
                id="ps-currency"
                value={currency.toUpperCase()}
                onChange={(e) => {
                  setSavedSuccess(false);
                  clearFieldError('currency');
                  setCurrency(e.target.value);
                }}
                className="ps-select"
              >
                {COMMON_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
                {!currencyInList && currency.trim() && (
                  <option value={currency.toUpperCase()}>{currency.toUpperCase()}</option>
                )}
              </select>
            </SettingField>
          </div>
        </div>
      </Card>

      {/* 2. Daily Pay */}
      <Card
        title="Daily Pay"
        subtitle="Control how live shift earnings update while guards are on duty and when the nightly daily-pay safety net runs."
      >
        <div className="ps-grid-2">
          <SettingField
            label="Live pay update mode"
            helpText="Controls how often a guard's live earned amount steps up while clocked in. In Every hour mode, the amount updates once for each completed hour on duty (and shows when the next update is due) while time on duty still ticks every second. In Every minute mode, the amount grows minute by minute."
            tip="Live amounts are computed on the fly for visibility only — they are never saved or included in a pay run, approval, export, or billing. Once a guard clocks out, their final daily pay is generated automatically within a minute."
            defaultLabel="Every hour"
            isModified={liveUpdateMode !== 'HOURLY'}
            onReset={() => {
              setSavedSuccess(false);
              setLiveUpdateMode('HOURLY');
            }}
          >
            <SegmentedControl
              ariaLabel="Live pay update mode"
              fullWidth
              value={liveUpdateMode}
              onChange={(val) => {
                setSavedSuccess(false);
                setLiveUpdateMode(val);
              }}
              options={[
                { value: 'HOURLY', label: 'Every hour' },
                { value: 'EVERY_MINUTE', label: 'Every minute' },
              ]}
            />
          </SettingField>

          <SettingField
            label="Generate daily pay at (nightly safety net)"
            helpText="Every morning at this time the system checks and calculates yesterday's pay for any shifts that were still running overnight. Guards see it as Provisional until the week is approved."
            tip="For example, at 06:00 on Tuesday morning the system totals Monday's shifts. Setting an early morning time ensures overnight shifts have finished."
            defaultLabel="06:00"
            isModified={dailyGenTime !== '06:00'}
            onReset={() => {
              setSavedSuccess(false);
              clearFieldError('dailyGenTime');
              setDailyGenTime('06:00');
            }}
            error={fieldErrors.dailyGenTime}
            htmlFor="ps-daily-gen-time"
          >
            <TimePickerInput
              id="ps-daily-gen-time"
              value={dailyGenTime}
              onChange={(val) => {
                setSavedSuccess(false);
                clearFieldError('dailyGenTime');
                setDailyGenTime(val);
              }}
              error={Boolean(fieldErrors.dailyGenTime)}
            />
          </SettingField>
        </div>
      </Card>

      {/* 3. Overtime */}
      <Card
        title="Overtime"
        subtitle="Set the default rate for extra hours worked after a shift ends."
      >
        <div className="ps-grid-2">
          <SettingField
            label="Overtime pay type"
            helpText="Fixed amount = you type the pay per overtime hour. Multiplier = the guard's hourly rate multiplied by a number (for example 1.5)."
            tip="For example, with Multiplier at 1.5, a guard on £12.00/hour earns £18.00/hour for overtime. With Fixed amount at £20.00, every guard earns £20.00/hour for overtime."
            defaultLabel="Multiplier"
            isModified={otType !== 'multiplier'}
            onReset={() => {
              setSavedSuccess(false);
              clearFieldError('otValue');
              setOtType('multiplier');
            }}
          >
            <SegmentedControl
              ariaLabel="Overtime pay type"
              fullWidth
              value={otType}
              onChange={(val) => {
                setSavedSuccess(false);
                clearFieldError('otValue');
                setOtType(val);
              }}
              options={[
                { value: 'fixed', label: 'Fixed amount per hour' },
                { value: 'multiplier', label: 'Multiplier' },
              ]}
            />
          </SettingField>

          <SettingField
            label="Overtime value"
            helpText="The amount or multiplier. Overtime means time worked after the shift ends, only when the shift allows overtime, up to the shift's overtime limit. A single guard can have a different rate in Rate Cards."
            tip="For example, if a shift ends at 18:00 with a 2-hour overtime limit and the guard clocks out at 19:30, they get 1.5 hours of overtime. You can override this default for a specific guard or site in Rate Cards."
            defaultLabel="1.5× (Multiplier)"
            isModified={isOtModified}
            onReset={() => {
              setSavedSuccess(false);
              clearFieldError('otValue');
              setOtType('multiplier');
              setOtMultiplier('1.5');
            }}
            error={fieldErrors.otValue}
            htmlFor="ps-ot-value"
          >
            {otType === 'fixed' ? (
              <MoneyInput
                id="ps-ot-value"
                symbol={currencySymbol}
                value={otPounds}
                onChange={(val) => {
                  setSavedSuccess(false);
                  clearFieldError('otValue');
                  setOtPounds(val);
                }}
                error={Boolean(fieldErrors.otValue)}
                placeholder="18.00"
              />
            ) : (
              <MultiplierInput
                id="ps-ot-value"
                value={otMultiplier}
                onChange={(val) => {
                  setSavedSuccess(false);
                  clearFieldError('otValue');
                  setOtMultiplier(val);
                }}
                error={Boolean(fieldErrors.otValue)}
                placeholder="1.5"
              />
            )}
          </SettingField>
        </div>

        {/* Live Example Box — Overtime */}
        <div className="ps-example-box" aria-live="polite">
          <div className="ps-example-box__eyebrow">
            <Sparkles size={13} />
            <span>Live example</span>
          </div>
          <div className="ps-example-box__text">
            {otExampleHourlyPence !== null && otExampleHourlyPence > 0 ? (
              <>
                A guard on <strong>{formatGbp(SAMPLE_BASE_PENCE)}/hour</strong> working{' '}
                <strong>2 hours</strong> after the shift ends gets{' '}
                <strong>{formatGbp(otExampleHourlyPence * 2)}</strong>{' '}
                <span style={{ color: 'var(--color-text-muted)' }}>
                  ({formatGbp(otExampleHourlyPence)}/hour).
                </span>
              </>
            ) : (
              <span style={{ color: 'var(--color-text-muted)' }}>
                Enter a valid overtime {otType === 'fixed' ? 'hourly amount' : 'multiplier'} above to
                preview what a guard on {formatGbp(SAMPLE_BASE_PENCE)}/hour earns for 2 hours of
                overtime.
              </span>
            )}
          </div>
        </div>
      </Card>

      {/* 4. Night / Weekend / Bank Holiday Pay */}
      <Card
        title="Night / Weekend / Bank Holiday Pay"
        subtitle="Optional higher pay rates for unsocial hours. Only the highest single rate applies to any minute."
      >
        <div className="ps-stack">
          <p
            style={{
              fontSize: '13px',
              color: 'var(--color-text-muted)',
              lineHeight: 1.5,
              margin: 0,
            }}
          >
            Each premium has an on/off toggle, a pay type (fixed amount per hour or multiplier) and a
            value. Hours that fall in this time are paid at this rate instead of the normal rate. If
            two rates apply to the same minute (for example overtime at night), only the higher one is
            used. They are never added together.
          </p>

          {/* Night Pay */}
          <div className="ps-subpanel">
            <div className="ps-subpanel__head">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <span className="ps-subpanel__title">Night Pay</span>
                  {!nightEnabled && (
                    <div className="ps-field__default-hint">
                      <span>Default: On</span>
                      <button
                        type="button"
                        className="ps-reset-btn"
                        onClick={() => {
                          setSavedSuccess(false);
                          setNightEnabled(true);
                        }}
                      >
                        Reset
                      </button>
                    </div>
                  )}
                </div>
                <div className="ps-subpanel__desc">
                  Applies to shift minutes worked inside your night hours window.
                </div>
              </div>

              <ToggleSwitch
                label="Night Pay"
                checked={nightEnabled}
                onChange={(next) => {
                  setSavedSuccess(false);
                  clearFieldError('nightValue');
                  clearFieldError('nightHours');
                  setNightEnabled(next);
                }}
              />
            </div>

            {!nightEnabled ? (
              <div className="ps-subpanel__off-note">
                Night Pay is turned off — night hours are paid at the guard&apos;s normal hourly rate.
              </div>
            ) : (
              <div className="ps-grid-3">
                <SettingField
                  label="Pay type"
                  helpText="Choose a fixed hourly amount or a multiplier of the guard's normal rate."
                  tip="Fixed amount pays every guard the same rate during night hours. Multiplier scales each guard's normal hourly rate (e.g. 1.25×)."
                  defaultLabel="Multiplier"
                  isModified={nightType !== 'multiplier'}
                  onReset={() => {
                    setSavedSuccess(false);
                    clearFieldError('nightValue');
                    setNightType('multiplier');
                  }}
                >
                  <SegmentedControl
                    ariaLabel="Night pay type"
                    fullWidth
                    value={nightType}
                    onChange={(val) => {
                      setSavedSuccess(false);
                      clearFieldError('nightValue');
                      setNightType(val);
                    }}
                    options={[
                      { value: 'fixed', label: 'Fixed £/hr' },
                      { value: 'multiplier', label: 'Multiplier' },
                    ]}
                  />
                </SettingField>

                <SettingField
                  label="Night pay value"
                  helpText={
                    nightType === 'fixed'
                      ? 'The hourly amount paid for minutes inside night hours.'
                      : 'Multiplied by the guard’s normal hourly rate during night hours.'
                  }
                  tip="For example, 1.25× on a £12.00/hour guard pays £15.00/hour for night minutes. Leave at 1.0× if night shifts pay the normal rate."
                  defaultLabel="1.0× (Multiplier)"
                  isModified={isNightValueModified}
                  onReset={() => {
                    setSavedSuccess(false);
                    clearFieldError('nightValue');
                    setNightType('multiplier');
                    setNightMultiplier('1.0');
                  }}
                  error={fieldErrors.nightValue}
                  htmlFor="ps-night-value"
                >
                  {nightType === 'fixed' ? (
                    <MoneyInput
                      id="ps-night-value"
                      symbol={currencySymbol}
                      value={nightPounds}
                      onChange={(val) => {
                        setSavedSuccess(false);
                        clearFieldError('nightValue');
                        setNightPounds(val);
                      }}
                      error={Boolean(fieldErrors.nightValue)}
                      placeholder="14.00"
                    />
                  ) : (
                    <MultiplierInput
                      id="ps-night-value"
                      value={nightMultiplier}
                      onChange={(val) => {
                        setSavedSuccess(false);
                        clearFieldError('nightValue');
                        setNightMultiplier(val);
                      }}
                      error={Boolean(fieldErrors.nightValue)}
                      placeholder="1.0"
                    />
                  )}
                </SettingField>

                <SettingField
                  label="Night hours"
                  helpText="The start and end time that count as night, for example 22:00 to 06:00."
                  tip="Overnight windows like 22:00 to 06:00 automatically wrap past midnight. Only paid minutes inside this window use the night rate."
                  defaultLabel="22:00 to 06:00"
                  isModified={nightStart !== '22:00' || nightEnd !== '06:00'}
                  onReset={() => {
                    setSavedSuccess(false);
                    clearFieldError('nightHours');
                    setNightStart('22:00');
                    setNightEnd('06:00');
                  }}
                  error={fieldErrors.nightHours}
                >
                  <div className="ps-time-pair">
                    <div>
                      <label htmlFor="ps-night-start" className="ps-time-sublabel">
                        From
                      </label>
                      <TimePickerInput
                        id="ps-night-start"
                        value={nightStart}
                        onChange={(val) => {
                          setSavedSuccess(false);
                          clearFieldError('nightHours');
                          setNightStart(val);
                        }}
                        error={Boolean(fieldErrors.nightHours)}
                      />
                    </div>
                    <div>
                      <label htmlFor="ps-night-end" className="ps-time-sublabel">
                        To
                      </label>
                      <TimePickerInput
                        id="ps-night-end"
                        value={nightEnd}
                        onChange={(val) => {
                          setSavedSuccess(false);
                          clearFieldError('nightHours');
                          setNightEnd(val);
                        }}
                        error={Boolean(fieldErrors.nightHours)}
                      />
                    </div>
                  </div>
                </SettingField>
              </div>
            )}
          </div>

          {/* Weekend Pay */}
          <div className="ps-subpanel">
            <div className="ps-subpanel__head">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <span className="ps-subpanel__title">Weekend Pay</span>
                  {!weekendEnabled && (
                    <div className="ps-field__default-hint">
                      <span>Default: On</span>
                      <button
                        type="button"
                        className="ps-reset-btn"
                        onClick={() => {
                          setSavedSuccess(false);
                          setWeekendEnabled(true);
                        }}
                      >
                        Reset
                      </button>
                    </div>
                  )}
                </div>
                <div className="ps-subpanel__desc">
                  Applies to shift minutes falling on the weekend days you choose.
                </div>
              </div>

              <ToggleSwitch
                label="Weekend Pay"
                checked={weekendEnabled}
                onChange={(next) => {
                  setSavedSuccess(false);
                  clearFieldError('weekendValue');
                  setWeekendEnabled(next);
                }}
              />
            </div>

            {!weekendEnabled ? (
              <div className="ps-subpanel__off-note">
                Weekend Pay is turned off — weekend shifts are paid at the guard&apos;s normal hourly
                rate.
              </div>
            ) : (
              <div className="ps-stack">
                <div className="ps-grid-2">
                  <SettingField
                    label="Pay type"
                    helpText="Choose a fixed hourly amount or a multiplier of the guard's normal rate."
                    tip="Fixed amount pays every guard the same rate on weekends. Multiplier scales each guard's normal hourly rate."
                    defaultLabel="Multiplier"
                    isModified={weekendType !== 'multiplier'}
                    onReset={() => {
                      setSavedSuccess(false);
                      clearFieldError('weekendValue');
                      setWeekendType('multiplier');
                    }}
                  >
                    <SegmentedControl
                      ariaLabel="Weekend pay type"
                      fullWidth
                      value={weekendType}
                      onChange={(val) => {
                        setSavedSuccess(false);
                        clearFieldError('weekendValue');
                        setWeekendType(val);
                      }}
                      options={[
                        { value: 'fixed', label: 'Fixed amount per hour' },
                        { value: 'multiplier', label: 'Multiplier' },
                      ]}
                    />
                  </SettingField>

                  <SettingField
                    label="Weekend pay value"
                    helpText={
                      weekendType === 'fixed'
                        ? 'The hourly amount paid on selected weekend days.'
                        : 'Multiplied by the guard’s normal hourly rate on selected weekend days.'
                    }
                    tip="For example, 1.25× on a £12.00/hour guard pays £15.00/hour on weekend days. Leave at 1.0× if weekends pay the normal rate."
                    defaultLabel="1.0× (Multiplier)"
                    isModified={isWeekendValueModified}
                    onReset={() => {
                      setSavedSuccess(false);
                      clearFieldError('weekendValue');
                      setWeekendType('multiplier');
                      setWeekendMultiplier('1.0');
                    }}
                    error={fieldErrors.weekendValue}
                    htmlFor="ps-weekend-value"
                  >
                    {weekendType === 'fixed' ? (
                      <MoneyInput
                        id="ps-weekend-value"
                        symbol={currencySymbol}
                        value={weekendPounds}
                        onChange={(val) => {
                          setSavedSuccess(false);
                          clearFieldError('weekendValue');
                          setWeekendPounds(val);
                        }}
                        error={Boolean(fieldErrors.weekendValue)}
                        placeholder="15.00"
                      />
                    ) : (
                      <MultiplierInput
                        id="ps-weekend-value"
                        value={weekendMultiplier}
                        onChange={(val) => {
                          setSavedSuccess(false);
                          clearFieldError('weekendValue');
                          setWeekendMultiplier(val);
                        }}
                        error={Boolean(fieldErrors.weekendValue)}
                        placeholder="1.0"
                      />
                    )}
                  </SettingField>
                </div>

                <SettingField
                  label="Weekend days"
                  helpText="Which days count as weekend."
                  tip="Tap days to select or deselect them. Standard UK weekend days are Saturday and Sunday."
                  defaultLabel="Sat, Sun"
                  isModified={!sameStringSet(weekendDays, DEFAULT_WEEKEND_DAYS)}
                  onReset={() => {
                    setSavedSuccess(false);
                    setWeekendDays(DEFAULT_WEEKEND_DAYS);
                  }}
                >
                  <DayChips
                    mode="multiple"
                    value={weekendDays}
                    onChange={(days) => {
                      setSavedSuccess(false);
                      setWeekendDays(days);
                    }}
                  />
                </SettingField>
              </div>
            )}
          </div>

          {/* Bank Holiday Pay */}
          <div className="ps-subpanel">
            <div className="ps-subpanel__head">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <span className="ps-subpanel__title">Bank Holiday Pay</span>
                  {!bhEnabled && (
                    <div className="ps-field__default-hint">
                      <span>Default: On</span>
                      <button
                        type="button"
                        className="ps-reset-btn"
                        onClick={() => {
                          setSavedSuccess(false);
                          setBhEnabled(true);
                        }}
                      >
                        Reset
                      </button>
                    </div>
                  )}
                </div>
                <div className="ps-subpanel__desc">
                  Applies on the specific bank holiday dates listed below.
                </div>
              </div>

              <ToggleSwitch
                label="Bank Holiday Pay"
                checked={bhEnabled}
                onChange={(next) => {
                  setSavedSuccess(false);
                  clearFieldError('bhValue');
                  setBhEnabled(next);
                }}
              />
            </div>

            {!bhEnabled ? (
              <div className="ps-subpanel__off-note">
                Bank Holiday Pay is turned off
                {bhDates.length > 0 ? ` (${bhDates.length} saved dates kept)` : ''} — bank holidays
                are paid at the guard&apos;s normal hourly rate.
              </div>
            ) : (
              <div className="ps-stack">
                <div className="ps-grid-2">
                  <SettingField
                    label="Pay type"
                    helpText="Choose a fixed hourly amount or a multiplier of the guard's normal rate."
                    tip="Fixed amount pays every guard the same rate on bank holidays. Multiplier scales each guard's normal hourly rate (e.g. 2.0×)."
                    defaultLabel="Multiplier"
                    isModified={bhType !== 'multiplier'}
                    onReset={() => {
                      setSavedSuccess(false);
                      clearFieldError('bhValue');
                      setBhType('multiplier');
                    }}
                  >
                    <SegmentedControl
                      ariaLabel="Bank holiday pay type"
                      fullWidth
                      value={bhType}
                      onChange={(val) => {
                        setSavedSuccess(false);
                        clearFieldError('bhValue');
                        setBhType(val);
                      }}
                      options={[
                        { value: 'fixed', label: 'Fixed amount per hour' },
                        { value: 'multiplier', label: 'Multiplier' },
                      ]}
                    />
                  </SettingField>

                  <SettingField
                    label="Bank holiday pay value"
                    helpText={
                      bhType === 'fixed'
                        ? 'The hourly amount paid on bank holiday dates.'
                        : 'Multiplied by the guard’s normal hourly rate on bank holiday dates.'
                    }
                    tip="For example, 2.0× on a £12.00/hour guard pays £24.00/hour on bank holidays."
                    defaultLabel="1.0× (Multiplier)"
                    isModified={isBhValueModified}
                    onReset={() => {
                      setSavedSuccess(false);
                      clearFieldError('bhValue');
                      setBhType('multiplier');
                      setBhMultiplier('1.0');
                    }}
                    error={fieldErrors.bhValue}
                    htmlFor="ps-bh-value"
                  >
                    {bhType === 'fixed' ? (
                      <MoneyInput
                        id="ps-bh-value"
                        symbol={currencySymbol}
                        value={bhPounds}
                        onChange={(val) => {
                          setSavedSuccess(false);
                          clearFieldError('bhValue');
                          setBhPounds(val);
                        }}
                        error={Boolean(fieldErrors.bhValue)}
                        placeholder="20.00"
                      />
                    ) : (
                      <MultiplierInput
                        id="ps-bh-value"
                        value={bhMultiplier}
                        onChange={(val) => {
                          setSavedSuccess(false);
                          clearFieldError('bhValue');
                          setBhMultiplier(val);
                        }}
                        error={Boolean(fieldErrors.bhValue)}
                        placeholder="1.0"
                      />
                    )}
                  </SettingField>
                </div>

                <SettingField
                  label="Bank holidays"
                  helpText="Dates that count as bank holidays. Add them one by one."
                  tip="Open the calendar and click each UK bank holiday date to add it. Click the × on a date chip any time to remove it."
                  defaultLabel="None"
                  isModified={bhDates.length > 0}
                  onReset={() => {
                    setSavedSuccess(false);
                    setBhDates([]);
                  }}
                >
                  <BankHolidayPicker
                    dates={bhDates}
                    onToggleDate={toggleBankHolidayDate}
                    onRemoveDate={removeBankHolidayDate}
                  />
                </SettingField>
              </div>
            )}
          </div>
        </div>

        {/* Live Example Box — Premiums */}
        <div className="ps-example-box" aria-live="polite">
          <div className="ps-example-box__eyebrow">
            <Sparkles size={13} />
            <span>Live example (guard on {formatGbp(SAMPLE_BASE_PENCE)}/hour, 8-hour shift)</span>
          </div>

          <div className="ps-example-box__list">
            <div>
              <strong>Night shift ({nightStart}–{nightEnd}):</strong>{' '}
              {!nightEnabled ? (
                <span>
                  Off — gets normal pay of <strong>{formatGbp(SAMPLE_BASE_PENCE * 8)}</strong> (
                  {formatGbp(SAMPLE_BASE_PENCE)}/hour).
                </span>
              ) : nightExampleHourlyPence !== null ? (
                <span>
                  Gets <strong>{formatGbp(nightExampleHourlyPence * 8)}</strong> (
                  {formatGbp(nightExampleHourlyPence)}/hour).
                </span>
              ) : (
                <span style={{ color: 'var(--color-text-muted)' }}>
                  Enter a valid night rate above to preview.
                </span>
              )}
            </div>

            <div>
              <strong>Weekend shift:</strong>{' '}
              {!weekendEnabled ? (
                <span>
                  Off — gets normal pay of <strong>{formatGbp(SAMPLE_BASE_PENCE * 8)}</strong> (
                  {formatGbp(SAMPLE_BASE_PENCE)}/hour).
                </span>
              ) : weekendExampleHourlyPence !== null ? (
                <span>
                  Gets <strong>{formatGbp(weekendExampleHourlyPence * 8)}</strong> (
                  {formatGbp(weekendExampleHourlyPence)}/hour).
                </span>
              ) : (
                <span style={{ color: 'var(--color-text-muted)' }}>
                  Enter a valid weekend rate above to preview.
                </span>
              )}
            </div>

            <div>
              <strong>Bank holiday shift:</strong>{' '}
              {!bhEnabled ? (
                <span>
                  Off — gets normal pay of <strong>{formatGbp(SAMPLE_BASE_PENCE * 8)}</strong> (
                  {formatGbp(SAMPLE_BASE_PENCE)}/hour).
                </span>
              ) : bhExampleHourlyPence !== null ? (
                <span>
                  Gets <strong>{formatGbp(bhExampleHourlyPence * 8)}</strong> (
                  {formatGbp(bhExampleHourlyPence)}/hour).
                </span>
              ) : (
                <span style={{ color: 'var(--color-text-muted)' }}>
                  Enter a valid bank holiday rate above to preview.
                </span>
              )}
            </div>
          </div>

          {highestEnabledPremiumPence !== null && otExampleHourlyPence !== null && (
            <div className="ps-example-box__rule">
              <strong>Highest rate wins:</strong> If overtime ({formatGbp(otExampleHourlyPence)}
              /hour) and a premium ({formatGbp(highestEnabledPremiumPence)}/hour) overlap on the same
              minute, the guard gets{' '}
              <strong>
                {formatGbp(Math.max(otExampleHourlyPence, highestEnabledPremiumPence))}/hour
              </strong>{' '}
              (never added together).
            </div>
          )}
        </div>
      </Card>

      {/* 5. Leave Pay */}
      <Card
        title="Leave Pay"
        subtitle="Choose whether each approved leave type is Paid or Unpaid."
      >
        <div className="ps-stack">
          <p
            style={{
              fontSize: '13px',
              color: 'var(--color-text-muted)',
              lineHeight: 1.5,
              margin: 0,
            }}
          >
            For each leave type a Paid / Unpaid toggle. Paid: the guard gets the pay for the shift
            hours planned that day. Unpaid: no pay, and it shows as unpaid leave (not as absence).
          </p>

          {leaveRules.length === 0 ? (
            <div style={{ fontSize: '13.5px', color: 'var(--color-text-muted)' }}>
              No leave types are configured yet.
            </div>
          ) : (
            <div className="ps-leave-grid">
              {leaveRules.map((rule) => {
                const defaultPaid = rule.leave_type_key.toLowerCase() !== 'unpaid';
                const isModified = rule.is_paid !== defaultPaid;
                return (
                  <div key={rule.leave_type_id} className="ps-leave-item">
                    <SettingField
                      label={rule.leave_type_name}
                      helpText={
                        rule.is_paid
                          ? 'Paid: guard receives pay for the shift hours planned that day.'
                          : 'Unpaid: no pay, and it shows as unpaid leave (not as absence).'
                      }
                      tip={`Applies to approved ${rule.leave_type_name} days. Half-day leave pays half of that day's planned shift hours when Paid is chosen.`}
                      defaultLabel={defaultPaid ? 'Paid' : 'Unpaid'}
                      isModified={isModified}
                      onReset={() => toggleLeavePaid(rule.leave_type_id, defaultPaid)}
                    >
                      <SegmentedControl
                        ariaLabel={`${rule.leave_type_name} pay status`}
                        value={rule.is_paid ? 'paid' : 'unpaid'}
                        onChange={(val) => toggleLeavePaid(rule.leave_type_id, val === 'paid')}
                        options={[
                          { value: 'paid', label: 'Paid' },
                          { value: 'unpaid', label: 'Unpaid' },
                        ]}
                      />
                    </SettingField>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Card>

      {/* 6. Pay Queries */}
      <Card
        title="Pay Queries"
        subtitle="Manage how guards reopen resolved pay queries and whether open queries pause approval."
      >
        <div className="ps-grid-2">
          <SettingField
            label="Days a guard can reopen a query"
            helpText="How long after a query is resolved the guard can reopen it. Default 7 days."
            tip="For example, if set to 7 days and a query is resolved on 1 June, the guard can reopen it until 8 June. Set to 0 to stop resolved queries from being reopened."
            defaultLabel="7 days"
            isModified={queryReopenDays !== '7'}
            onReset={() => {
              setSavedSuccess(false);
              clearFieldError('queryReopenDays');
              setQueryReopenDays('7');
            }}
            error={fieldErrors.queryReopenDays}
            htmlFor="ps-query-reopen-days"
          >
            <NumberStepper
              id="ps-query-reopen-days"
              value={queryReopenDays}
              onChange={(val) => {
                setSavedSuccess(false);
                clearFieldError('queryReopenDays');
                setQueryReopenDays(val);
              }}
              min={0}
              max={365}
              unit="days"
              error={Boolean(fieldErrors.queryReopenDays)}
            />
          </SettingField>

          <SettingField
            label="Block approval while queries are open"
            helpText="When on, a pay week cannot be approved while any query for it is open. Default off."
            tip="Turn this on if payroll admins must resolve every guard pay query before approving and locking a pay week."
            defaultLabel="Off"
            isModified={blockApprovalOpenQueries !== false}
            onReset={() => {
              setSavedSuccess(false);
              setBlockApprovalOpenQueries(false);
            }}
            htmlFor="ps-block-open-queries"
          >
            <div className="ps-switch-row">
              <span style={{ fontSize: '13.5px', fontWeight: 500, color: 'var(--color-text)' }}>
                {blockApprovalOpenQueries
                  ? 'Open queries block week approval'
                  : 'Allow approval even with open queries'}
              </span>
              <ToggleSwitch
                id="ps-block-open-queries"
                label="Block approval while queries are open"
                checked={blockApprovalOpenQueries}
                onChange={(next) => {
                  setSavedSuccess(false);
                  setBlockApprovalOpenQueries(next);
                }}
              />
            </div>
          </SettingField>
        </div>
      </Card>

      {/* 7. Collapsed Advanced Section */}
      <div className="ps-advanced">
        <button
          type="button"
          className="ps-advanced__toggle"
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((prev) => !prev)}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '15px', fontWeight: 700 }}>Advanced</span>
              <span className="ps-version-pill">
                {blockingExceptions.length === ALL_EXCEPTION_KEYS.length
                  ? 'All 10 approval checks on (Default)'
                  : `${blockingExceptions.length} of ${ALL_EXCEPTION_KEYS.length} approval checks on`}
              </span>
            </div>
            <div style={{ fontSize: '13px', color: 'var(--color-text-muted)', marginTop: '2px' }}>
              Rarely changed rules for which payroll warnings block pay week approval.
            </div>
          </div>
          {advancedOpen ? (
            <ChevronUp size={18} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
          ) : (
            <ChevronDown size={18} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
          )}
        </button>

        {advancedOpen && (
          <div className="ps-advanced__body">
            <SettingField
              label="Warnings that block approving a pay week"
              helpText="Any warning turned on below must be reviewed or fixed before a pay week can be approved."
              tip="By default all 10 warnings block approval so mistakes are caught before wages are finalised. Only turn one off if you want admins to approve pay weeks without resolving that warning."
              defaultLabel="All 10 on"
              isModified={!sameStringSet(blockingExceptions, ALL_EXCEPTION_KEYS)}
              onReset={() => {
                setSavedSuccess(false);
                setBlockingExceptions(ALL_EXCEPTION_KEYS);
              }}
            >
              <div className="ps-exception-grid">
                {EXCEPTION_OPTIONS.map((ex) => {
                  const enabled = blockingExceptions.includes(ex.key);
                  return (
                    <div key={ex.key} className="ps-exception-item">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--color-text)' }}>
                          {ex.label}
                        </div>
                        <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginTop: '2px' }}>
                          {ex.description}
                        </div>
                      </div>
                      <ToggleSwitch
                        label={ex.label}
                        checked={enabled}
                        onChange={() => toggleBlockingException(ex.key)}
                      />
                    </div>
                  );
                })}
              </div>
            </SettingField>
          </div>
        )}
      </div>

      {/* Sticky Bottom Save / Discard Bar when Dirty */}
      {isDirty && (
        <div className="ps-sticky-bar" role="region" aria-label="Unsaved payroll settings changes">
          <div className="ps-sticky-bar__status">
            <span className="ps-sticky-bar__dot" />
            <span>You have unsaved changes</span>
          </div>

          <div className="ps-sticky-bar__controls">
            <input
              type="text"
              value={changeReason}
              onChange={(e) => setChangeReason(e.target.value)}
              placeholder="Optional note for audit log..."
              aria-label="Optional note for audit log"
              className="ps-sticky-bar__note"
              maxLength={500}
            />

            <div className="ps-sticky-bar__actions">
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={handleDiscard}
                disabled={saving}
                leftIcon={<RotateCcw size={15} />}
              >
                Discard
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                isLoading={saving}
                leftIcon={<Save size={15} />}
              >
                Save
              </Button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
};
