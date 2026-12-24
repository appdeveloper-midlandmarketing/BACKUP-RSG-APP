export type PayFrequency = 'weekly' | 'fortnightly' | 'monthly';

export type WeekdayName =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday';

export type RateType = 'fixed' | 'multiplier';

export type LivePayUpdateMode = 'HOURLY' | 'EVERY_MINUTE';

export type LiveRateKind = 'normal' | 'overtime' | 'night' | 'weekend' | 'bank_holiday' | 'none';

export type LiveGuardState = 'EARNING' | 'WAITING_FOR_CLOCK_OUT';

export type DailyPayRowStatus =
  | 'LIVE'
  | 'FINAL'
  | 'PENDING_REVIEW'
  | 'NOT_STARTED'
  | 'ON_LEAVE'
  | 'ABSENT';

export interface RateRuleConfig {
  type: RateType;
  rate_pence: number | null;
  multiplier: number | null;
}

export interface PremiumRuleConfig extends RateRuleConfig {
  enabled: boolean;
}

export interface LeavePayRule {
  id: string;
  leave_type_id: string;
  leave_type_key: string;
  leave_type_name: string;
  is_paid: boolean;
  updated_by: string | null;
  updated_at: string;
}

export interface PayrollSettings {
  id: string;
  version: number;
  pay_frequency: PayFrequency;
  week_start_day: WeekdayName;
  month_start_day: number;
  timezone: string;
  currency: string;
  daily_pay_generation_time: string;
  live_update_mode: LivePayUpdateMode;
  query_reopen_days: number;
  block_approval_with_open_queries: boolean;
  overtime_mode: 'after_scheduled_end';
  default_overtime: RateRuleConfig;
  night_premium: PremiumRuleConfig & {
    window_start: string;
    window_end: string;
  };
  weekend_premium: PremiumRuleConfig & {
    days: WeekdayName[];
  };
  bank_holiday_premium: PremiumRuleConfig & {
    dates: string[];
  };
  blocking_exception_types: string[];
  leave_pay_rules: LeavePayRule[];
  changed_by: string | null;
  changed_by_name?: string | null;
  reason: string | null;
  created_at: string;
}

export interface UpdatePayrollSettingsPayload {
  request_id: string;
  pay_frequency: PayFrequency;
  week_start_day: WeekdayName;
  month_start_day: number;
  timezone: string;
  currency: string;
  daily_pay_generation_time: string;
  live_update_mode: LivePayUpdateMode;
  query_reopen_days: number;
  block_approval_with_open_queries: boolean;
  overtime_mode: 'after_scheduled_end';
  default_overtime: RateRuleConfig;
  night_premium: PremiumRuleConfig & {
    window_start: string;
    window_end: string;
  };
  weekend_premium: PremiumRuleConfig & {
    days: WeekdayName[];
  };
  bank_holiday_premium: PremiumRuleConfig & {
    dates: string[];
  };
  blocking_exception_types: string[];
  leave_pay_rules: Array<{ leave_type_id: string; is_paid: boolean }>;
  reason?: string | null;
}

export interface EmployeeRateCard {
  id: string;
  user_id: string;
  hourly_rate_pence: number;
  overtime_type: RateType | null;
  overtime_rate_pence: number | null;
  overtime_multiplier: number | null;
  effective_from: string;
  effective_to: string | null;
  computed_effective_to?: string | null;
  status?: 'active' | 'upcoming' | 'superseded';
  reason: string;
  created_by: string | null;
  created_by_name?: string | null;
  request_id: string;
  created_at: string;
}

export interface BranchOption {
  id: string;
  name: string;
  client_id: string | null;
  client_name: string | null;
  label: string;
  is_active: boolean;
}

export interface EmployeeBranchSummary {
  id: string;
  name: string;
  client_name: string | null;
}

export interface BranchRateOverride {
  id: string;
  branch_id: string;
  branch_name?: string | null;
  branch_client_name?: string | null;
  user_id: string | null;
  user_name?: string | null;
  hourly_rate_pence: number | null;
  overtime_type: RateType | null;
  overtime_rate_pence: number | null;
  overtime_multiplier: number | null;
  effective_from: string;
  effective_to: string | null;
  computed_effective_to?: string | null;
  status?: 'active' | 'upcoming' | 'superseded';
  reason: string;
  created_by: string | null;
  created_by_name?: string | null;
  request_id: string;
  created_at: string;
}

