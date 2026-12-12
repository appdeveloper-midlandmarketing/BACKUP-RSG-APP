# Payroll Calculation Engine — Implemented Rules (Phase B)

This document summarizes the rules implemented in `rsg-app-backend/src/plugins/payroll/payroll.engine.ts`, `payroll.loader.ts`, and `payroll.timezone.ts` for direct comparison against `Payroll Plugin Design and Logic.md` (`docs/PAYROLL.md`).

---

## 1. Pure Engine & Exact Arithmetic
- **Pure & deterministic**: `calculatePayroll(input)` performs zero database or network calls and never mutates its input. Running twice with the same inputs produces identical outputs and an identical SHA-256 `input_hash`.
- **Whole minutes & integer pence**: Time is counted in integer minutes; money is counted in integer pence.
- **Single half-up rounding per line**: Each output line calculates `amount_pence = Math.floor((minutes * rate_pence + 30) / 60)` once. Totals sum the rounded line amounts.
- **Multiplier math**: Rate multipliers (up to 3 decimal places) use integer milli-multipliers with half-up rounding (`Math.floor((hourlyRatePence * Math.round(multiplier * 1000) + 500) / 1000)`).

## 2. Work Date, Overnight Shifts & Daylight Saving
- **Branch time zone**: Shift start/end and attendance local work dates are resolved in the branch's IANA time zone (default `Europe/London`).
- **Overnight shifts**: An attendance record belongs to the local start date of the shift. If a guard clocks in shortly after midnight for an overnight shift that started the previous day (while assigned to that shift on the previous day), it is attributed to the shift's start date.
- **Daylight Saving Time (DST)**: Local shift boundaries are converted to UTC via iterative offset resolution (`zonedLocalToUtc`), and worked minutes are true elapsed UTC minutes (e.g., 7 hours on spring-forward night, 9 hours on fall-back night).

## 3. Attendance Eligibility & Exceptions (Section 6 Step 1 & Section 8)
An attendance record is paid automatically only when ALL checks pass:
1. Both `check_in_at` and `check_out_at` exist and `status !== 'checked_in'` (else exception `missing_clock_out`).
2. `system_generated === false` (else exception `system_generated_clock_out`).
3. `sync_status === 'synced'` (else exception `pending_sync_or_unverified`).
4. For GPS shifts (`shift.check_type === 'gps'` or `attendance.method === 'gps'`), `inside_geofence !== false` or `geofence_authorized === true` (else exception `outside_geofence`).
5. `fraud_flag !== true` (else exception `fraud_flag`).
6. No overlap (`aStart < bEnd && bStart < aEnd`) with another attendance record of the same guard (else exception `overlapping_attendance` on both records).

- **Admin manual attendance** (`method === 'manual'`): Eligible when the checks above pass, tagged `is_manual: true`, with a non-blocking note.
- **Pending review**: Any day with one or more exceptions has `status: 'PENDING_REVIEW'` and held records pay `0` automatically.

## 4. Rate Resolution (Section 5)
Evaluated per `(user_id, branch_id, work_date)`:
1. **Hourly rate**: employee+branch override valid on `work_date`, else employee rate card valid on `work_date`. If none exists: exception `no_pay_rate` (`0` paid).
2. **Overtime rate**: employee+branch overtime override, else employee overtime override, else branch-wide overtime override, else `settings.default_overtime`. Fixed rates are used as-is; multipliers apply to the resolved hourly rate for `work_date`.
3. **Mid-period changes**: Each day resolves its own rate from `effective_from` / `effective_to`.

## 5. Windows, Lunch Deduction, Overtime & Premiums (Section 6 Steps 2–6)
- **Stored times**: Uses stored rounded `check_in_at` / `check_out_at` without re-rounding.
- **Early arrival**: Time worked before scheduled `S_start` is not paid; recorded as a non-blocking note.
- **Regular window `W`**: Overlap `[max(check_in, S_start), min(check_out, S_end)]`.
- **Lunch deduction**: Deducted from `W` only when `shift.lunch_deduction_minutes > 0` and `W > lunch_deduction_minutes`.
- **Overtime window `E`**: Time worked strictly after `S_end`:
  - If `shift.overtime_enabled`: pays `min(E, overtime_limit_hours * 60)` as overtime; any remainder creates exception `extra_time_above_limit` (unpaid).
  - If `!shift.overtime_enabled`: `E` is unpaid and creates exception `extra_time_not_allowed`.
