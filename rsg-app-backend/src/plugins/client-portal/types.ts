export interface ClientAuthPayload {
  sub: string; // client id
  email: string;
  role: 'client';
  type: 'client_access';
}

export interface ClientRefreshPayload {
  sub: string;
  tokenId: string;
  type: 'client_refresh';
}

export interface ClientSession {
  id: string;
  name: string;
  code: string;
  contact_name: string;
  contact_email: string;
  contact_phone?: string | null;
  contact_photo?: string | null;
  status: string;
  portal_access: boolean;
}

export type ClientProfileStatus = 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';

export interface ClientProfileCompany {
  name: string | null;
  code: string | null;
  website: string | null;
  industry: string | null;
  clientSince: string | null; // YYYY-MM-DD or null
  updatedAt: string | null;   // ISO UTC or null
}

export interface ClientProfileContact {
  name: string | null;
  email: string | null;
  phone: string | null;
  status: ClientProfileStatus | null;
  photoUrl: string | null;
}

export interface ClientProfileBilling {
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  zip: string | null;
  phone: string | null;
  email: string | null;
}

export interface ClientProfileSummary {
  activeBranches: number;
  totalBranches: number;
  activeProjects: number;
  openRequests: number;
}

export interface ClientProfileResponse {
  company: ClientProfileCompany;
  contact: ClientProfileContact;
  billing: ClientProfileBilling;
  summary: ClientProfileSummary;
  generatedAt: string;
}

export type ClientRequestType = 'comment' | 'action_request';
export type ClientRequestStatus = 'open' | 'in_progress' | 'done';

export interface ClientRequestItem {
  id: string;
  client_id: string;
  branch_id: string | null;
  branch_name?: string | null;
  incident_id: string | null;
  incident_number?: string | null;
  type: ClientRequestType;
  title: string;
  message: string;
  status: ClientRequestStatus;
  reply: string | null;
  replied_by: string | null;
  replied_by_name?: string | null;
  replied_at: string | null;
  created_at: string;
  updated_at: string;
}

export type ClientAccessLogAction =
  | 'LOGIN'
  | 'REPORT_DOWNLOAD_PDF'
  | 'REPORT_DOWNLOAD_EXCEL'
  | 'INCIDENT_PDF_DOWNLOAD';

export interface ClientAccessLogItem {
  id: string;
  client_id: string;
  action: ClientAccessLogAction;
  ip_address: string | null;
  user_agent: string | null;
  details: any | null;
  created_at: string;
}

export interface OnDutyGuardItem {
  name: string;
  shift: string;
  clock_in_time: string;
}

export interface ClientBranchItem {
  id: string;
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  radius_m: number;
  timezone: string;
  is_active: boolean;
  on_duty_guards: OnDutyGuardItem[];
}

export interface ClientBranchDailyHours {
  branch_id: string;
  branch_name: string;
  date: string; // YYYY-MM-DD
  approved_hours: number;
  pending_approval_hours: number;
}

export interface ClientBranchHoursTotal {
  branch_id: string;
  branch_name: string;
  approved_hours: number;
  pending_approval_hours: number;
}

export interface ClientOpenExceptionItem {
  id: string;
  branch_id: string | null;
  branch_name: string | null;
  type: string;
  severity: string;
  status: string;
  message: string;
  created_at: string;
}

export interface ClientDashboardData {
  guards_on_duty_count: number;
  hours_delivered_today: number;
  pending_approval_hours_today: number;
  hours_delivered_this_month: number;
  pending_approval_hours_this_month: number;
  patrol_completion_pct: number;
  open_exceptions_count: number;
  open_exceptions?: ClientOpenExceptionItem[];
  incidents_this_month_count?: number;
  branches_count: number;
  client_name: string;
  client_code: string;
  branch_totals?: ClientBranchHoursTotal[];
  branch_daily_hours?: ClientBranchDailyHours[];
}

export interface ClientAttendanceSummaryItem {
  id: string;
  branch_id: string;
  branch_name: string;
  work_date: string;
  guard_name: string;
  shift_name: string;
  clock_in_time: string;
  clock_out_time: string | null;
  check_in_count?: number;
  check_out_count?: number;
  total_hours: number;
  status: string;
}

export interface ClientPatrolLogItem {
  id: string;
  branch_id: string;
  branch_name: string;
  checkpoint_name: string;
  guard_name: string;
  scan_time: string;
  verification_status: 'verified' | 'unverified';
}

export interface ClientIncidentPhoto {
  id: string;
  file_url: string;
  file_name: string;
  file_type: string;
}

export interface ClientApprovedIncidentItem {
  id: string;
  incident_number: string;
  category_name: string;
  severity: string;
  status?: string;
  title: string;
  description: string;
  location_name: string;
  lat?: number | null;
  lng?: number | null;
  time_of_event: string;
  actions_taken: string;
  witnesses: string | null;
  branch_id: string;
  branch_name: string;
  guard_name: string;
  approved_at: string | null;
  approved_by_name: string | null;
  approval_notes?: string | null;
  photos: ClientIncidentPhoto[];
}

// ============================================================================
// OPERATIONAL REPORTS (DAILY / WEEKLY / MONTHLY)
// ============================================================================

export type WorkingTimeStatus =
  | 'ON_TIME'
  | 'LATE'
  | 'LEFT_EARLY'
  | 'NOT_WORKED'
  | 'NO_CLOCK_OUT'
  | 'ON_DUTY';

export interface ReportSummary {
  shifts_planned: number;
  shifts_delivered: number;
  hours_on_site: number;
  guards_on_duty: number;
  late_count: number;
  absent_count: number;
  log_entries: number;
  incidents: number;
}

