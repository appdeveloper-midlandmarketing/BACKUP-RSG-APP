# Region Security Guarding - Mobile & Client API Changelog

This document tracks all additions, enhancements, deprecations, and breaking changes for the Region Security Guarding Platform APIs.

> **API Stability Policy**:
> 1. Never rename an existing API path, URL parameter, or request/response property without recording it here first.
> 2. Every new or changed API must update **Swagger**, `openapi.json`, `MOBILE_API_GUIDE.md`, and this `CHANGELOG-API.md`.
> 3. Mobile releases depend on stable JSON field names and consistent error structures (`{ error: { code, message, details? } }`).

---

## [1.12.0] - 2026-12-24

### Branch-Location Time Zones (IANA) Across Core APIs, Jobs & Admin Portal

#### Added
- **`GET /branches/detect-timezone?lat=&lng=`** (Manager only):
  - Offline coordinate-to-IANA time zone lookup powered by `geo-tz` (no external API calls). Returns `{ timeZone, timezone, timeZoneLabel, source: "map_pin" }`.
- **Additive Branch Time Zone Fields (Backward-Compatible)**:
  - **Branches** (`POST /branches`, `GET /branches`, `GET /branches/{id}`, `PUT/PATCH /branches/{id}`, `PATCH /branches/{id}/enable|disable`, `DELETE /branches/{id}`, `POST /branches/{id}/restore`, `GET /branches/history`, and `GET /clients/{id}` nested `branches`): now include `timeZone` (IANA identifier, e.g. `Asia/Kolkata`, `Europe/London`) and `timeZoneLabel` (DST-aware short label, e.g. `IST`, `GMT`, `BST`) alongside existing `timezone`.
  - **Shifts, Rota, Attendance & Roster** (`/shifts*`, `/me/rota`, `/attendance*`, `/management/dashboard`, `/management/alerts`, `/patrol/logs`, `/welfare-check/*`, `/incidents/*`, `/occurrence-book/*`, `/sos/*`, `/payroll/live`, `/payroll/daily`): additively include `branchTimeZone` (IANA) and enriched `branch.timeZone` / `branch.timeZoneLabel` while keeping every existing field untouched.
- **Branch Time Zone Validation & Shift-Impact Confirmation**:
  - `POST /branches` accepts optional `timeZone` / `timezone` (auto-detected from `lat`/`lng` when omitted) and rejects saves with HTTP `400` (`TIMEZONE_REQUIRED`) when no valid IANA zone can be determined.
  - `PUT/PATCH /branches/{id}` re-detects the time zone automatically when `lat`/`lng` move (unless overridden), requires `confirm_timezone_change: true` when changing the zone of a branch with active shifts (returning HTTP `409` `TIMEZONE_CHANGE_CONFIRMATION_REQUIRED` with `"This changes when N shifts start in real time"`), and writes `BRANCH_TIMEZONE_CHANGED` to `audit_logs`.

#### Changed
- **Server Runtime & Scheduled Jobs**:
  - Node process and Docker containers run in `TZ=UTC` and MySQL sessions enforce `+00:00`.
  - Auto-absent, auto check-out, missed patrol, and nightly daily pay cron jobs evaluate `"now"`, `"today"`, and shift windows per branch in each branch's IANA time zone (DST-safe; overnight shifts belong to the start day).
  - Early-start restriction, check-in window, daily break aggregation, and date-range filters evaluate against the branch IANA time zone rather than UTC or a hardcoded London default.

---

## [1.11.0] - 2026-12-19

### Client Portal — Read-Only Client Profile & Billing Details API

#### Added
- **`GET /client/profile`** (client token only — `403` for admin/manager/employee tokens and inactive/archived accounts; `401` for missing/invalid/expired tokens; `404` if not found):
  - Returns complete read-only `company` details (`name`, `code`, `website`, `industry`, `clientSince`, `updatedAt`), primary `contact` details (`name`, `email`, `phone`, `status`, `photoUrl`), `billing` details (`address`, `city`, `state`, `country`, `zip`, `phone`, `email`), non-sensitive `summary` counts (`activeBranches`, `totalBranches`, `activeProjects`, `openRequests`), and `generatedAt`.
  - Uses an explicit column allowlist; never exposes passwords, hashes, reset tokens, `portal_access`, access logs, internal notes, rates, pay, or other clients' data.

## [1.10.0] - 2026-12-18

### Client Portal — Daily, Weekly & Monthly Operational Reports + PDF/XLSX Exports