- **Premiums (no stacking)**: Each paid minute is evaluated against the base rate (regular or overtime) and enabled premiums (`night`, `weekend`, `bank_holiday`) in the branch time zone. Only the **single highest rate** applies per minute. If a premium strictly exceeds the base rate, that minute goes into a `PREMIUM` line at the premium rate; otherwise it stays in `REGULAR` or `OVERTIME`.

## 6. Leave & Absence (Section 7)
- **Leave plugin disabled**: Data loader returns `approved_leaves = []` and appends a warning.
- **Paid leave**: Paid at the guard's normal hourly rate (never overtime rate) for `planned_minutes` (50% half-up if `is_half_day`). `0` planned minutes = no leave pay (non-blocking note).
- **Unpaid leave**: Generates an `UNPAID_LEAVE` line with `minutes = planned_minutes`, `amount_pence = 0` (not treated as absence).
- **Absent without leave**: Planned shift with no matched attendance and no approved leave generates an `ABSENT` line (`amount_pence = 0`) and exception `absent_without_leave`.

---

## 7. Implementation Decisions & Missing Source Fields

1. **Missing in Leave plugin (`leave_requests` / `clash_shifts`)**:
   - Section 7 requires *"Planned minutes must be saved when the leave is approved, because approval removes the shift from the rota."*
   - In the current Leave plugin (`rsg-app-backend/src/plugins/leave/leave.db.ts` and `types.ts`), `leave_requests` has **no `planned_minutes` column**, `affected_assignments` is `NULL`, and `clash_shifts` JSON entries only store `{ assignment_id, shift_id, shift_name, branch_id, branch_name, start_time, end_time, date }` without `planned_minutes` or `lunch_deduction_minutes`.
   - Per Phase B instructions, the Leave plugin was **not** modified and the data loader **does not guess**: if an approved leave day has clashing shifts without `planned_minutes`, `payrollDataLoader` stops with HTTP `422 LEAVE_PLANNED_MINUTES_MISSING`.
2. **Lunch deduction placement within `W` for premium evaluation**:
   - When `W` spans multiple premium boundaries (e.g., day-to-night), `lunch_deduction_minutes` is excluded from the middle of `W` (`midOffset = floor((W_raw - lunch) / 2)`) so day/night edge minutes are preserved accurately.
3. **Geofence & fraud flags in `attendance`**:
   - `prisma/schema.prisma` `Attendance` does not store `inside_geofence`, `geofence_authorized`, or `fraud_flag` columns. The data loader computes `inside_geofence` for GPS shifts via Haversine distance against `(branch.lat, branch.lng, branch.radius_m)` and defaults `geofence_authorized` and `fraud_flag` to `false` (while the pure engine supports all flags for unit tests and future schema/override extensions).
4. **Unscheduled attendance (`shift_id = null`)**:
   - Treated as regular hours (`W = [check_in, check_out]`, `E = 0`, `lunch = 0`) with a non-blocking note.
5. **Half-day leave rounding**:
   - Half-day planned minutes use `Math.floor((planned_minutes + 1) / 2)` (half-up to whole minutes).

---

## 8. Phase C — Persistence, Daily Pay, Exceptions & Adjustments

Implemented in `rsg-app-backend/src/plugins/payroll/payroll.db.ts`, `payroll.periods.ts`, `payroll.phase-c.service.ts`, and `payroll.cron.ts`:

### Tables (`payroll_` prefix)
- `payroll_periods`: pay periods (`start_date`, `end_date`, `pay_frequency`, `status` = `OPEN` | `IN_REVIEW` | `APPROVED` | `LOCKED`, `current_run_id`).
- `payroll_runs`: immutable calculation run history (`run_number`, `calculated_at`, `calculated_by`, `rules_snapshot` JSON, `input_hash`, `totals_json`, `changed_dates_json`, `is_current`, `request_id`).
- `payroll_lines`: persisted output lines per run (`REGULAR`, `OVERTIME`, `PREMIUM`, `PAID_LEAVE`, `UNPAID_LEAVE`, `ABSENT`, `ADJUSTMENT`), in integer minutes and integer pence.
- `payroll_daily_pay`: daily pay per `(user_id, work_date)` with `UNIQUE(user_id, work_date)` so repeated job runs never create duplicates; tracks `PROVISIONAL`, `PENDING_REVIEW`, `IN_PROGRESS` (plus `APPROVED`/`LOCKED` in Phase D) and `differs_from_calculation`.
- `payroll_exceptions`: tracked exceptions deduplicated per `(period_id, dedup_key)` with `status` (`open`, `resolved`, `ignored`), `owner_id`, `resolution`, `resolution_note`, `adjustment_id`, `resolved_by`, `resolved_at`.
- `payroll_adjustments`: append-only adjustments (`TIME_CORRECTION`, `BONUS`, `DEDUCTION`, `PREVIOUS_PERIOD_CORRECTION`, `ADVANCE_REPAYMENT`) with mandatory `reason`, `created_by`, `reverses_id`, and `original_period_id`.

