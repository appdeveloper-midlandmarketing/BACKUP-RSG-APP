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