#### Added
- **Client Operational Report APIs (Client token only — `403` for admin/manager/employee tokens and out-of-scope branches)**:
  - `GET /client/reports/daily?date=YYYY-MM-DD&branchId=` — Per-branch daily report in the branch's IANA timezone (`Europe/London` default; overnight shifts attributed to the shift's start date). Includes `summary` (`shifts_planned`, `shifts_delivered`, `hours_on_site`, `guards_on_duty`, `late_count`, `absent_count`, `log_entries`, `incidents`), `working_time` (`ON_TIME`, `LATE` with `late_minutes`, `LEFT_EARLY`, `NOT_WORKED`, `NO_CLOCK_OUT`, `ON_DUTY`), 24-hour `coverage` timeline ranges per guard, `security_log` (visible Occurrence Book entries with latest narrative, client-redacted text, and signed time-limited attachment URLs; marked unavailable if Occurrence Book plugin is disabled), `incidents` (strictly `approved` or `closed` incidents with signed photo URLs and PDF link), and `exceptions` (`LATE` and `NOT_WORKED` only). Rejects future dates and dates older than 24 months; marks today `isPartial: true`.
  - `GET /client/reports/weekly?weekStart=YYYY-MM-DD&branchId=` — Monday–Sunday roll-up reconciling identically to the sum of its 7 daily reports (`summary`, `days`, `hours_per_guard`, `log_entries_by_type`, `incidents`, `exceptions`). Enforces Monday `weekStart`.
  - `GET /client/reports/monthly?month=YYYY-MM&branchId=` — Monthly roll-up reconciling identically to the sum of its days, grouped into Monday–Sunday `weeks` clipped to month boundaries (marking clipped/current weeks partial), `days` for calendar rendering, `hours_per_guard`, `log_entries_by_type`, `incidents`, `exceptions`, and `previous_month_comparison` (`hours_on_site`, `late`, `absent`, `incidents` as counts, deltas, and percentage change).
  - `GET /client/reports/{daily|weekly|monthly}/export?...&format=pdf|xlsx` — Branded PDF reports (RSG logo, company name, client, branch, period, `Generated at`, `"Operational report, not an invoice"` footer, embedded small security log photos on daily) and multi-sheet `.xlsx` exports (`Summary`, `Working time`, `Security log`, `Incidents`, `Exceptions`, `Breakdown`) with real numbers/dates, frozen header rows, auto column widths, and spreadsheet formula-injection neutralization. Every export writes to `client_access_logs`.
  - `GET /client/reports/attachments/{kind}/{attachmentId}?clientId=&exp=&sig=` — Signed, time-limited HMAC download endpoint for visible Occurrence Book attachments (JPG, PNG, PDF) and approved/closed incident photos, strictly scoped to the owning client.
- **Caching & Set-Based Aggregation**:
  - Added client-isolated in-memory caching (60s for current/partial periods, 15m for finished periods) and set-based range queries.

#### Changed
- **`GET /client/reports/monthly?format=pdf|excel`**:
  - Preserved existing path and response contract (`Approved hours only`) while backing it with the new monthly report generator and removing all patrol/QR scan content.

## [1.9.1] - 2026-12-14

### Shifts — Automatic GPS Check-In Type & Excel Import Cleanup

#### Changed
- **`POST /shifts`, `PUT /shifts/{id}`, `PATCH /shifts/{id}`**:
  - `check_type` is now explicitly optional and automatically defaults to `"gps"` on shift creation when omitted (the admin web portal no longer exposes or sends `check_type`).
  - Existing shifts retain their stored `check_type` untouched when updated without `check_type`, and legacy values (`gps`, `qr`, `face`, `manual`) continue to be accepted from other clients (such as the mobile app) for backward compatibility.
  - Database schema and existing shift records are unchanged.
- **`GET /shifts/template` & `POST /shifts/import`**:
  - Removed `check_type` from the downloadable Excel template.
  - Every imported shift automatically defaults to `check_type = "gps"`.
  - Legacy Excel files that still contain a `check_type` or `check_in_type` column no longer fail validation; the column is ignored and the import response includes `warnings: ["Ignored columns: check_in_type"]`.

## [1.9.0] - 2026-12-10

### Payroll Plugin — Simplified 3-Stage Pay Week Flow, Atomic Approve-and-Lock & Automatic Billing Sync

#### Added / Enhanced
- **Atomic Approve & Lock (`POST /payroll/periods/{id}/approve-and-lock`, Admin only)**:
  - Performs all approval readiness checks and freezes the pay week (`status = 'LOCKED'`, setting `approved_by/at`, `locked_by/at`, freezing `payroll_daily_pay`, and recording `APPROVED_AND_LOCKED` in `payroll_period_history`) inside **one database transaction** with `request_id` idempotency and `PAYROLL_PERIOD_APPROVED_AND_LOCKED` audit logging.
  - Emits `period_updated` on the SSE stream so Billing and Pay Periods refresh automatically.
  - Legacy endpoints `POST /payroll/periods/{id}/approve`, `POST /payroll/periods/{id}/lock`, and `POST /payroll/periods/{id}/unlock` remain fully supported and unchanged.
- **Server-Evaluated Approval Checklist (`GET /payroll/periods/{id}/summary`, Admin only)**:
  - Added `approval_checklist` (`can_approve`, `has_current_run`, `blocking_exceptions_count`, `open_queries_count`, `block_approval_with_open_queries`, `data_changed_since_last_check`, `reasons`) computed from the exact same `evaluatePeriodApprovalReadiness` check used by `/approve` and `/approve-and-lock`, guaranteeing UI checklist items and API `409 APPROVAL_REFUSED` reasons always match.
- **Billing Week Metadata & Automatic Sync (`GET /payroll/billing/summary`, Admin only)**:
  - Added additive `period_start_date` and `period_end_date` fields to each daily billing row alongside `period_id`, allowing Billing to link unapproved days (`PENDING_APPROVAL` / "Waiting for week approval") directly to their week in Pay Periods.
  - Approved/locked weeks appear in Billing immediately using the exact frozen worked hours of `period.current_run_id`; reopening a week via `/unlock` immediately moves its hours back to `PENDING_APPROVAL`.

## [1.8.0] - 2026-12-10

### Payroll Plugin — Engine-Backed Live Earnings, Daily Pay Schedule, Update Mode & 1-Minute Shift-Close Watcher