export interface WorkingTimeRow {
  date: string; // YYYY-MM-DD
  branch_id: string;
  branch_name: string;
  guard_name: string;
  shift_name: string;
  scheduled_start: string | null; // HH:mm
  scheduled_end: string | null;   // HH:mm
  actual_clock_in: string | null; // ISO UTC (stored rounded time)
  actual_clock_out: string | null; // ISO UTC (stored rounded time)
  local_clock_in: string | null;  // HH:mm in branch timezone
  local_clock_out: string | null; // HH:mm in branch timezone
  hours_on_site: number;
  status: WorkingTimeStatus;
  late_minutes: number | null;
}

export interface CoverageRange {
  shift_name: string;
  start: string;            // ISO UTC
  end: string | null;       // ISO UTC (now if ON_DUTY, null if NO_CLOCK_OUT)
  local_start: string;      // HH:mm in branch timezone
  local_end: string | null; // HH:mm in branch timezone
  start_minute: number;     // minutes from 00:00 of the shift date
  end_minute: number | null; // can exceed 1440 for overnight shifts
  is_ongoing: boolean;
  status: WorkingTimeStatus;
}

export interface GuardCoverageTimeline {
  guard_name: string;
  ranges: CoverageRange[];
}

export interface SecurityLogAttachment {
  id: string;
  file_name: string;
  file_type: string;
  file_size: number;
  download_url: string;
}

export interface SecurityLogEntry {
  id: string;
  entry_number: string;
  branch_id: string;
  branch_name: string;
  time: string;       // ISO UTC
  local_time: string; // HH:mm in branch timezone
  type: string;
  type_label: string;
  narrative: string;
  guard_name: string;
  attachments: SecurityLogAttachment[];
}

export interface SecurityLogSection {
  available: boolean;
  unavailable_reason?: string;
  entries: SecurityLogEntry[];
}

export interface ReportIncidentPhoto {
  id: string;
  file_name: string;
  file_type: string;
  download_url: string;
}

export interface ReportIncidentItem {
  id: string;
  incident_number: string;
  branch_id: string;
  branch_name: string;
  category: string;
  severity: string;
  status: 'approved' | 'closed';
  time: string;       // ISO UTC
  local_time: string; // HH:mm in branch timezone
  date: string;       // YYYY-MM-DD in branch timezone
  title: string;
  short_description: string;
  photos: ReportIncidentPhoto[];
  pdf_url: string;
}

export interface ReportExceptionItem {
  type: 'LATE' | 'NOT_WORKED';
  date: string; // YYYY-MM-DD
  branch_id: string;
  branch_name: string;
  guard_name: string;
  shift_name: string;
  scheduled_start: string | null;
  scheduled_end: string | null;
  actual_clock_in: string | null;
  late_minutes: number | null;
}

export interface DailyBranchReport {
  branch_id: string;
  branch_name: string;
  timezone: string;
  is_partial: boolean;
  summary: ReportSummary;
  working_time: WorkingTimeRow[];
  coverage: GuardCoverageTimeline[];
  security_log: SecurityLogSection;
  incidents: ReportIncidentItem[];
  exceptions: ReportExceptionItem[];
}

export interface DailyReportResponse {
  report_type: 'daily';
  date: string;
  branch_id: string | null;
  branch_name: string;
  isPartial: boolean;
  generatedAt: string;
  summary: ReportSummary;
  security_log_available: boolean;
  security_log_unavailable_reason?: string;
  branches: DailyBranchReport[];
  working_time: WorkingTimeRow[];
  coverage: GuardCoverageTimeline[];
  security_log: SecurityLogSection;
  incidents: ReportIncidentItem[];
  exceptions: ReportExceptionItem[];
}

export interface GuardHoursItem {
  guard_name: string;
  hours_on_site: number;
}

export interface LogEntriesByType {
  available: boolean;
  unavailable_reason?: string;
  total: number;
  counts: Record<string, number>;
}

export interface ReportDaySummaryItem {
  date: string;
  isPartial: boolean;
  summary: ReportSummary;
}

export interface WeeklyReportResponse {
  report_type: 'weekly';
  week_start: string;
  week_end: string;
  branch_id: string | null;
  branch_name: string;
  isPartial: boolean;
  generatedAt: string;
  summary: ReportSummary;
  days: ReportDaySummaryItem[];
  hours_per_guard: GuardHoursItem[];
  log_entries_by_type: LogEntriesByType;
  incidents: ReportIncidentItem[];
  exceptions: ReportExceptionItem[];
}

export interface MonthlyWeekItem {
  week_number: number;
  start_date: string;
  end_date: string;
  days_count: number;
  is_clipped: boolean;
  isPartial: boolean;
  partial_reasons: Array<'clipped_month_boundary' | 'current_period'>;
  summary: ReportSummary;
}

export interface MonthComparisonMetric {
  current: number;
  previous: number;
  delta: number;
  percent_change: number | null;
}

export interface PreviousMonthComparison {
  previous_month: string;
  hours_on_site: MonthComparisonMetric;
  late: MonthComparisonMetric;
  absent: MonthComparisonMetric;
  incidents: MonthComparisonMetric;
}

export interface MonthlyReportResponse {
  report_type: 'monthly';
  month: string;
  start_date: string;
  end_date: string;
  branch_id: string | null;
  branch_name: string;
  isPartial: boolean;
  generatedAt: string;
  summary: ReportSummary;
  weeks: MonthlyWeekItem[];
  days: ReportDaySummaryItem[];
  hours_per_guard: GuardHoursItem[];
  log_entries_by_type: LogEntriesByType;
  incidents: ReportIncidentItem[];
  exceptions: ReportExceptionItem[];
  previous_month_comparison: PreviousMonthComparison;
}
