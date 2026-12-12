# Payroll Plugin: Design and Logic

Region Security Guarding | Draft v3, daily pay and pay queries added | 3 December 2026

## 1. Purpose and scope

Payroll calculates how many hours each guard worked, what they are owed (gross pay), and gives the admin a controlled way to review, approve, lock and export the result.

**In scope:** valid worked hours, overtime at the rate set in the admin portal, paid and unpaid leave, absences, manual adjustments, daily pay, weekly pay periods (Monday to Sunday), approval and lock, pay queries (tickets) from guards, exports, audit trail.

**Out of scope:** tax, National Insurance, pension, student loan, statutory holiday pay averaging, official payslip delivery. Every export is labelled: Approved hours and gross pay only, not final payroll. The accountant or payroll software (Sage, Xero) completes the legal payroll.

## 2. Golden rules

1. **Pay only for valid time.** Only attendance the guard genuinely recorded (real clock-in and clock-out, synced to the server, inside the geofence) is paid automatically. Anything doubtful becomes an exception and is not paid until it is resolved with a reason.
2. **Payroll never edits other data.** It reads attendance, shifts, leave and employees, and writes only to its own tables (prefix `payroll_`). Corrections are separate adjustment records.
3. **Overtime uses the overtime rate configured in the admin portal.** No hidden rule or hard-coded multiplier.
4. **Approved results are frozen.** A snapshot of every line and of the rules used is stored, so later changes never alter an approved or locked period.
5. **Same input gives the same output.** Running the calculation twice gives identical numbers.
6. **Exact arithmetic.** Time is counted in whole minutes and money in pence (integers), never floating point.
7. **Everything is audited:** who, when, what, why.
8. **It is a plugin.** Own folders, own tables, one line in each plugin list. Turning it off must not affect any other feature.

## 3. Plugin structure and dependencies

- `backend/src/plugins/payroll`: routes, services, calculation engine (pure functions), jobs, migrations.
- `web-portal/src/plugins/payroll`: pages and sidebar menu.
- `mobile/src/plugins/payroll`: My Pay screens where a guard sees their own daily and weekly pay and raises pay queries (confirmed, built in the last phase).

**Reads (read only):**

- Attendance: clock-in and clock-out, method, sync status, system\_generated flag, GPS accuracy, fraud flags.
- Shifts and assignments: scheduled start and end, lunch deduction, overtime on/off and limit.
- Leave plugin: approved leave days with the planned minutes of each day.
- Employees: name, status, hourly rate. Branches: time zone and client.

If the Leave plugin is off, no leave lines are created and the period shows a warning. If a period has no attendance, show a clear empty state.

## 4. Settings in the admin portal

Payroll Settings page (admin only):

- **Pay period:** weekly, Monday to Sunday (default), fortnightly or monthly; start day (default Monday); company time zone (default Europe/London); currency GBP; daily pay generation time (default 06:00); days a guard can reopen a query (default 7); block approval while queries are open (default off).
- **Overtime default rate:** choose one type: a fixed amount per hour (for example 18.00) or a multiplier of the hourly rate (for example 1.5).
- **Overtime override** per employee and per branch (optional).
- **Leave pay:** a paid / unpaid flag for each leave type (annual, casual, medical paid by default; unpaid leave unpaid).
- **Premiums (amounts set by the admin):** night, weekend and bank holiday premiums, each a fixed hourly amount or a multiplier chosen by the admin, plus the night hours window, the weekend days and a bank holiday calendar.
- **Blocking exceptions:** which exception types stop approval (default: all).
- **Rate cards:** hourly rate per employee with an effective-from date, and an optional per-branch override.

## 5. Rate resolution

For each work date (the local date the shift starts, in the branch time zone; an overnight shift belongs to its start date):

1. **Hourly rate:** employee + branch override valid on that date, else the employee's rate valid on that date. If none exists: exception No pay rate, and nothing is paid for that day until it is fixed.
2. **Overtime rate:** employee override, else branch override, else global default. A fixed amount is used as it is; a multiplier is applied to the hourly rate of that date.
3. A rate change in the middle of a period applies from its effective date only; earlier days keep the old rate. Rate history is never overwritten. A change creates a new row with a reason.