#### Added / Enhanced
- **Live Pay Update Mode Setting (`GET/PUT /payroll/settings`)**:
  - Added `live_update_mode` (`"HOURLY"` default | `"EVERY_MINUTE"`) to Payroll settings (persisted in `payroll_settings` and configurable in Settings -> Daily Pay card).
  - In `HOURLY` mode, live earned amounts step up once per completed hour on duty and return `next_update_at` / `next_update_local_time`; in `EVERY_MINUTE` mode, live earned amounts grow minute by minute.
  - Emits `settings_updated` on the SSE stream and invalidates live caches immediately.
- **Engine-Backed Live Payroll (`GET /payroll/live`, Admin only)**:
  - Rebuilt live calculation to run the existing `calculatePayroll` engine with a temporary clock-out at the effective "as of" time (zero rule duplication). Live amounts are computed on the fly, never saved, and never part of a run, approval, export, or billing.
  - Added optional `client_id` / `branch_id` filters (aliases `clientId`, `client`, `branchId`, `branch`) and 15-second in-memory response caching (`cached`, `cache_ttl_seconds`), automatically invalidated on rate, settings, or attendance changes.
  - Enriched response with `update_mode`, `total_earned_today_pence` (final days + live), `guards_earning_now_count`, and per-guard `rows` containing `guard`, `client`, `branch`, `shift`, `clock_in_at`, `time_on_duty_seconds`, `current_rate_pence`, `current_rate_kind` (`normal`, `overtime`, `night`, `weekend`, `bank_holiday`, `none`), `earned_so_far_pence`, `next_update_at`, `next_update_local_time`, `state` (`EARNING` | `WAITING_FOR_CLOCK_OUT`), `lines`, and `explanation`.
- **Daily Pay Overview (`GET /payroll/daily?date=`, Admin only)**:
  - Preserves persisted `records` and adds `rows` + `summary` covering every guard with a shift, attendance, approved leave, or daily pay record on the requested date, with statuses `LIVE`, `FINAL` (with `is_provisional` & `daily_pay_status`), `PENDING_REVIEW`, `NOT_STARTED`, `ON_LEAVE`, and `ABSENT`, plus optional `client_id`, `branch_id`, and `status` filters.
- **1-Minute Shift-Close Watcher & Correction Regeneration**:
  - Added `tickClosedAttendanceWatcher` running every minute in `payroll.cron.ts` alongside the `onAttendanceCompleted` hook and nightly safety-net cron. Idempotently generates final daily pay within one minute of clock-out, prevents duplicates, and regenerates automatically if a clock-out is corrected later (for non-approved/non-locked weeks).
- **Rate Card Effective Time & Guard Rate Exposure**:
  - Added optional `effective_from_time` (`HH:mm`) on `POST /payroll/rates` and `POST /payroll/branch-rates`. Saving a rate card invalidates live caches and refreshes provisional daily pay in open weeks from `effective_from` onwards.
  - `GET /payroll/me/live` now uses the exact same engine-backed calculation as `GET /payroll/live` so admin and mobile always agree, and both `GET /payroll/me/live` and `GET /payroll/me/days` return the guard's resolved `current_rate` (hourly and overtime rates).

## [1.7.0] - 2026-12-10

### Payroll Plugin — Live Salary Tracking, Auto Daily Payroll Generation & Real-Time Sync

#### Added
- **Admin Live Payroll & Real-Time SSE Endpoints (Admin only — `403` for managers and guards)**:
  - `GET /payroll/live` — Returns all currently checked-in guards with live elapsed time, net worked seconds, hourly rate, and live earned gross salary in integer pence (`active_shifts`), today's completed daily payroll records (`today_completed`), recently assigned hourly rate cards (`recent_rates`), and real-time KPI `summary`.
  - `GET /payroll/events/stream` — Authenticated Server-Sent Events (SSE) stream broadcasting `rate_updated`, `attendance_changed`, `daily_pay_generated`, and `period_updated` events in real time to the Admin Dashboard.
- **Guard Self-Service Live Payroll & Real-Time SSE Endpoints (Strictly scoped to logged-in guard)**:
  - `GET /payroll/me/live` — Returns the guard's current assigned hourly rate (`current_rate`), live active shift salary calculation (`active_shift`), and today's completed daily payroll (`today_completed`).
  - `GET /payroll/me/events/stream` — Authenticated SSE stream filtered exclusively to events affecting the logged-in guard (`evt.user_id === req.user.id`), synchronising rate assignments, shift check-ins/breaks, and completed daily payroll in real time with the mobile app.
- **Automatic Daily Payroll Generation on Shift Completion**:
  - Core attendance lifecycle events (`checkOut`, `forceCheckout`, `auto_checkout` cron, and completed manual entries) now notify enabled plugins via the plugin registry (`onAttendanceCompleted` / `onAttendanceChanged`).
  - The Payroll plugin automatically runs `generateDailyPayForDate` for that employee and work date with an idempotent `request_id` (`checkout-daily-<attendanceId>`), persists `payroll_daily_pay` immediately, and broadcasts `daily_pay_generated` to both Admin Dashboard and Mobile SSE streams.

## [1.6.2] - 2026-12-10

### Employee APIs — Removed Pay Rate, Weekly Working Hours & Break Time Fields

