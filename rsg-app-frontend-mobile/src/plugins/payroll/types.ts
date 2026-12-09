export type PayPeriodChipStatus =
  | 'PROVISIONAL'
  | 'APPROVED'
  | 'LOCKED'
  | 'PENDING_REVIEW'
  | 'IN_PROGRESS';

export type DayDisplayStatus = PayPeriodChipStatus | 'LEAVE';

export type PayLineType =
  | 'REGULAR'
  | 'OVERTIME'
  | 'PREMIUM'
  | 'PAID_LEAVE'
  | 'UNPAID_LEAVE'
  | 'ABSENT'
  | 'ADJUSTMENT';

export interface GuardDailyAttendanceSummary {
  id: string;
  branch_name: string | null;
  shift_name: string | null;
  check_in_at: string | null;
  check_out_at: string | null;
  system_generated: boolean;
  method: string | null;
  inside_geofence: boolean | null;
}

export interface GuardPayLine {
  line_type: PayLineType;
  premium_kind?: 'night' | 'weekend' | 'bank_holiday' | null;
  attendance_id?: string | null;
  shift_id?: string | null;
  branch_id?: string | null;
  branch_name?: string | null;
  shift_name?: string | null;
  adjustment_id?: string | null;
  minutes: number;
  rate_pence: number;
  amount_pence: number;
  is_manual?: boolean;
  note?: string | null;
}

export interface GuardDailyPayView {
  work_date: string;
  period_id: string | null;
  status: PayPeriodChipStatus;
  status_chip: PayPeriodChipStatus;
  is_final: boolean;
  is_pending_review: boolean;
  shift_name?: string | null;
  branch_name?: string | null;
  attendance?: GuardDailyAttendanceSummary | null;
  regular_minutes: number;
  overtime_minutes: number;
  premium_minutes: number;
  paid_leave_minutes: number;
  unpaid_leave_minutes: number;
  absent_minutes: number;
  adjustment_minutes: number;
  total_paid_minutes: number;
  amount_pence: number | null;
  lines: GuardPayLine[];
  explanation: string[];
  notes: string[];
}

export interface GuardDaysResponse {
  from: string;
  to: string;
  currency: string;
  days: GuardDailyPayView[];
}

export interface GuardPeriodSummary {
  period_id: string;
  start_date: string;
  end_date: string;
  period_status: string;
  status_chip: PayPeriodChipStatus;
  has_pending_review: boolean;
  total_paid_minutes: number;
  weekly_total_pence: number | null;
  daily_amounts: Array<{
    work_date: string;
    status: PayPeriodChipStatus | null;
    total_paid_minutes: number;
    amount_pence: number | null;
  }>;
  open_queries_count: number;
}

export interface GuardPeriodDetailResponse {
  period: {
    id: string;
    start_date: string;
    end_date: string;
    status: string;
    status_chip: PayPeriodChipStatus;
  };
  days: GuardDailyPayView[];
  weekly_total_pence: number | null;
  total_paid_minutes: number;
  has_pending_review: boolean;
  tickets: PayQueryTicket[];
}

export type PayQueryCategory =
  | 'missing_hours'
  | 'wrong_rate'
  | 'overtime_not_paid'
  | 'leave_pay'
  | 'deduction'
  | 'other';

export type PayQueryStatus =
  | 'OPEN'
  | 'IN_REVIEW'
  | 'ANSWERED'
  | 'RESOLVED'
  | 'REOPENED';

export type PayQueryOutcome =
  | 'NO_CHANGE'
  | 'ADJUSTMENT_CREATED'
  | 'ATTENDANCE_CORRECTED'
  | 'OTHER';

export interface PayQueryAttachment {
  file_url: string;
  file_name: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
}

export interface PayQueryMessage {
  id: string;
  ticket_id: string;
  author_id: string;
  author_name?: string | null;
  author_role: 'guard' | 'admin';
  body: string;
  attachments: PayQueryAttachment[];
  request_id: string;
  created_at: string;
}

export interface PayQueryTicket {
  id: string;
  ticket_number: string;
  user_id: string;
  user_name?: string | null;
  period_id: string;
  period_start_date?: string | null;
  period_end_date?: string | null;
  work_date: string | null;
  category: PayQueryCategory;
  subject: string;
  status: PayQueryStatus;
  owner_id: string | null;
  owner_name?: string | null;
  resolution_outcome: PayQueryOutcome | null;
  resolution_note: string | null;
  linked_adjustment_id: string | null;
  resolved_by: string | null;
  resolved_by_name?: string | null;
  resolved_at: string | null;
  reopened_at: string | null;
  reopen_count: number;
  can_reopen?: boolean;
  reopen_deadline_at?: string | null;
  last_reply_at?: string | null;
  last_reply_role?: 'guard' | 'admin' | null;
  age_days?: number;
  message_count?: number;
  request_id: string;
  created_at: string;
  updated_at: string;
}

export interface LocalPayQueryAttachment {
  uri: string;
  name: string;
  type: string;
  size: number;
}

export interface PendingPayQueryItem {
  id: string;
  kind: 'create_ticket' | 'reply_message';
  request_id: string;
  user_id: string;
  ticket_id?: string;
  period_id?: string;
  work_date?: string | null;
  category?: PayQueryCategory;
  subject?: string;
  message: string;
  attachments: LocalPayQueryAttachment[];
  created_at: string;
  attempts: number;
  is_syncing: boolean;
  needs_attention: boolean;
  last_error: string | null;
}

export interface CachedWeekPayload {
  start_date: string;
  end_date: string;
  currency: string;
  cached_at: string;
  detail: GuardPeriodDetailResponse;
}

export interface PayrollReplyAlertItem {
  id: string;
  ticketId: string;
  ticketNumber: string;
  kind: 'replied' | 'resolved';
  title: string;
  body: string;
  createdAt: string;
}