## 6. Calculation logic (per shift)

Inputs: attendance record A (clock-in, clock-out, flags) and shift S (scheduled start and end in the branch time zone, converted to UTC; lunch deduction minutes; overtime on/off; overtime limit in hours).

**Step 1: Eligibility.** A is paid automatically only if all of these are true:

- It has both a clock-in and a clock-out made by the guard.
- The clock-out is not system-generated.
- It is synced and verified by the server.
- For GPS shifts the position was inside the geofence (or an authorised exception is recorded).
- No fraud flag (impossible travel, suspicious GPS, duplicate scan).
- No overlap with another attendance of the same guard.

Admin manual attendance is eligible but labelled manual and listed for approval. If any check fails, create an exception (section 8) and do not pay that record yet.

**Step 2: Use the stored times.** Attendance already holds times rounded by the 5 minute rule. Payroll uses them exactly as stored and never rounds again (no double rounding).

**Step 3: Split into windows.** W = the overlap of \[clock-in, clock-out\] with \[scheduled start, scheduled end\]. Extra time E = worked time after the scheduled end. Time worked before the scheduled start is not paid: it is shown as a non-blocking note, and the admin can pay it with an adjustment.

- Regular minutes = length of W minus the lunch deduction (only if the shift has lunch deduction enabled and W is longer than the lunch minutes).
- Arriving late or leaving early makes W shorter, so pay reduces automatically.

**Step 4: Overtime.**

- Shift has overtime enabled: overtime minutes = min(E, limit in minutes). Anything above the limit becomes the exception Extra time above limit.
- Shift has overtime disabled: E is not paid. It becomes the exception Extra time not allowed, which the admin can approve (creating an adjustment) or ignore.
- Overtime is only the time worked after the scheduled shift end (confirmed). The weekly working hours of an employee are not used for overtime, so hours are never counted twice.

**Step 5: Premiums.** Night, weekend and bank holiday minutes are found by overlapping the paid minutes with the night window, the weekend days and the bank holiday calendar (branch time zone). The admin sets the amount of each premium in the admin portal, as a fixed hourly rate or a multiplier. For each minute the single highest applicable rate is used (normal, overtime, night, weekend or bank holiday), so rates never stack. A premium minute is paid at that rate instead of the normal rate.

**Step 6: Amounts.**

- Regular pay = regular minutes / 60 x hourly rate (a night, weekend or bank holiday minute uses that premium rate when it is higher).
- Overtime pay = overtime minutes / 60 x overtime rate (or the premium rate when it is higher).
- Each line is rounded half-up to whole pence once. Totals are sums of rounded lines.

**Step 7: Daylight saving.** Scheduled times are converted to UTC using the branch time zone and worked time is real elapsed minutes. A night shift on the clock-change night is paid for the real hours worked.

## 7. Leave, unpaid leave and absence

For each approved leave day of a guard in the period:

- **Paid leave type:** paid minutes = the planned paid minutes of the shift(s) the guard had that day. Planned minutes must be saved when the leave is approved, because approval removes the shift from the rota. Paid at the normal hourly rate, never the overtime rate. A half day = 50 percent of that day.
- **Unpaid leave type:** amount is 0. A line Unpaid leave with its minutes is still shown, so the admin sees it was deliberate. It is not an absence.
- **No shift planned that day:** no leave pay (nothing was lost).
- **Leave cancelled after approval:** the next calculation removes the leave line and the shift counts as normal. If the period is already locked, make an adjustment in the next period.
- **Absent:** a planned shift with no attendance and no approved leave pays 0 and creates the exception Absent without leave, for the admin to confirm (for example a sick call with no leave record).
- Leave never counts towards overtime.

Not handled in v1: UK statutory holiday pay averaging (left to the accountant).

## 8. Exceptions