#### Removed
- **`POST /employees`, `PUT /employees/{id}`, `PATCH /employees/{id}`, `GET /employees`, `GET /employees/{id}`, `GET /employees/export`, `GET /employees/template`, `POST /employees/import`**:
  - Removed `pay_rate` / `hourly_rate`, `weekly_hours` / `weekly_working_hours`, and `break_minutes` from Employee request validation, responses, Excel exports, and bulk-import templates.
  - **Source of Truth**: Pay rates are now managed strictly via **Payroll > Rate Cards** (`POST /payroll/rates`, `POST /payroll/branch-rates`, and guard self-service `/payroll/me/*`). Working hours and break/lunch allowances come strictly from the assigned **Shift** (`shifts.start_time`, `shifts.end_time`, `shifts.lunch_deduction_minutes`).
  - **Database & Legacy Compatibility**: Underlying `users.hourly_rate`, `users.weekly_hours`, and `users.break_minutes` columns and existing historical values are preserved untouched (not dropped or cleared). Legacy callers sending these fields on `POST /employees`, `PUT/PATCH /employees/{id}`, or `POST /employees/import` have them silently ignored rather than rejected.
- **`POST /auth/login`, `POST /auth/face-enroll`, `POST /auth/face-login`, `GET /auth/me`**:
  - No longer return legacy employee `hourly_rate`, `weekly_hours`, or `break_minutes` fields on the user object.

#### Changed
- **`GET /attendance/current` & `GET /attendance`**:
  - `allowed_break_minutes` is now derived from the assigned shift's `lunch_deduction_minutes` (when `> 0`, otherwise `null`) instead of `users.break_minutes`.
  - `GET /attendance` now includes `shift.lunch_deduction_minutes` and `allowed_break_minutes` on each item and no longer selects `user.break_minutes`.

## [1.6.1] - 2026-12-09

### Payroll Plugin — Phase H Guard API Enrichments (Additive, Backwards-Compatible)

#### Added / Enhanced
- `GET /payroll/me/days` & `GET /payroll/me/periods/{id}` — Enriched `GuardDailyPayView` with additive attendance & site metadata (`shift_name`, `branch_name`, `attendance: { id, branch_name, shift_name, check_in_at, check_out_at, system_generated, method, inside_geofence }`) plus `branch_name` / `shift_name` on each line item so mobile Day Detail renders clock-in, clock-out, branch, and shift using only `/payroll/me/*` endpoints (including on `PENDING_REVIEW` / `IN_PROGRESS` days with no pay lines).
- `GET /payroll/me/tickets` & `GET /payroll/me/tickets/{id}` — Enriched guard ticket objects with server-computed `can_reopen` (`boolean`), `reopen_deadline_at` (`ISO | null`), `last_reply_at` (`ISO`), and `last_reply_role` (`'guard' | 'admin' | null`) so mobile displays the Reopen action strictly within the configured `query_reopen_days` window and surfaces new admin reply badges cleanly.

## [1.6.0] - 2026-12-09

### Payroll Plugin — Phase G (Client Billing Reconciliation)

#### Added
- **Billing Reconciliation APIs (Admin only — `403` for managers and guards; zero guard PII/pay)**:
  - `GET /payroll/billing/contracts`, `GET /payroll/billing/contracts/{branchId}/history`, `POST /payroll/billing/contracts` — Append-only effective-dated branch billing contracts (Mon–Sun contracted minutes, integer `client_rate_pence`, reason, `request_id` idempotency, audit logging).
  - `GET /payroll/billing/summary?clientId=&from=&to=` (also supports `month=YYYY-MM`) — Reconciles contracted vs saved worked hours (`APPROVED`/`LOCKED` weeks only; unapproved weeks shown separately as `pending_approval_minutes` and never billed), client-requested extra hours, extra not billed, half-up rounded billing amount in pence, shortfall explanation status, and `needs_recheck` flag.
  - `POST /payroll/billing/days/{branchId}/{date}/explanation` — Record/update shortfall explanation (`guard_absent`, `late_arrival`, `no_cover`, `client_cancelled`, `other`) + note with immutable history (`payroll_billing_day_history`) and audit logging.
  - `POST /payroll/billing/days/{branchId}/{date}/extra-hours` — Mark extra worked minutes above contract as client-requested/billable with required note and immutable history.
  - `GET /payroll/billing/export?clientId=&month=YYYY-MM&format=xlsx|pdf` & `GET /payroll/billing/exports` — Monthly XLSX (Info, Branch summary, Daily detail) & PDF exports labelled `"Billing summary, not an invoice"`, with spreadsheet formula-injection protection, saved in `payroll_exports` with SHA-256 verification and `BILLING_EXPORT` audit logging.

## [1.5.0] - 2026-12-09

### Payroll Plugin — Phase F (Approved Exports & Saved Export History)

#### Added
- **Payroll Export Endpoints (Admin only — `403` for managers and guards)**:
  - `GET /payroll/periods/{id}/export?format=xlsx|csv&include_id_number=false` — Exports only the frozen current run of an `APPROVED` or `LOCKED` period (`409 PERIOD_NOT_APPROVED` for `OPEN` or `IN_REVIEW`). Never recalculates or alters saved data.
    - `format=xlsx`: Excel workbook with frozen header rows, numeric currency/hour cells (`£#,##0.00` / `0.00`), dynamic column widths, spreadsheet formula-injection neutralization, optional guard `id_number` column (no personal phone/address/email), and 5 sheets: `Info`, `Summary`, `Daily detail`, `Adjustments`, and `Exceptions resolved`.
    - `format=csv`: ZIP archive containing UTF-8 BOM CSVs (`summary` and `daily-detail`) with `YYYY-MM-DD` dates and 2-decimal hours/pounds matching the Excel totals.
  - `GET /payroll/periods/{id}/exports` — Lists saved export records from `payroll_exports` with run number, format, SHA-256 checksum, size, and actor/timestamp.
  - `GET /payroll/exports/{exportId}/download` — Streams the exact saved export artifact from disk after verifying its SHA-256 checksum (`PAYROLL_EXPORT_DOWNLOAD` audit logged).

