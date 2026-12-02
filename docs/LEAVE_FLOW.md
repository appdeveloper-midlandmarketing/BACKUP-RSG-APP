# Region Security Guarding - Leave Management Feature Flow

## 1. Overview & Architecture

The **Leave Management** module is built as an isolated plugin (`leave`) following the Region Security Guarding Plugin Architecture specification. All core logic, routes, database tables, validations, and file upload handlers reside exclusively within:
- **Backend**: `rsg-app-backend/src/plugins/leave/`
- **Web Portal**: `rsg-app-frontend-web/src/plugins/leave/`

The plugin integrates cleanly into the core system via:
1. Registration in the backend plugin list (`rsg-app-backend/src/plugins/plugin.list.ts`).
2. Registration in the web portal plugin list (`rsg-app-frontend-web/src/plugins/plugin.list.ts`).
3. An additive rota hook in `ShiftService.getEmployeeRota` that attaches `leave_days: [...]` to the guard's rota payload without mutating existing shift structures.

---

## 2. Leave Types & Default Configurations

The system supports configurable leave types. The following 4 default leave types are automatically seeded into `leave_types`:

| Identifier (`key`) | Label | Needs Balance | Attachment Allowed | Min Notice Days | Description |
| :--- | :--- | :---: | :---: | :---: | :--- |
| `annual` | Annual Leave | **Yes** | No | **14 days** | Paid holiday entitlement. |
| `casual` | Casual Leave | **Yes** | No | **2 days** | Short-notice urgent personal leave. |
| `medical` | Medical / Sick Leave | **Yes** | **Yes** | **0 days** | Sickness absence. Allows up to 3 days backdating with medical proof. |
| `unpaid` | Unpaid Leave | **No** | No | **7 days** | Authorized absence without balance deduction. |

Managers can edit existing leave types or define custom categories (e.g. `study`, `compassionate`) via **Leave > Settings**.

---

## 3. Yearly Entitlement Balances

Each employee is assigned an entitlement balance for each leave type per calendar year:
- `entitlement_days`: Total days allocated for the year (e.g. 28 days for annual leave).
- `used_days`: Days consumed by `approved` leave requests.
- `pending_days`: Days reserved by `pending` leave requests awaiting managerial review.
- `remaining_days`: Computed as `entitlement_days - (used_days + pending_days)`.

### Balance Reservation Flow:
1. When a guard submits a `pending` request for $N$ days of a balance-requiring leave type:
   $$\text{pending\_days} \leftarrow \text{pending\_days} + N$$
2. When a manager **approves** the request:
   $$\text{pending\_days} \leftarrow \text{pending\_days} - N$$
   $$\text{used\_days} \leftarrow \text{used\_days} + N$$
3. When a manager **rejects** the request:
   $$\text{pending\_days} \leftarrow \text{pending\_days} - N$$
4. When an **approved** request is **cancelled**:
   $$\text{used\_days} \leftarrow \text{used\_days} - N$$
   (The days return immediately to `remaining_days`).

---

## 4. Request Submission & Business Rules

### 4.1 Date Ranges & Single Day Calculation
- Dates are plain `YYYY-MM-DD` strings.
- Leave starts on `start_date` and ends on `end_date` (both inclusive).
- A single day leave has `start_date === end_date` (counts as 1 day).
- **Half Day Option**: Single day requests can toggle `is_half_day: true` (counts as `0.5` days) with optional period `morning` or `afternoon`. Half day is forbidden on multi-day ranges.

### 4.2 Past Dates & Medical Exception
- General leave types cannot start before today's date (`start_date < today` rejected with `PAST_DATE_NOT_ALLOWED`).
- **Medical Leave Exception**: Medical leave can start up to **3 calendar days in the past** (e.g. if today is 2026-11-24, medical leave can start on 2026-11-21) to accommodate guards who were incapacitated and report sick after recovering.

### 4.3 Minimum Notice Period
- The submission must respect `minimum_notice_days`:
  $$\text{start\_date} - \text{today} \ge \text{minimum\_notice\_days}$$
- Violations are rejected with `MINIMUM_NOTICE_NOT_MET`.

### 4.4 Overlap Prevention
- A guard cannot have overlapping `pending` or `approved` leave requests across the same calendar days. Overlaps are rejected with `LEAVE_OVERLAP`.

### 4.5 Shift Rota Clash Detection
- When submitting leave, the system checks whether the guard is already assigned to active shifts on any of the requested days.
- **The request is NOT blocked**; instead, clashing shifts are identified and saved into `clashing_shifts` on the leave request for manager review.

---

## 5. Status Lifecycle & Shift Exclusion Flow

```
   [Guard Submits] ──────► [PENDING] ─────► (Manager Approves) ─────► [APPROVED]
         │                     │                                         │
         ▼                     ▼                                         ▼
   (Guard Cancels)      (Manager Rejects)                         (Guard/Manager
         │                     │                                     Cancels)
         ▼                     ▼                                         ▼
    [CANCELLED]           [REJECTED]                                [CANCELLED]
```

### 5.1 On Approval (Manager Action)
1. Request status becomes `approved`.
2. Reserved balance moves from `pending_days` to `used_days`.
3. For every clashing shift assignment, the covered leave dates are appended to `shift_assignments.excluded_dates`.
4. An alert of type `uncovered_shift` with `severity: 'high'` is automatically created in the `alerts` queue for management to find coverage.
5. An immutable audit record is inserted in `leave_audit_logs`.

### 5.2 On Rejection (Manager Action)
1. A **manager note is mandatory** explaining why the leave was denied.
2. Request status becomes `rejected`.
3. Reserved `pending_days` are released back to available balance.
4. An immutable audit record is logged.

### 5.3 On Cancellation (Guard or Manager)
1. A guard can cancel their own `pending` request anytime.
2. An `approved` request can be cancelled before its `start_date`.
3. On cancellation:
   - If previously `approved`: `used_days` is deducted, restoring the balance.
   - If previously `pending`: `pending_days` is deducted.
   - Any dates previously added to `shift_assignments.excluded_dates` are removed, immediately restoring the guard's scheduled shifts on the rota.
4. An immutable audit record is logged.

---

## 6. Guard Mobile API Summary

Guards interact with the leave module via the following endpoints (documented in `docs/MOBILE_API_GUIDE.md`):

1. **`GET /leave/types`**:
   - Returns active leave types with the guard's entitlement, used, pending, and remaining days for the current year.
2. **`POST /leave/requests`**:
   - Multipart form-data or JSON.
   - Accepts `leave_type_id`, `start_date`, `end_date`, `is_half_day`, `reason`, optional `file` (JPG/PNG/PDF up to 5MB), and idempotency `request_id`.
3. **`GET /leave/my-requests`**:
   - Lists the guard's personal leave requests with status, clashing shift counts, and manager notes.
4. **`POST /leave/requests/:id/cancel`**:
   - Allows guard to cancel a pending request or an approved request before start date.
5. **`GET /me/rota`**:
   - Guard rota endpoint now includes `leave_days: [...]` detailing upcoming approved and pending leave days.

---

## 7. Manager Web Portal Summary

Located at **Sidebar > Leave** (`/leave`):
1. **Requests Tab**: Filter by status, branch, guard, date range, and leave type. Review clashing shifts with warnings, approve with note, reject with mandatory explanation, or add leave directly for a guard.
2. **Calendar Tab**: Visual monthly grid showing guards on leave by branch.
3. **Balances Tab**: Yearly entitlements management per employee. Edit entitlement days directly.
4. **Settings Tab**: Configure leave types (notice days, balance requirements, attachment permissions).