export interface EmployeeRateSummary {
  user_id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  position: string | null;
  branch_id: string | null;
  branch_name: string | null;
  current_branches?: EmployeeBranchSummary[];
  has_rate: boolean;
  current_rate: EmployeeRateCard | null;
  active_branch_overrides: BranchRateOverride[];
  upcoming_rate: EmployeeRateCard | null;
  history_count: number;
}

export interface EmployeeRateHistoryResponse {
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
    status: string;
    branch_id: string | null;
    branch_name: string | null;
  };
  as_of: string;
  current_rate: EmployeeRateCard | null;
  employee_rates: EmployeeRateCard[];
  branch_overrides: BranchRateOverride[];
}

// ──────────────────────────────────────────────────────────────────────────────
// PHASE C & D: PERIODS, RUNS, DAILY PAY, EXCEPTIONS, ADJUSTMENTS, TICKETS
// ──────────────────────────────────────────────────────────────────────────────

export type PayrollPeriodStatus = 'OPEN' | 'IN_REVIEW' | 'APPROVED' | 'LOCKED';

export type PayrollUiStage = 'WEEK_RUNNING' | 'CHECK' | 'APPROVED';

export interface PayrollApprovalChecklist {
  can_approve: boolean;
  has_current_run: boolean;
  blocking_exceptions_count: number;
  open_queries_count: number;
  block_approval_with_open_queries: boolean;
  data_changed_since_last_check: boolean;
  reasons: ApprovalRefusalReason[];
}

export type PayrollDailyPayStatus =
  | 'PROVISIONAL'
  | 'PENDING_REVIEW'
  | 'IN_PROGRESS'
  | 'APPROVED'
  | 'LOCKED';

export type PayrollStoredLineType =
  | 'REGULAR'
  | 'OVERTIME'
  | 'PREMIUM'
  | 'PAID_LEAVE'
  | 'UNPAID_LEAVE'
  | 'ABSENT'
  | 'ADJUSTMENT';

export type PayrollExceptionStatus = 'open' | 'resolved' | 'ignored';

export type PayrollExceptionResolveAction =
  | 'set_payable_time'
  | 'mark_unpaid'
  | 'confirm_unpaid'
  | 'approve'
  | 'approve_overtime'
  | 'ignore'
  | 'assign';

export type PayrollAdjustmentType =
  | 'TIME_CORRECTION'
  | 'BONUS'
  | 'DEDUCTION'
  | 'PREVIOUS_PERIOD_CORRECTION'
  | 'ADVANCE_REPAYMENT';

export type PayrollTicketCategory =
  | 'missing_hours'
  | 'wrong_rate'
  | 'overtime_not_paid'
  | 'leave_pay'
  | 'deduction'
  | 'other';

export type PayrollTicketStatus =
  | 'OPEN'
  | 'IN_REVIEW'
  | 'ANSWERED'
  | 'RESOLVED'
  | 'REOPENED';

export type PayrollTicketOutcome =
  | 'NO_CHANGE'
  | 'ADJUSTMENT_CREATED'
  | 'ATTENDANCE_CORRECTED'
  | 'OTHER';

export interface PayrollChangedDateSummary {
  user_id: string;
  user_name?: string | null;
  work_date: string;
  previous_status: PayrollDailyPayStatus | null;
  new_status: PayrollDailyPayStatus;
  previous_gross_pence: number;
  new_gross_pence: number;
  previous_paid_minutes: number;
  new_paid_minutes: number;
}

export interface PayrollRunTotals {
  guard_count: number;
  day_count: number;
  total_paid_minutes: number;
  total_gross_pence: number;
  exception_count: number;
}

export interface PayrollRunSummary {
  id: string;
  period_id: string;
  run_number: number;
  calculated_at: string;
  calculated_by: string;
  calculated_by_name?: string | null;
  input_hash: string;
  warnings: string[];
  totals: PayrollRunTotals;
  changed_dates: PayrollChangedDateSummary[];
  is_current: boolean;
  request_id: string | null;
}