| Exception | When | How to resolve |
| --- | --- | --- |
| Missing clock-out | Guard never clocked out | Admin enters the payable end time with a reason, or marks unpaid |
| System-generated clock-out | Auto clock-out proves nothing | Same as above |
| Pending sync or unverified | Record not confirmed by the server | Wait for sync, or admin decision |
| Outside geofence | No authorised exception | Approve with a reason, or mark unpaid |
| Fraud flag | Impossible travel, suspicious GPS | Review, then approve or mark unpaid |
| Overlapping attendance | Two records at the same time | Admin picks the valid one |
| No pay rate | No rate for that date | Add a rate card |
| Extra time above limit / not allowed | Overtime rules | Approve as overtime, or ignore |
| Absent without leave | Shift planned, no attendance, no leave | Confirm unpaid, or add leave |

Each exception has a status (open, resolved, ignored), an owner, a resolution note, and who and when. A period cannot be approved while a blocking exception is open. Resolving never edits the attendance record. It creates a payroll adjustment of type time correction.

## 9. Adjustments

Types: time correction (sets the payable start or end for one attendance), bonus, deduction, correction of a previous period, and advance repayment (optional). Each needs a reason, an amount or minutes, and who and when. Adjustments can never be deleted. A mistake is reversed with a new opposite entry linked to the original. An adjustment for a locked period goes into the next open period.

## 10. Pay period workflow

The admin web UI shows three plain stages everywhere (list, detail, filters, history) as a stepper:

1. **Week running** (backend `OPEN`): periods are created automatically (the next 4 always exist). Daily pay updates automatically as shifts finish. Main action: **Start check** (calculates the week; asks for confirmation with a warning if the week has not ended yet).
2. **Check** (backend `IN_REVIEW`): a calculation run is stored (run number, time, snapshot of the rules) and exceptions appear. Resolve problems, resolve open queries if required, and click **Check again** if data changed. Above **Approve week**, a **Before you approve** checklist shows green ticks or red crosses matching the server checks. Main action: **Approve week** (enabled only when all checklist items are green).
3. **Approved** (backend `APPROVED` or `LOCKED`, shown with a small lock icon): **Approve week** approves and locks the week in one database transaction (`POST /payroll/periods/{id}/approve-and-lock`). Pay amounts are frozen and worked hours appear in Billing automatically with no extra step. No edit buttons are shown; actions are **Export**, **View in Billing**, and **Reopen week** (uses the existing unlock rules: requires an admin and a plain reason, moves the week back to **Check**, moves its Billing hours back to **Waiting for week approval**, starts a new run revision, and keeps the previous approved run in History). Legacy separate `/approve`, `/lock`, and `/unlock` endpoints remain supported.

If attendance or leave changes after approval, the period shows Data changed after approval. The admin decides to reopen the week or to make an adjustment in the next running week.

## 11. Daily pay (generated every day)

The system generates a daily pay record for every guard every day, and the weekly pay period (Monday to Sunday) collects them.

- **When:** a nightly job (default 06:00 Europe/London, set in settings) generates the previous day. A shift belongs to the day it starts, so an overnight shift is generated after it has ended. A shift still running, or without a clock-out yet, is shown as In progress and is generated at the next run.
- **What:** for each guard and day: regular, overtime, premium, paid leave, unpaid leave and absent lines, with minutes and amount. It uses the same calculation rules as sections 6 to 9: one engine, never two copies.
- **Status of a day:** in the weekly grid, plain day chips show **Live** (clocked in now), **Final (waiting for week approval)** (backend `PROVISIONAL`), **Needs checking** (backend `PENDING_REVIEW`), and **Approved** (backend `APPROVED` / `LOCKED`). A day never changes after its week is approved.
- **Guard view:** the guard sees each day as it is generated, clearly marked Provisional until the week is approved, then Approved. A day held back by an exception shows Pending review, never a final zero.
- **Weekly period:** the week is the unit of approval. Its total always equals the sum of its 7 daily records. When the admin presses Calculate, the engine recomputes all 7 days from the source data, and any day that differs from its provisional record is highlighted.
- **Manual run:** the admin can generate or regenerate any day that is not in a locked week. Every run is saved with its time and who or which job ran it.