### Key Rules & Decisions
1. **Single Calculation Engine**: Every period run (`POST /payroll/periods/{id}/calculate`) and every daily pay run (nightly cron + `POST /payroll/daily/generate?date=`) invokes `payrollDataLoader.loadInputs` + `calculatePayroll` from Phase B without duplicating any pay, overtime, premium, or rounding rules.
2. **Periods & Upcoming Buffer**: Periods are auto-created from `settings.pay_frequency` (`weekly` Monday–Sunday by default, `fortnightly`, or `monthly`) and `ensureUpcomingPeriods()` ensures the current period plus the next 4 periods always exist. Overnight shifts belong to the period of their local start date.
3. **In-Progress Daily Pay**: When generating daily pay (`mode: 'daily'`), a shift still running or missing a clock-out (`!check_out_at || status === 'checked_in'`) with no other open exceptions is stored as `IN_PROGRESS` and automatically regenerated on subsequent nightly runs until clocked out or resolved.
4. **Weekly Total == Sum of Daily Records**: Both `Calculate` and daily generation apply the same adjustments and resolved-exception overrides for each `(user_id, work_date)`. When `Calculate` finds an existing `payroll_daily_pay` row whose gross pence, paid minutes, or status differs, it flags `differs_from_calculation = true`, records the delta in `payroll_runs.changed_dates_json`, and syncs `payroll_daily_pay` so `weekly_total_pence === sum_of_daily_records_pence`.
5. **Exception Resolution Never Mutates Attendance**: Resolving `missing_clock_out` or `system_generated_clock_out` with `set_payable_time` creates an immutable `TIME_CORRECTION` adjustment (`payable_start_at`/`payable_end_at`) applied in-memory during calculation, leaving the source `attendance` table untouched. Approving `extra_time_not_allowed` / `extra_time_above_limit` computes the exact overtime delta through `calculatePayroll` and stores a `TIME_CORRECTION` adjustment.
6. **Immutable Adjustments & Locked Period Routing**: Adjustments cannot be deleted or updated. Reversals (`POST /payroll/adjustments/{id}/reverse`) insert a negated entry with `reverses_id` pointing to the original. Adjustments (or reversals) targeting a `LOCKED` or `APPROVED` period are automatically routed into the next `OPEN` period with `original_period_id` preserved.
7. **Nightly Cron**: `initPayrollJobs()` checks every minute in `settings.timezone` (default `Europe/London`) and runs `runNightlyDailyPayJob` once per local day when local `HH:mm` matches `settings.daily_pay_generation_time` (default `06:00`).

---

## 9. Phase D — Simplified 3-Stage Flow, Atomic Approve-and-Lock, Reopen, Guard Own-Pay & Pay Queries

Implemented in `rsg-app-backend/src/plugins/payroll/payroll.db.ts`, `payroll.phase-d.service.ts`, and `payroll.upload.ts`:

### Tables (`payroll_` prefix)
- `payroll_periods` (extended): `unlocked_by`, `unlocked_at`, `unlock_reason`, `data_changed_after_approval`, `data_changed_details`, `data_changed_detected_at`.
  - **UI 3-stage mapping**: `OPEN` → **Week running**, `IN_REVIEW` → **Check**, `APPROVED` / `LOCKED` → **Approved** (frozen, shown with a small lock icon).
- `payroll_period_history`: immutable log of stage transitions (`CALCULATED`, `APPROVED`, `LOCKED`, `APPROVED_AND_LOCKED`, `UNLOCKED`) with actor, timestamp, run number, and reason.
- `payroll_tickets`: guard pay queries (`OPEN`, `IN_REVIEW`, `ANSWERED`, `RESOLVED`, `REOPENED`), category (`missing_hours`, `wrong_rate`, `overtime_not_paid`, `leave_pay`, `deduction`, `other`), owner, resolution outcome (`NO_CHANGE`, `ADJUSTMENT_CREATED`, `ATTENDANCE_CORRECTED`, `OTHER`), `linked_adjustment_id`, `alert_id`, `reopen_count`.
- `payroll_ticket_messages`: immutable append-only message thread with `attachments_json` (up to 3 JPG/PNG/PDF attachments, 5 MB each).