export interface PayrollStoredLine {
  id: string;
  run_id: string;
  period_id: string;
  user_id: string;
  user_name?: string | null;
  work_date: string;
  attendance_id: string | null;
  shift_id: string | null;
  branch_id: string | null;
  adjustment_id: string | null;
  line_type: PayrollStoredLineType;
  premium_kind: 'night' | 'weekend' | 'bank_holiday' | null;
  minutes: number;
  rate_pence: number;
  amount_pence: number;
  is_manual: boolean;
  note: string | null;
  created_at: string;
}

export interface PayrollRunDetail extends PayrollRunSummary {
  rules_snapshot: {
    settings: PayrollSettings;
    employee_rates: EmployeeRateCard[];
    branch_rates: BranchRateOverride[];
  };
  lines: PayrollStoredLine[];
}

export interface PayrollPeriod {
  id: string;
  start_date: string;
  end_date: string;
  pay_frequency: PayFrequency;
  status: PayrollPeriodStatus;
  current_run_id: string | null;
  approved_by: string | null;
  approved_at: string | null;
  locked_by: string | null;
  locked_at: string | null;
  unlocked_by?: string | null;
  unlocked_at?: string | null;
  unlock_reason?: string | null;
  data_changed_after_approval?: boolean;
  data_changed_details?: string[] | null;
  data_changed_detected_at?: string | null;
  created_at: string;
  updated_at: string;
  current_run?: PayrollRunSummary | null;
  open_exception_count?: number;
  open_queries_count?: number;
  daily_totals_pence?: number;
  changed_day_count?: number;
}

export interface PayrollPeriodGuardSummary {
  user_id: string;
  user_name: string | null;
  regular_minutes: number;
  overtime_minutes: number;
  premium_minutes: number;
  paid_leave_minutes: number;
  unpaid_leave_minutes: number;
  absent_minutes: number;
  adjustment_minutes: number;
  total_paid_minutes: number;
  regular_pence: number;
  overtime_pence: number;
  premium_pence: number;
  paid_leave_pence: number;
  adjustment_pence: number;
  total_gross_pence: number;
  daily_records_gross_pence: number;
}

export interface PayrollPeriodSummaryResponse {
  period: PayrollPeriod;
  current_run: PayrollRunSummary | null;
  guards: PayrollPeriodGuardSummary[];
  daily_totals: Array<{
    work_date: string;
    total_paid_minutes: number;
    total_gross_pence: number;
    differs_count: number;
  }>;
  weekly_total_pence: number;
  sum_of_daily_records_pence: number;
  open_exception_count: number;
  open_queries_count: number;
  adjustments_count: number;
  approval_checklist?: PayrollApprovalChecklist;
}