## 12. Pay queries (tickets)

A guard who doubts any pay can raise a query, and the admin solves it in the admin portal. A query never changes pay directly: any change goes through an adjustment or an attendance correction, with a reason.

- **Raise:** from a day or a week in My Pay (mobile). Fields: category (missing hours, wrong rate, overtime not paid, leave pay, deduction, other), the day or week it is about, a message, and an optional photo or file (JPG, PNG, PDF up to 5 MB). A guard can raise queries only about their own pay.
- **Statuses:** OPEN, IN REVIEW, ANSWERED, RESOLVED, REOPENED. The guard can reopen a resolved query within the reopen window (default 7 days).
- **Admin side:** a Pay Queries queue with filters (status, category, guard, week, owner, age), an owner assigned to each query, a reply thread, and the day's calculation (Why this amount) beside the ticket. Quick actions: create an adjustment, open the attendance record, resolve an exception, or resolve with No change and an explanation.
- **Resolution:** an outcome (No change, Adjustment created, Attendance corrected, Other), a note the guard can read, and a link to the adjustment if there is one. If the week is locked, the adjustment goes into the next open period and the guard is told so.
- **Notifications:** the admin gets an alert for each new query. The guard gets a notification for each reply and when the query is resolved. Open queries show as a badge on the week and on the admin Dashboard.
- **Approval:** open queries of a week are listed on its approval screen. By default they do not block approval (setting: block approval while queries are open).
- **History:** messages and status changes can never be edited or deleted, and everything is in the audit log.

## 13. Data model (tables with prefix payroll\_)

- **payroll\_settings:** pay frequency, week start day, time zone, overtime mode, default overtime type and value, premium settings, blocking exception types, version, changed\_by.
- **payroll\_employee\_rates:** user\_id, hourly\_rate, overtime\_type, overtime\_value (empty = use default), effective\_from, effective\_to, reason, created\_by.
- **payroll\_branch\_rates:** branch\_id, optional user\_id, hourly rate or overtime override, effective dates.
- **payroll\_leave\_pay\_rules:** leave\_type\_id, is\_paid.
- **payroll\_periods:** start\_date, end\_date, status, current\_run\_id, approved\_by and at, locked\_by and at.
- **payroll\_runs:** period\_id, run\_number, calculated\_at and by, rules\_snapshot (JSON), input\_hash, is\_current.
- **payroll\_lines:** run\_id, user\_id, work\_date, attendance\_id, shift\_id, branch\_id, line\_type (REGULAR, OVERTIME, PAID\_LEAVE, UNPAID\_LEAVE, ABSENT, PREMIUM, ADJUSTMENT), minutes, rate\_pence, amount\_pence, note.
- **payroll\_exceptions:** period\_id, user\_id, attendance\_id, type, blocking, status, owner\_id, resolution, resolved\_by and at.
- **payroll\_adjustments:** period\_id, user\_id, attendance\_id (optional), type, minutes, amount\_pence, reason, created\_by, reverses\_id.
- **payroll\_exports:** period\_id, run\_id, type, file path, checksum, exported\_by and at.

Added for daily pay and pay queries:

- **payroll\_daily\_pay:** user\_id, work\_date, period\_id, status (provisional, approved, locked), minutes and amount\_pence per line type, generated\_at and by (job or admin).
- **payroll\_tickets:** user\_id, period\_id, work\_date, category, subject, status, owner\_id, resolution type and note, linked adjustment\_id, created\_at, resolved\_at.
- **payroll\_ticket\_messages:** ticket\_id, author, role (guard or admin), body, attachment, created\_at. Never edited or deleted.

Audit uses the existing audit\_logs table.

## 14. APIs (admin and guard own-data, complete Swagger)