## [1.4.0] - 2026-12-09

### Payroll Plugin — Phase D (Approve, Lock, Unlock, Guard Own-Pay & Pay Queries)

#### Added
- **Period Approval, Locking, Unlocking & History (Admin only — `403` for managers and guards)**:
  - `POST /payroll/periods/{id}/approve` — Freezes the current calculation run and transitions the period and its `payroll_daily_pay` records to `APPROVED`. Refuses (`409 APPROVAL_REFUSED` with `details.reasons`) if no run exists, any blocking exception is open, source data changed since the current run, or open pay queries exist while `block_approval_with_open_queries` is enabled.
  - `POST /payroll/periods/{id}/lock` — Transitions `APPROVED` → `LOCKED` and freezes daily records as `LOCKED`. Locked periods reject recalculation, daily regeneration, and exception writes.
  - `POST /payroll/periods/{id}/unlock` — Admin-only unlock with mandatory `reason`; transitions `APPROVED`/`LOCKED` → `IN_REVIEW`, restores daily records to `PROVISIONAL`, starts a new run revision while keeping the old approved run in history, and records who/when/why.
  - `GET /payroll/periods/{id}/history` — Returns chronological status transition history and all calculation runs.
  - Post-approval change detection: when attendance, leave, rates, or settings change after `APPROVED` or `LOCKED`, `data_changed_after_approval = true` and `data_changed_details` are flagged on the period without altering frozen numbers.
- **Guard Self-Service Own-Pay APIs (`/payroll/me/*`, strictly scoped to logged-in guard — `403` for any other guard)**:
  - `GET /payroll/me/days?from=&to=` — Guard's daily pay with status chip (`PROVISIONAL`, `APPROVED`, `LOCKED`, `PENDING_REVIEW`, `IN_PROGRESS`), lines, minutes, `amount_pence` (`null` when `PENDING_REVIEW`, never a final zero), and plain-words explanation.
  - `GET /payroll/me/periods` & `GET /payroll/me/periods/{id}` — Weekly Monday–Sunday view with daily amounts, status chips, weekly total, and guard's pay queries.
- **Pay Queries / Tickets (Guard & Admin)**:
  - Guard endpoints: `POST /payroll/me/tickets` (JSON or multipart up to 3 JPG/PNG/PDF files max 5 MB each; verifies day/period belongs to guard; raises an admin alert in the Alerts Queue), `GET /payroll/me/tickets`, `GET /payroll/me/tickets/{id}`, `POST /payroll/me/tickets/{id}/messages`, `POST /payroll/me/tickets/{id}/reopen` (enforces `query_reopen_days` window).
  - Admin endpoints: `GET /payroll/tickets/summary` (open query counts per period and total), `GET /payroll/tickets` (filters: `status`, `category`, `user_id`, `period_id`, `owner_id`, `age_days`, `search`), `GET /payroll/tickets/{id}`, `PATCH /payroll/tickets/{id}`, `POST /payroll/tickets/{id}/messages` (notifies guard), `POST /payroll/tickets/{id}/resolve` (outcomes `NO_CHANGE`, `ADJUSTMENT_CREATED`, `ATTENDANCE_CORRECTED`, `OTHER`; routes locked-period adjustments to next `OPEN` period and appends note; notifies guard).

## [1.3.2] - 2026-12-09

### Payroll Plugin — Phase C (Periods, Persisted Runs, Daily Pay, Exceptions & Adjustments)

#### Added
- **Payroll Periods & Calculation Runs (Admin only — `403` for managers and guards)**:
  - `GET /payroll/periods` — List pay periods (automatically ensures current period + next 4 upcoming periods exist based on `pay_frequency` and `week_start_day`).
  - `GET /payroll/periods/{id}/summary` — Period summary with current run totals, per-guard totals, daily column totals, and confirmation that `weekly_total_pence === sum_of_daily_records_pence`.
  - `GET /payroll/periods/{id}/employees/{userId}` — Day-by-day breakdown, lines, exceptions, and adjustments for a single guard in a period.
  - `GET /payroll/periods/{id}/runs` — Full run history for a period.
  - `POST /payroll/periods/{id}/calculate` — Runs the Phase B calculation engine for the period, persists a new `payroll_runs` snapshot (`rules_snapshot`, `input_hash`, `payroll_lines`, `payroll_exceptions`), syncs `payroll_daily_pay`, flags any days differing from prior daily records, transitions `OPEN` → `IN_REVIEW`, enforces `request_id` idempotency, and writes an audit log (`409 PERIOD_LOCKED` if locked).
  - `GET /payroll/runs/{id}` — Retrieve a specific run with `rules_snapshot` and persisted `payroll_lines`.
- **Daily Pay (Nightly Job & Manual Generation)**:
  - `GET /payroll/daily` — List generated daily pay records (filter by `date`, `from_date`, `to_date`, `user_id`, `period_id`).
  - `POST /payroll/daily/generate?date=YYYY-MM-DD` — Manually generate or regenerate daily pay for a date (`409 PERIOD_LOCKED` if its week is locked), with `request_id` idempotency and audit logging.
