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