- GET and PUT `/payroll/settings`
- GET and POST `/payroll/rates` (history kept)
- GET `/payroll/periods`, GET `/payroll/periods/{id}/summary`
- POST `/payroll/periods/{id}/calculate` (also a dry-run option that saves nothing)
- GET `/payroll/periods/{id}/employees/{userId}` (day by day, with source records)
- GET and PATCH `/payroll/exceptions`
- POST `/payroll/adjustments`
- POST `/payroll/periods/{id}/approve-and-lock` (single transaction), plus legacy `/approve`, `/lock`, `/unlock` (reopen, reason required)
- GET `/payroll/periods/{id}/export?format=csv|xlsx`
- GET `/payroll/runs/{id}`

* GET `/payroll/daily?date=` and POST `/payroll/daily/generate?date=` (admin manual run, never for a locked week)
* GET `/payroll/tickets`, PATCH `/payroll/tickets/{id}` (assign, status), POST `/payroll/tickets/{id}/messages`, POST `/payroll/tickets/{id}/resolve`

Guard endpoints (own data only): GET /payroll/me/days, GET /payroll/me/periods and GET /payroll/me/periods/{id}, POST and GET /payroll/me/tickets, POST /payroll/me/tickets/{id}/messages, POST /payroll/me/tickets/{id}/reopen. Every write uses a request\_id, server-side validation and an audit entry.

## 15. Web portal screens

Sidebar menu Payroll with sub items:

1. **Periods:** list of weeks (for example Mon 7 Dec to Sun 13 Dec) with the 3-stage filter (**Week running**, **Check**, **Approved** with lock icon), tooltips, "What do these mean?" help link, and totals.
2. **Period detail:** a 3-stage stepper (**Week running** → **Check** → **Approved**), one main button per stage (**Start check**, **Approve week** with the **Before you approve** checklist, or **Export** / **View in Billing** / **Reopen week**), and a Monday-to-Sunday weekly grid with plain day chips (**Live**, **Final (waiting for week approval)**, **Needs checking**, **Approved**). Click a day for its breakdown.
3. **Guard breakdown:** day by day with the source attendance, and a Why this amount panel that shows each calculation step.
4. **Exceptions:** all open items with filters and resolve actions.
5. **Rates and Rules:** settings, rate cards, overtime rates, leave pay flags.
6. **Exports and History:** downloads, runs, and stage/reopen history.
7. **Billing:** shows frozen worked hours automatically as soon as a week is approved; finished days from unapproved weeks show as **Waiting for week approval** with a link to that week in Pay Periods, and reopening a week returns its hours to **Waiting for week approval**.

**Pay Queries** (one more sub item): the queue of guard queries with filters and owner, the reply thread, the day's Why this amount panel beside it, and quick actions to create an adjustment, open the attendance record or resolve. A badge shows open queries on the Dashboard and on each week.

Rates and pay are shown only to the admin role. The guard sees only their own daily and weekly pay, and the status of their own queries, in the mobile app.

## 16. Access and security

- Payroll is visible to the admin role and, for their own data only, to each guard. A guard sees only their own pay, each day marked Provisional until the week is approved and Approved after that, and never anyone else's. Clients never see anything about pay.
- Every view or export of pay data is logged. Exports contain only what is needed.
- Pay data never appears in the client portal, in other guards' screens, or in logs.
- Approval and lock are one-way transactions with idempotent requests.

## 17. Worked example

Ravi: hourly rate 12.00, overtime fixed 18.00. Shift 08:00 to 20:00, lunch deduction 30 min, overtime on, limit 2 hours.

| Day | What happened | Pay |
| --- | --- | --- |
| Mon | In 08:00, out 20:50. Regular 720 - 30 = 690 min = 11.5 h x 12.00 = 138.00. Extra 50 min (within limit): 50/60 x 18.00 = 15.00 | 153.00 |
| Tue | Annual leave (paid), planned 690 min | 138.00 |
| Wed | Unpaid leave (line shown) | 0.00 |
| Thu | No clock-out: exception. Admin sets payable end 20:00 with a reason | 138.00 |
| Fri | Absent without leave, confirmed unpaid | 0.00 |

