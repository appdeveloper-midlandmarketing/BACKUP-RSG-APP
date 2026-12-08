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

export type OvertimeMode = 'after_scheduled_end';

export type PayrollExceptionType =
  | 'missing_clock_out'
  | 'system_generated_clock_out'
  | 'pending_sync_or_unverified'
  | 'outside_geofence'
  | 'fraud_flag'
  | 'overlapping_attendance'
  | 'no_pay_rate'
  | 'extra_time_above_limit'
  | 'extra_time_not_allowed'
  | 'absent_without_leave';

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
  query_reopen_days: number;
  block_approval_with_open_queries: boolean;
  overtime_mode: OvertimeMode;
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
  blocking_exception_types: PayrollExceptionType[];
  leave_pay_rules: LeavePayRule[];
  changed_by: string | null;
  changed_by_name?: string | null;
  reason: string | null;
  created_at: string;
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

export interface EmployeeBranchSummary {
  id: string;
  name: string;
  client_name: string | null;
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
  current_branches: EmployeeBranchSummary[];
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

export interface ResolvedRatesForDate {
  work_date: string;
  user_id: string;
  branch_id: string | null;
  hourly_rate_pence: number | null;
  hourly_rate_source: 'employee_branch_override' | 'employee_rate' | 'none';
  overtime_rate_pence: number | null;
  overtime_type: RateType | null;
  overtime_multiplier: number | null;
  overtime_source:
    | 'employee_branch_override'
    | 'employee_override'
    | 'branch_override'
    | 'global_default'
    | 'none';
  missing_rate: boolean;
}