### Key Rules & Decisions
1. **Shared Approval Readiness & Atomic Approve-and-Lock (`POST /payroll/periods/{id}/approve-and-lock`)**: `evaluatePeriodApprovalReadiness()` evaluates all approval checks (current run exists, zero open blocking exceptions, `combined_input_hash` unchanged since last check, and zero open pay queries when `settings.block_approval_with_open_queries = true`). Both `GET /payroll/periods/{id}/summary` (`approval_checklist`) and `POST /payroll/periods/{id}/approve-and-lock` (plus legacy `/approve`) share this exact check so UI checklist items and API `409 APPROVAL_REFUSED` reasons always match. `approveAndLockPeriod()` executes the `payroll_periods` update (`status = 'LOCKED'`, `approved_by/at`, `locked_by/at`), `payroll_daily_pay` freeze, and `payroll_period_history` (`APPROVED_AND_LOCKED`) insert inside **one `prisma.$transaction`** and emits `period_updated`. Legacy `/approve` and `/lock` remain working unchanged.
2. **Freeze & Post-Approval Change Flagging**: Approval freezes `payroll_runs`, `payroll_lines`, and `payroll_daily_pay`. When source attendance, leave, rates, or settings change afterwards, `detectDataChangedAfterApproval()` sets `data_changed_after_approval = true` and `data_changed_details` on `payroll_periods` without ever changing frozen amounts.
3. **Reopen Week (`POST /payroll/periods/{id}/unlock`)**: Requires a plain reason, transitions back to `IN_REVIEW` (**Check**), restores `payroll_daily_pay` to provisional status, emits `period_updated` (so Billing immediately moves hours back to **Waiting for week approval**), and starts a new run revision (`run_number + 1`) while retaining the old approved run in `payroll_runs` and history.
4. **Guard Own-Pay Privacy**: `/payroll/me/*` routes are strictly scoped to `req.user.id` (`403 FORBIDDEN` if targeting another user). Held-back days (`PENDING_REVIEW` / `IN_PROGRESS`) return `amount_pence: null` so guards never see a final `0`.
5. **Tickets, Alerts & Notifications**: Guard ticket creation raises an `open` alert (`type: 'payroll_query'`) in the core `alerts` queue; admin replies and resolutions create core `notifications` for the guard. Pay-changing resolutions require or create a linked adjustment (auto-routed to the next `OPEN` period if locked, with an explicit explanation in `resolution_note`). Messages and status history cannot be edited or deleted.

---

## 10. Phase F — Exports (XLSX Workbook, CSV ZIP & Saved History)

Implemented in `rsg-app-backend/src/plugins/payroll/payroll.phase-f.service.ts` and `payroll.export.zip.ts`:

### Table (`payroll_` prefix)
- `payroll_exports`: `id`, `period_id`, `run_id`, `run_number`, `format` (`xlsx` | `csv`), `file_name`, `file_path`, `mime_type`, `size_bytes`, `checksum` (SHA-256 hex), `include_id_number`, `exported_by`, `exported_by_name`, `exported_at`, `request_id`.

### Key Rules & Decisions
1. **Frozen Run Only**: `GET /payroll/periods/{id}/export` rejects `OPEN` and `IN_REVIEW` periods (`409 PERIOD_NOT_APPROVED`) and reads solely from the frozen `current_run` (`payroll_runs`, `payroll_lines`, and pre-approval `payroll_adjustments` / resolved `payroll_exceptions`). Subsequent source changes never change export output.
2. **Exact Arithmetic & Formatting**: Money remains stored in integer pence and converts only at export (`pence / 100` integer split) so totals equal period totals with zero floating-point drift. XLSX exports store numeric cells with currency (`£#,##0.00`) and hour (`0.00`) number formats, dynamic column widths, and OOXML frozen row 1 panes (`ySplit="1" state="frozen"`). CSV exports bundle `summary` and `daily-detail` CSVs with UTF-8 BOM in a ZIP archive (`zlib` deflate).
3. **Spreadsheet Formula Injection & Privacy**: Any text cell starting with `=`, `+`, `-`, `@`, tab, or carriage return is prefixed with `'` (`sanitizeSpreadsheetText`) and written as a plain string cell (`t: 's'` in XLSX, quoted text in CSV). Optional `include_id_number` (default `false`) toggles the guard's `id_number` column; phone numbers, addresses, emails, and other personal fields are never exported.
4. **Checksummed Storage & Re-Download**: Every export saves its exact bytes on disk + metadata/checksum in `payroll_exports` and logs `PAYROLL_EXPORT` to `audit_logs`. `GET /payroll/exports/{exportId}/download` re-verifies the SHA-256 checksum before streaming the saved bytes and logs `PAYROLL_EXPORT_DOWNLOAD`.