Week gross = 153.00 + 138.00 + 0.00 + 138.00 + 0.00 = **429.00**.

Each row above is one daily pay record, generated the next morning as Provisional. The weekly total of 429.00 is the sum of the 7 daily records (Saturday and Sunday are 0.00 here) and becomes Approved when the admin approves the week.

## 18. Test cases (all must pass before release)

1. A normal shift is paid exactly. Its daily pay is generated the next morning as Provisional, and a day with a missing clock-out shows Pending review.
2. Late arrival and early leaving reduce pay; time before the scheduled start is not paid.
3. Overtime within the limit uses the admin portal overtime rate (fixed amount and multiplier) and counts only after the scheduled shift end.
4. Overtime above the limit creates an exception and is not paid.
5. Overtime disabled: extra time becomes an exception.
6. Missing and system-generated clock-outs are never paid automatically.
7. Outside geofence, unsynced and fraud-flagged records are not paid automatically.
8. Rounding is applied once only. Night, weekend and bank holiday minutes use the admin-set premium; the highest rate applies and rates never stack.
9. An overnight shift crossing midnight and a period boundary belongs to its start date.
10. A daylight saving night pays real elapsed time.
11. A rate change in the middle of a period applies from its effective date.
12. Paid leave, half-day leave, unpaid leave, cancelled leave and leave on a non-working day.
13. Absent without leave.
14. Running the calculation twice gives identical results; an approved run does not change when attendance is edited. The weekly total equals the sum of the 7 daily records.
15. A locked period rejects changes; unlock needs a reason and keeps history.
16. Adjustment reversal works; an adjustment for a locked period goes to the next period.
17. Non-admin users get 403 on the admin payroll APIs; a guard sees only their own pay and cannot read or raise a query about anyone else's pay; the client portal never shows pay.
18. With the plugin off, the rest of the app works normally. Pay queries: a guard can raise, answer and reopen a query; the admin can assign, answer and resolve it; messages can never be edited or deleted; a resolution that changes pay creates an adjustment (in the next period if the week is locked).

## 19. Build order (one phase per prompt, test before the next)

- **Phase A:** settings, rate cards, overtime rates and premium rates (night, weekend, bank holiday) in the admin portal.
- **Phase B:** calculation engine as pure functions with unit tests, plus a dry-run endpoint that saves nothing.
- **Phase C:** periods (Monday to Sunday weeks), runs, lines, the nightly daily pay job, exceptions and adjustments.
- **Phase D:** approve, lock, unlock, audit, and the pay queries (tickets) backend.
- **Phase E:** web screens (weekly grid Monday to Sunday, daily breakdown, the Why this amount panel, the Pay Queries page).
- **Phase F:** CSV and Excel exports.
- **Phase G:** billing reconciliation (client rates, contracted vs worked vs billable hours).
- **Phase H:** guard My Pay screens in the mobile app (weekly view, daily pay, raise and follow a query, own data only).

## 20. Decisions to confirm

| Decision | Default in this document |
| --- | --- |
| Pay period | Weekly, Monday to Sunday, shown as a weekly grid. Daily pay is generated every morning (Provisional) |
| Overtime mode | Confirmed: only time worked after the scheduled shift end, within the shift limit |
| Overtime rate | Set in the admin portal (fixed amount or multiplier), with per-employee override |
| Early arrival and late departure | Early arrival is not paid (note only). Late departure is overtime when allowed, otherwise an exception |
| Night, weekend, bank holiday premiums | Confirmed on, amounts set by the admin (fixed hourly rate or multiplier). To confirm: the amount replaces the normal rate for those hours |
| Leave pay | Annual, casual, medical paid; unpaid leave unpaid |
| Who sees payroll | Confirmed: admin, and each guard for their own pay only (each day Provisional until the week is approved). Guards can raise pay queries (tickets) |
| Admin manual attendance | Payable, labelled manual |
| Advances and expenses | Not in v1 |
| Billing reconciliation | After the payroll core |