export interface PayrollDailyPayRecord {
  id: string;
  user_id: string;
  user_name?: string | null;
  work_date: string;
  period_id: string;
  status: PayrollDailyPayStatus;
  regular_minutes: number;
  overtime_minutes: number;
  premium_minutes: number;
  paid_leave_minutes: number;
  unpaid_leave_minutes: number;
  absent_minutes: number;
  adjustment_minutes: number;
  total_paid_minutes: number;
  regular_pence: number;
  overtime_pence: number;
  premium_pence: number;
  paid_leave_pence: number;
  adjustment_pence: number;
  total_gross_pence: number;
  lines: Array<{
    line_type: PayrollStoredLineType;
    premium_kind?: 'night' | 'weekend' | 'bank_holiday' | null;
    attendance_id?: string | null;
    shift_id?: string | null;
    branch_id?: string | null;
    adjustment_id?: string | null;
    minutes: number;
    rate_pence: number;
    amount_pence: number;
    is_manual?: boolean;
    note?: string | null;
  }>;
  notes: string[];
  explanation: string[];
  differs_from_calculation: boolean;
  last_calculated_gross_pence: number | null;
  generated_at: string;
  generated_by: string;
  generated_by_name: string | null;
  request_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface PayrollExceptionRecord {
  id: string;
  period_id: string;
  period_start_date?: string | null;
  period_end_date?: string | null;
  run_id: string | null;
  user_id: string;
  user_name?: string | null;
  work_date: string;
  attendance_id: string | null;
  shift_id: string | null;
  branchTimeZone?: string | null;
  branch_timezone?: string | null;
  type: string;
  blocking: boolean;
  message: string;
  status: PayrollExceptionStatus;
  owner_id: string | null;
  owner_name?: string | null;
  resolution: string | null;
  resolution_note: string | null;
  adjustment_id: string | null;
  resolved_by: string | null;
  resolved_by_name?: string | null;
  resolved_at: string | null;
  request_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface PayrollAdjustmentRecord {
  id: string;
  period_id: string;
  original_period_id: string | null;
  routed_to_next_open_period?: boolean;
  user_id: string;
  user_name?: string | null;
  work_date: string | null;
  attendance_id: string | null;
  type: PayrollAdjustmentType;
  minutes: number | null;
  amount_pence: number | null;
  payable_start_at: string | null;
  payable_end_at: string | null;
  reason: string;
  created_by: string;
  created_by_name?: string | null;
  reverses_id: string | null;
  is_reversed?: boolean;
  reversed_by_id?: string | null;
  request_id: string;
  created_at: string;
}

export interface PayrollPeriodHistoryEntry {
  id: string;
  period_id: string;
  run_id: string | null;
  run_number: number | null;
  from_status: PayrollPeriodStatus | null;
  to_status: PayrollPeriodStatus;
  action: string;
  actor_id: string;
  actor_name: string | null;
  reason: string | null;
  details: Record<string, unknown> | null;
  request_id: string | null;
  created_at: string;
}

export interface PayrollTicketAttachment {
  file_url: string;
  file_name: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
}

export interface PayrollTicketMessage {
  id: string;
  ticket_id: string;
  author_id: string;
  author_name?: string | null;
  author_role: 'guard' | 'admin';
  body: string;
  attachments: PayrollTicketAttachment[];
  request_id: string;
  created_at: string;
}

export interface PayrollTicket {
  id: string;
  ticket_number: string;
  user_id: string;
  user_name?: string | null;
  period_id: string;
  period_start_date?: string | null;
  period_end_date?: string | null;
  work_date: string | null;
  category: PayrollTicketCategory;
  subject: string;
  status: PayrollTicketStatus;
  owner_id: string | null;
  owner_name?: string | null;
  resolution_outcome: PayrollTicketOutcome | null;
  resolution_note: string | null;
  linked_adjustment_id: string | null;
  resolved_by: string | null;
  resolved_by_name?: string | null;
  resolved_at: string | null;
  reopened_at: string | null;
  reopen_count: number;
  alert_id: string | null;
  age_days?: number;
  message_count?: number;
  request_id: string;
  created_at: string;
  updated_at: string;
}

export interface PayrollTicketsSummary {
  total_open_count: number;
  by_status: Record<PayrollTicketStatus, number>;
  by_period: Array<{
    period_id: string;
    start_date: string;
    end_date: string;
    open_count: number;
    total_count: number;
  }>;
}

export interface ApprovalRefusalReason {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export type PayrollExportFormat = 'xlsx' | 'csv' | 'pdf';
export type PayrollExportKind = 'payroll' | 'billing';

export interface PayrollExportRecord {
  id: string;
  export_kind?: PayrollExportKind;
  period_id: string | null;
  run_id: string | null;
  run_number: number | null;
  client_id?: string | null;
  month?: string | null;
  format: PayrollExportFormat;
  file_name: string;
  file_path: string;
  mime_type: string;
  size_bytes: number;
  checksum: string;
  include_id_number: boolean;
  exported_by: string;
  exported_by_name: string | null;
  exported_at: string;
  request_id: string | null;
}

export type BillingVarianceCategory =
  | 'guard_absent'
  | 'late_arrival'
  | 'no_cover'
  | 'client_cancelled'
  | 'other';

export type BillingDayStatus =
  | 'OK'
  | 'SHORTFALL_EXPLAINED'
  | 'NEEDS_EXPLANATION'
  | 'PENDING_APPROVAL';

export interface PayrollClientContractRecord {
  id: string;
  branch_id: string;
  branch_name: string | null;
  client_id: string | null;
  client_name: string | null;
  client_rate_pence: number;
  currency: string;
  mon_minutes: number;
  tue_minutes: number;
  wed_minutes: number;
  thu_minutes: number;
  fri_minutes: number;
  sat_minutes: number;
  sun_minutes: number;
  effective_from: string;
  reason: string;
  created_by: string;
  created_by_name: string | null;
  request_id: string;
  created_at: string;
}

export interface PayrollBillingDayHistoryEntry {
  id: string;
  branch_id: string;
  work_date: string;
  action: 'EXPLANATION_SAVED' | 'EXTRA_HOURS_MARKED';
  category: BillingVarianceCategory | null;
  minutes: number | null;
  note: string;
  worked_minutes_snapshot: number | null;
  contracted_minutes_snapshot: number | null;
  actor_id: string;
  actor_name: string | null;
  request_id: string;
  created_at: string;
}

export interface PayrollBillingDaySummary {
  branch_id: string;
  work_date: string;
  weekday: string;
  period_id: string | null;
  period_status: PayrollPeriodStatus | null;
  period_start_date?: string | null;
  period_end_date?: string | null;
  contract_id: string | null;
  client_rate_pence: number;
  contracted_minutes: number;
  worked_minutes: number;
  billable_minutes: number;
  shortfall_minutes: number;
  client_requested_extra_minutes: number;
  extra_hours_note: string | null;
  extra_not_billed_minutes: number;
  pending_approval_minutes: number;
  amount_pence: number;
  explanation_category: BillingVarianceCategory | null;
  explanation_note: string | null;
  explanation_updated_at: string | null;
  explanation_updated_by_name: string | null;
  needs_recheck: boolean;
  status: BillingDayStatus;
  history: PayrollBillingDayHistoryEntry[];
}

export interface PayrollBillingBranchSummary {
  branch_id: string;
  branch_name: string;
  current_contract: PayrollClientContractRecord | null;
  contracted_minutes: number;
  worked_minutes: number;
  billable_minutes: number;
  shortfall_minutes: number;
  extra_not_billed_minutes: number;
  pending_approval_minutes: number;
  amount_pence: number;
  explained_shortfall_days: number;
  unexplained_shortfall_days: number;
  recheck_days: number;
  pending_days: number;
  days: PayrollBillingDaySummary[];
}

export interface PayrollBillingSummaryResponse {
  client: {
    id: string;
    name: string;
    code: string | null;
  };
  from: string;
  to: string;
  currency: string;
  totals: {
    contracted_minutes: number;
    worked_minutes: number;
    billable_minutes: number;
    shortfall_minutes: number;
    extra_not_billed_minutes: number;
    pending_approval_minutes: number;
    amount_pence: number;
    ok_days: number;
    shortfall_explained_days: number;
    needs_explanation_days: number;
    needs_recheck_days: number;
    pending_approval_days: number;
  };
  branches: PayrollBillingBranchSummary[];
}

export interface LiveShiftEarnings {
  attendance_id: string;
  work_date: string;
  guard: {
    id: string;
    name: string;
    email: string;
    photo_url: string | null;
  };
  user_id: string;
  user_name: string;
  user_email: string;
  photo_url: string | null;
  client: { id: string; name: string } | null;
  client_id: string | null;
  client_name: string | null;
  branch: { id: string; name: string; timezone: string } | null;
  branch_id: string | null;
  branch_name: string | null;
  branch_timezone: string;
  branchTimeZone?: string | null;
  shift: {
    id: string;
    name: string;
    start_time: string;
    end_time: string;
    lunch_deduction_minutes: number;
    overtime_enabled: boolean;
    overtime_limit_hours: number;
  } | null;
  shift_id: string | null;
  shift_name: string | null;
  shift_start_time: string | null;
  shift_end_time: string | null;
  clock_in_at: string;
  check_in_at: string;
  is_on_break: boolean;
  break_started_at: string | null;
  accumulated_break_seconds: number;
  lunch_deduction_minutes: number;
  hourly_rate_pence: number | null;
  hourly_rate_source: 'employee_branch_override' | 'employee_rate' | 'none';
  overtime_rate_pence: number | null;
  current_rate_pence: number | null;
  current_rate_kind: LiveRateKind;
  has_rate: boolean;
  time_on_duty_seconds: number;
  elapsed_seconds: number;
  net_worked_seconds: number;
  paid_minutes: number;
  earned_so_far_pence: number;
  live_gross_pence: number | null;
  update_mode: LivePayUpdateMode;
  next_update_at: string | null;
  next_update_local_time: string | null;
  state: LiveGuardState;
  lines?: Array<Record<string, unknown>>;
  explanation?: string[];
  notes?: string[];
}

export interface CompletedDailyPayrollItem {
  id: string;
  user_id: string;
  user_name: string;
  period_id: string | null;
  work_date: string;
  status: PayrollDailyPayStatus;
  status_chip: PayrollDailyPayStatus;
  is_pending_review: boolean;
  branch_id?: string | null;
  branch_name?: string | null;
  client_id?: string | null;
  client_name?: string | null;
  hourly_rate_pence: number | null;
  regular_minutes: number;
  overtime_minutes: number;
  premium_minutes: number;
  total_paid_minutes: number;
  total_gross_pence: number | null;
  has_blocking_exception: boolean;
  generated_by: string;
  generated_by_name: string | null;
  generated_at: string;
  lines: Array<Record<string, unknown>>;
  explanation: string[];
}

export interface AdminRecentRateItem {
  id: string;
  user_id: string;
  user_name: string;
  user_email: string;
  hourly_rate_pence: number;
  effective_from: string;
  effective_from_time?: string | null;
  reason: string;
  created_at: string;
}

export interface AdminLivePayrollResponse {
  currency: string;
  timezone: string;
  today: string;
  server_time: string;
  update_mode: LivePayUpdateMode;
  cached: boolean;
  cache_ttl_seconds: number;
  filters: {
    client_id: string | null;
    branch_id: string | null;
  };
  total_earned_today_pence: number;
  guards_earning_now_count: number;
  rows: LiveShiftEarnings[];
  active_shifts: LiveShiftEarnings[];
  today_completed: CompletedDailyPayrollItem[];
  recent_rates: AdminRecentRateItem[];
  summary: {
    total_earned_today_pence: number;
    guards_earning_now_count: number;
    waiting_for_clock_out_count: number;
    active_guards_count: number;
    total_live_gross_pence: number;
    missing_rate_active_count: number;
    completed_today_count: number;
    total_completed_today_pence: number;
    assigned_rates_count: number;
  };
}

export interface DailyPayShiftRow {
  row_key: string;
  user_id: string;
  user_name: string;
  user_email: string;
  photo_url: string | null;
  period_id: string | null;
  work_date: string;
  client: { id: string; name: string } | null;
  client_id: string | null;
  client_name: string | null;
  branch: { id: string; name: string; timezone: string } | null;
  branch_id: string | null;
  branch_name: string | null;
  branchTimeZone?: string | null;
  shift: {
    id: string;
    name: string;
    start_time: string;
    end_time: string;
    lunch_deduction_minutes: number;
    overtime_enabled: boolean;
    overtime_limit_hours: number;
  } | null;
  shift_id: string | null;
  shift_name: string | null;
  shift_start_time: string | null;
  shift_end_time: string | null;
  attendance_id: string | null;
  clock_in_at: string | null;
  clock_out_at: string | null;
  time_on_duty_seconds: number | null;
  hours_minutes: number;
  hours: number;
  rate_pence: number | null;
  rate_kind: LiveRateKind;
  hourly_rate_pence: number | null;
  overtime_rate_pence: number | null;
  amount_pence: number | null;
  status: DailyPayRowStatus;
  daily_pay_status: PayrollDailyPayStatus | null;
  is_provisional: boolean;
  live_state: LiveGuardState | null;
  next_update_at: string | null;
  next_update_local_time: string | null;
  has_blocking_exception: boolean;
  daily_record: PayrollDailyPayRecord | null;
  lines: Array<Record<string, unknown>>;
  explanation: string[];
  notes: string[];
}

export interface DailyPayOverviewSummary {
  earned_today_pence: number;
  final_pence: number;
  live_pence: number;
  guards_earning_now: number;
  waiting_for_clock_out: number;
  completed_shifts: number;
  pending_review: number;
  not_started: number;
  on_leave: number;
  absent: number;
  total_guards: number;
}

export interface DailyPayOverviewResponse {
  date: string | null;
  currency: string;
  timezone: string;
  server_time: string;
  update_mode: LivePayUpdateMode;
  period_id: string | null;
  period_status: PayrollPeriodStatus | null;
  records: PayrollDailyPayRecord[];
  rows: DailyPayShiftRow[];
  summary: DailyPayOverviewSummary;
}

export interface PayrollRealtimeEvent {
  type:
    | 'rate_updated'
    | 'attendance_changed'
    | 'daily_pay_generated'
    | 'period_updated'
    | 'settings_updated';
  user_id?: string | null;
  branch_id?: string | null;
  work_date?: string | null;
  period_id?: string | null;
  timestamp: string;
}