---

## 11. Phase G — Client Billing Reconciliation

Implemented in `rsg-app-backend/src/plugins/payroll/payroll.phase-g.service.ts` and documented in [PAYROLL_BILLING.md](PAYROLL_BILLING.md). Reads worked hours exclusively from the frozen `payroll_lines` of `period.current_run_id` for `APPROVED`/`LOCKED` weeks (never recalculates worked time and never exposes guard names, pay rates, or PII). As soon as a week is approved via `/approve-and-lock` (or `/approve`), its frozen worked hours appear in Billing automatically; unapproved finished days show as `PENDING_APPROVAL` (**Waiting for week approval**) with `period_id`, `period_start_date`, and `period_end_date` linking to Pay Periods (never billed before approval); reopening a week via `/unlock` immediately moves its hours back to **Waiting for week approval**. Reconciles against effective-dated `payroll_client_contracts`, tracks shortfall variance explanations and client-requested extra hours in `payroll_billing_days` + `payroll_billing_day_history`, and saves monthly XLSX/PDF exports (`"Billing summary, not an invoice"`) into `payroll_exports`.

---

## 12. Live Payroll & Daily Pay (Engine-Backed, Non-Persisted)

Implemented in `rsg-app-backend/src/plugins/payroll/payroll.live.service.ts`, `payroll.engine.ts` (`evaluateRateAtInstant`), and `payroll.cron.ts` (`tickClosedAttendanceWatcher`):

### Key Rules & Decisions
1. **Single Calculation Engine (`calculatePayroll`)**: Live shift earnings NEVER duplicate pay rules. `evaluateLiveShiftWithEngine` constructs an in-memory temporary clock-out on the active attendance record and calls `calculatePayroll` directly (zero DB writes). Live figures are never saved to `payroll_daily_pay`, `payroll_runs`, `payroll_lines`, `payroll_exports`, or billing.
2. **Update Mode (`settings.live_update_mode`)**:
   - `HOURLY` (default): temporary clock-out is `check_in_at + floor(elapsed / 3600) * 1h`; `next_update_at` points to the next completed hour mark (capped at the shift's maximum payable end).
   - `EVERY_MINUTE`: temporary clock-out is `check_in_at + floor(elapsed / 60) * 1m`; `next_update_at` points to the next minute mark.
3. **Current Rate & Kind (`evaluateRateAtInstant`)**: Reuses the engine's exact `evaluateIntervalMinutes` + `computeShiftWindowInTimezone` logic for the current minute to determine `current_rate_pence` and `current_rate_kind` (`normal`, `overtime`, `night`, `weekend`, `bank_holiday`, or `none`) with single-highest-rate-wins (no stacking).
4. **Waiting for Clock-Out (`WAITING_FOR_CLOCK_OUT`)**: Once `asOf` reaches or passes the shift's payable ceiling (`scheduled_end` when overtime is disabled, `scheduled_end + overtime_limit_hours` when overtime is enabled, or 24h for unscheduled shifts), `state` switches to `WAITING_FOR_CLOCK_OUT`, `next_update_at` becomes `null`, and `earned_so_far_pence` stops growing at the payable cap.
5. **15-Second Caching & Instant Invalidation**: `GET /payroll/live` caches responses per `(client_id, branch_id)` for 15 seconds and immediately invalidates on any `rate_updated`, `attendance_changed`, `daily_pay_generated`, `period_updated`, or `settings_updated` event.
6. **Shift-Close Final Daily Pay & 1-Minute Watcher**:
   - `onAttendanceCompleted` generates `payroll_daily_pay` immediately using an idempotent `request_id` incorporating `check_out_at` (`checkout-daily-<attendanceId>-<checkOutIso>`).
   - `tickClosedAttendanceWatcher` runs every minute to catch any closed attendance missed by hooks or whose clock-out was corrected later (regenerating without duplicates for non-approved/non-locked weeks), while the nightly cron at `daily_pay_generation_time` remains as the daily safety net.
7. **Effective Date & Time on Rate Cards**: Optional `effective_from_time` (`HH:mm`) on `payroll_employee_rates` and `payroll_branch_rates` allows mid-day rate transitions (both live and final daily pay apply the new rate strictly from `effective_from` + `effective_from_time`). Saving a rate card also refreshes provisional open-week daily pay rows on or after `effective_from`.
8. **Admin & Mobile Agreement**: Both `GET /payroll/live` (admin) and `GET /payroll/me/live` (guard) invoke `evaluateLiveShiftWithEngine` with identical inputs, guaranteeing identical server-computed figures.