- **Exceptions & Adjustments**:
  - `GET /payroll/exceptions` — List and filter exceptions (`status`, `type`, `user_id`, `period_id`, `work_date`, `blocking`).
  - `PATCH /payroll/exceptions/{id}` — Assign owner or resolve/ignore an exception (`set_payable_time`, `mark_unpaid`, `confirm_unpaid`, `approve`, `approve_overtime`, `ignore`, `assign`) without ever mutating the attendance record.
  - `GET /payroll/adjustments` — List immutable adjustments and reversal links.
  - `POST /payroll/adjustments` — Create an adjustment (`TIME_CORRECTION`, `BONUS`, `DEDUCTION`, `PREVIOUS_PERIOD_CORRECTION`, `ADVANCE_REPAYMENT`) with mandatory `reason` and `request_id`; adjustments targeting a locked period automatically route to the next `OPEN` period.
  - `POST /payroll/adjustments/{id}/reverse` — Create an opposite linked reversal entry (`reverses_id`) with mandatory `reason`, preserving full immutable history.

## [1.3.1] - 2026-12-03

### Payroll Plugin — Phase B (`/payroll/calculate/dry-run`)

#### Added
- `POST /payroll/calculate/dry-run` — Admin-only (`403` for non-admins) read-only payroll calculation endpoint. Loads attendance, shifts, assignments, rates, settings, and approved leave (if Leave plugin is enabled) and executes the pure deterministic calculation engine without saving any periods, runs, lines, adjustments, or approvals. Returns `422 LEAVE_PLANNED_MINUTES_MISSING` if approved leave clashing shifts lack `planned_minutes` from the Leave plugin.

## [1.3.0] - 2026-12-03

### Payroll Plugin — Phase A (`/payroll`)

#### Added
- **Payroll Admin Configuration & Rate Card APIs (Admin only — `403` for managers and guards)**:
  - `GET /payroll/settings` — Retrieve current versioned payroll settings (pay period frequency & start day, `Europe/London` time zone, `GBP` currency, daily pay generation time, query reopen window, approval blocking toggle, default overtime rate, night/weekend/bank holiday premiums, blocking exceptions, and leave pay rules).
  - `PUT /payroll/settings` — Create a new versioned payroll settings snapshot with `request_id` idempotency, integer-pence validation, and audit logging.
  - `GET /payroll/leave-pay-rules` — List paid/unpaid flags per leave type.
  - `PUT /payroll/leave-pay-rules` — Update paid/unpaid flags for leave types with `request_id` idempotency and audit logging.
  - `GET /payroll/rates` — List employees with active hourly rate, overtime override, active branch overrides, upcoming rate, and `has_rate` flag (`missing_rate_only`, `branch_id`, `search`, `as_of` filters).
  - `POST /payroll/rates` — Append an immutable employee rate card row (hourly rate in integer pence, optional fixed/multiplier overtime override, `effective_from` date, mandatory `reason`, `request_id` idempotency, audit log). History is never overwritten.
  - `GET /payroll/rates/{userId}/history` — Retrieve full immutable employee rate card history and employee+branch overrides with computed effective spans.
  - `GET /payroll/branch-rates` — List branch-wide and employee+branch rate overrides.
  - `POST /payroll/branch-rates` — Append an immutable branch or employee+branch rate override with `effective_from`, mandatory `reason`, `request_id` idempotency, and audit log.

---

## [Test Chatbot] - 2026-11-26

- Added the web-only `/test-chatbot/{admin|client}/conversations` and `/test-chatbot/{admin|client}/commands` endpoints in the isolated Test Chatbot stack.
- Added `GET /test-chatbot/admin/metrics` for administrator-only inference measurements.
- Chatbot commands accept an optional `time_zone` for attendance greetings and support an administrator-only `suspend` action with a confirmed preview token.
- See the [Test Chatbot OpenAPI snapshot](test-chatbot.openapi.json) and [implementation guide](AI_IMPLEMENTATION_GUIDE.md) for the test contracts.

## [1.2.0] - 2026-11-24

### Leave Management Plugin (`/leave`)

#### Added
- **Leave Guard APIs**:
  - `GET /leave/types` - Active leave types with user's yearly entitlement, used, pending, and remaining balance.
  - `POST /leave/requests` - Guard leave application supporting single day, half day (`0.5`), multi-day, reason, idempotency `request_id`, and supporting document attachment (`JPG`, `PNG`, `PDF` up to 5 MB).
  - `GET /leave/my-requests` - Personal leave requests list with review statuses and clashing shifts.
  - `POST /leave/requests/:id/cancel` - Guard cancellation of pending requests or approved requests before start date. Reverses balance deductions and restores excluded rota shift days.
- **Rota Integration**:
  - Added additive `leave_days: [...]` field to `GET /me/rota` response without mutating any existing shift structures.
- **Leave Management Portal APIs**:
  - `GET /leave/requests` - Manager review list with status, branch, guard, date, and type filters.
  - `GET /leave/requests/:id` - Full request details, clashing shifts, and immutable audit history.
  - `POST /leave/requests/:id/approve` - Manager approves leave, deducts balance, removes days from `shift_assignments.excluded_dates`, and generates `uncovered_shift` alerts.
  - `POST /leave/requests/:id/reject` - Manager rejects leave with mandatory `manager_note`, restoring pending balance.
  - `POST /leave/manager-requests` - Direct manager leave creation for guards ("added by manager"), with optional auto-approval.
  - `GET /leave/calendar` - Branch monthly calendar coverage view of guards on leave.
  - `GET /leave/balances` - Yearly employee entitlements and usage per branch.
  - `PUT /leave/balances/:id` - Update employee yearly entitlement days.
  - `GET /leave/settings/types` - Complete leave type configuration list.
  - `POST /leave/settings/types` - Create custom leave type.
  - `PUT /leave/settings/types/:id` - Update leave type configuration.

---

## [1.0.0] - 2026-11-23

### Baseline Release - Complete Mobile & Management API Specification

#### Added
- **Complete Swagger 3.0 / OpenAPI Documentation**:
  - Exported canonical `docs/openapi.json` containing 108 paths and 125 operations.
  - Every single route now defines operational tags, concise summary, request body examples, 2xx success examples, and standardized error responses (`400 BadRequest`, `401 Unauthorized`, `403 Forbidden`, `404 NotFound`, `409 Conflict`, `500 InternalServerError`).
  - Strict Bearer token security definitions (`bearerAuth`) attached to all protected routes.
- **Export Automation**:
  - Added npm scripts: `npm run export:swagger` and `npm run docs:openapi` in `rsg-app-backend/package.json` to automatically export Swagger specs directly to `docs/openapi.json`.
- **Mobile API Guide**:
  - Published comprehensive developer manual at `docs/MOBILE_API_GUIDE.md` documenting Docker setup, connection addresses, auth flows, offline queue, geofencing, file uploads, test credentials, and complete mobile endpoints.
- **Documented Missing Manager Routes**:
  - Documented `GET /branches/history` for audit and deleted branch retrieval.
  - Documented `GET /shifts/history` for shift deletions and assignment changes.
  - Documented `POST /shifts/{id}/assignments/{assignmentId}/remove` for single-day and future-day guard unassignment.
  - Documented `DELETE /shifts/{id}` and `POST /shifts/{id}/delete` for shift soft-deletion.
  - Documented `POST /shifts/{id}/restore` for shift recovery.

#### Core Mobile Features Documented
- **Authentication & Identity (`/auth`)**:
  - `POST /auth/login` - Email and password credentials, returns access & refresh tokens.
  - `POST /auth/refresh` - 7-day refresh token rotation.
  - `POST /auth/logout` - Revokes refresh token sessions.
  - `POST /auth/forgot-password` - Sends password reset email.
  - `POST /auth/reset-password` - Resets password using 30-minute token.
  - `GET /auth/me` - Current officer profile.
  - `POST /auth/change-password` - Changes password while authenticated.
  - `POST /auth/face-enroll` - Enrolls biometric face authentication key.
  - `POST /auth/face-login` - Fast biometric login using enrolled face key.
- **Attendance & Geofencing (`/attendance`)**:
  - `POST /attendance/check-in` - Guard clock-in with GPS verification, branch geofencing, and selfie photo.
  - `POST /attendance/upload-checkin-photo` - Multipart selfie upload for clock-in.
  - `POST /attendance/check-out` - Guard clock-out with GPS verification and notes.
  - `GET /attendance/active` - Returns guard's current active shift/attendance record.
  - `GET /attendance/current` - Real-time branch-level attendance overview.
- **Rota & Shifts (`/me`, `/shifts`)**:
  - `GET /me/rota` - Guard's upcoming assigned shifts with branch details and geofence coordinates.
- **QR Patrol (`/patrol`)**:
  - `POST /patrol/scan` - Checkpoint QR verification using signed HMAC-SHA256 tokens and GPS.
  - `GET /patrol/logs` - Recent patrol scan history.
- **Welfare Check Plugin (`/welfare-check`)**:
  - `GET /welfare-check/active` - Active safety check timers for the officer's shift.
  - `POST /welfare-check/respond` - Officer confirms safety (`ok`, `need_assistance`, `emergency`).
  - `GET /welfare-check/attendance/{attendanceId}` - Welfare history for a shift session.
- **SOS Panic Plugin (`/sos`)**:
  - `POST /sos` - Instant emergency panic button triggering manager alerts and GPS tracking.
  - `GET /sos/active` - Current unresolved SOS alerts.
  - `GET /sos/{id}` - Details of a specific SOS emergency.
  - `POST /sos/{id}/guard-update` - Live location & battery level beacon updates while SOS is active.
- **Incidents Plugin (`/incidents`)**:
  - `GET /incidents` - List officer's submitted incidents with status and filters.
  - `GET /incidents/categories` - List active incident categories.
  - `POST /incidents` - Multi-part incident report submission with up to 10 photos/videos.
  - `GET /incidents/{id}` - Incident report details and review status.
  - `GET /incidents/{id}/pdf` - Download official incident summary report PDF.
- **Occurrence Book Plugin (`/occurrence-book`)**:
  - `GET /occurrence-book/entries` - List site occurrence entries with filters (branch, date, type, author, search) and pagination.
  - `POST /occurrence-book/entries` - Submit site occurrence entry with narrative, event time, and up to 5 attachments (JPG, PNG, PDF max 5 MB).
  - `GET /occurrence-book/entries/{id}` - Get occurrence entry details with full immutable version history and attachment links.
  - `POST /occurrence-book/entries/{id}/corrections` - Submit correction creating a new version with mandatory reason, preserving history.
  - `PATCH /occurrence-book/entries/{id}/visibility` - Toggle daily report visibility (Manager only).
  - `GET /occurrence-book/handovers` - List shift handovers with status and checklist summary.
  - `POST /occurrence-book/handovers` - Initiate shift handover with verified checklist items and outstanding tasks.
  - `GET /occurrence-book/handovers/{id}` - View handover details, checklist items, and outstanding actions.
  - `POST /occurrence-book/handovers/{id}/acknowledge` - Next guard acknowledges handover and briefing notes.
  - `GET /occurrence-book/branches/{branchId}/daily-report` - Generate and download official Daily Occurrence Report PDF (including overnight shifts).
  - `GET /occurrence-book/settings/types` - List occurrence entry types.
  - `POST /occurrence-book/settings/types` - Create occurrence entry type (Manager only).
  - `PATCH /occurrence-book/settings/types/{id}` - Update occurrence entry type (Manager only).
  - `GET /occurrence-book/settings/handover-templates` - List handover checklist templates.
  - `POST /occurrence-book/settings/handover-templates` - Create checklist template item (Manager only).
  - `PATCH /occurrence-book/settings/handover-templates/{id}` - Update checklist template item (Manager only).
  - `DELETE /occurrence-book/settings/handover-templates/{id}` - Delete checklist template item (Manager only).
  - `GET /occurrence-book/settings/config` - Get occurrence book config (handover alert timeout).
  - `PATCH /occurrence-book/settings/config` - Update occurrence book config (Manager only).

---

## [1.1.0] - 2026-11-23

### Added - Occurrence Book Plugin
- Added complete backend and web portal implementation for the `occurrence-book` plugin.
- Added 13 new endpoints under `/occurrence-book` covering site event logs, immutable versioning, shift handovers, automated alert triggers for overdue handovers, daily PDF occurrence reports, and manager configuration.
- Full OpenAPI 3.0 schema definitions and Swagger comments registered and exported into `docs/openapi.json`.

---

## [1.3.0] - 2026-11-23

### Added - Leave Management Plugin & Shift Rota Synchronization
- **Plugin Architecture**: Added modular `leave` plugin under `backend/src/plugins/leave` and `web-portal/src/plugins/leave`.
- **New Guard & Manager APIs**:
  - `GET /leave/types` - Active leave categories with requesting user's balance breakdown for current year (entitlement, used, pending, remaining, available).
  - `POST /leave/requests` - Guard leave application (supports multipart/form-data for doctor notes/attachments up to 5 MB, half-day options, minimum notice enforcement, and 3-day medical backdating).
  - `GET /leave/my-requests` - Guard's personal leave requests with status, review notes, and shift clashes.
  - `POST /leave/requests/{id}/cancel` - Cancel a leave request (restores balance and reactivates shift days).
  - `GET /leave/requests` - Manager leave requests list with branch, employee, status, date, and keyword filters.
  - `GET /leave/requests/{id}` - Comprehensive request detail with clash shifts and affected assignments.
  - `POST /leave/requests/{id}/approve` - Manager approval (automatically excludes dates from shift assignments, creates uncovered shift alerts for control room, and deducts balance).
  - `POST /leave/requests/{id}/reject` - Manager rejection (mandatory note, releases reserved pending balance, sends push notification to guard).
  - `POST /leave/manager-requests` - Record leave on behalf of employee (e.g. sick call by phone with optional auto-approval).
  - `GET /leave/calendar` - Branch calendar coverage with daily guard absence details and high-absence warnings.
  - `GET /leave/balances` - Staff yearly leave balances overview by branch.
  - `PUT /leave/balances` - Update employee yearly entitlement days.
  - `GET /leave/settings` - Global leave configuration (medical backdate days, high absence conflict threshold).
  - `PATCH /leave/settings` - Update global leave configuration.
  - `POST /leave/settings/types` - Create custom leave type.
  - `PATCH /leave/settings/types/{id}` - Update custom leave type.
- **Enhanced Existing Endpoint (Backwards-Compatible)**:
  - `GET /shifts/employee/rota`: Added `leaves: [...]` to response object. Does NOT modify or remove any existing fields in `rota: [...]`. Approved leave days continue to be excluded from active assignments.

---

## [1.2.0] - 2026-11-23

### Changed - Mobile Navigation Bar & Shift Page
- **Navigation Bar Restructuring**:
  - Replaced `Insights` tab in the mobile bottom navigation bar with the new `Occurrence Book` (`Occ. Book`) tab.
  - Relocated `Insights` (Attendance, hours worked, punctuality, and shift history) to the **Shift** (`RotaScreen`) page via a dedicated top-level interactive card navigating to the full `InsightsScreen`.
- **Occurrence Book Mobile Integration**:
  - Connected the mobile bottom navigation bar directly to the Daily Occurrence Book plugin (`/occurrence-book`).
  - Active mobile endpoints utilized:
    - `GET /occurrence-book/entries` - Chronological site log entries with branch, date, type, and search filters.
    - `POST /occurrence-book/entries` - Multipart site log entry submission with narrative, event time, and photo attachment.
    - `GET /occurrence-book/entries/{id}` - Full entry details with immutable version history and file attachments.
    - `POST /occurrence-book/entries/{id}/corrections` - Regulatory amendment creating new revision version with mandatory reason.
    - `GET /occurrence-book/handovers` - Shift handovers with status and checklist summary.
    - `POST /occurrence-book/handovers` - Handover submission with equipment checklist, outstanding action items, and briefing notes.
    - `POST /occurrence-book/handovers/{id}/acknowledge` - One-tap acknowledgment by incoming officer.
    - `GET /occurrence-book/settings/types` - Occurrence category types.
    - `GET /occurrence-book/settings/handover-templates` - Handover checklist templates.

---

## Change Entry Template (For Future Updates)

When modifying or adding any API endpoint, append a section following this format:

```markdown
## [Version / Date] - YYYY-MM-DD

### Added / Modified / Deprecated / Fixed
- **[Method] [Endpoint Path]**: Short description of change.
  - **Reason**: Why the change was made.
  - **Request Body Changes**: Added/modified fields, validation rules.
  - **Response Changes**: Added/modified fields.
  - **Backwards Compatibility**: Notes for mobile app compatibility.
```
