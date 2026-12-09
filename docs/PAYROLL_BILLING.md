# Payroll Plugin — Phase G: Client Billing Reconciliation Rules

Region Security Guarding | Admin Only (`403 FORBIDDEN` for managers & guards)

This document records the exact business rules implemented for **Billing Reconciliation** (`rsg-app-backend/src/plugins/payroll/payroll.phase-g.service.ts` and `rsg-app-frontend-web/src/plugins/payroll/pages/BillingPage.tsx`).

---

## 1. Branch Contracts (`payroll_client_contracts`)
- Each client branch holds append-only effective-dated contracts defining:
  - Contracted minutes for each weekday (**Monday to Sunday**, stored in integer minutes).
  - Client hourly billing rate in **integer pence** (`client_rate_pence`) and currency (default `GBP`).
  - `effective_from` plain date (`YYYY-MM-DD`) and mandatory `reason`.
- Updating a branch contract always inserts a new row; historical versions are never overwritten or deleted.
- When evaluating any `work_date`, the active contract is the latest version for that `branch_id` whose `effective_from <= work_date` (ordered by `effective_from DESC, created_at DESC`).

## 2. Worked Hours & Pending Approval Source
- **Zero duplicate time calculations**: Worked hours come exclusively from `payroll_lines` already saved by the single payroll calculation engine (Phase B/C).
- Only **`APPROVED` or `LOCKED`** payroll periods contribute to finalized `worked_minutes`:
  - Sum `minutes` per `(branch_id, work_date)` where `line_type IN ('REGULAR', 'OVERTIME', 'PREMIUM')` (non-overlapping worked-hour buckets emitted by `calculatePayroll`).
  - Leave (`PAID_LEAVE`, `UNPAID_LEAVE`), `ABSENT`, and fixed monetary `ADJUSTMENT` rows are **never** counted as worked hours.
  - Because overnight shifts are attributed to their local start date in `payroll_lines.work_date`, overnight hours naturally count on their shift start date.
- Periods that are not approved yet (`OPEN` or `IN_REVIEW`) never contribute to `worked_minutes`, `billable_minutes`, or `amount_pence`. Their valid worked minutes (from `payroll_lines` if calculated, or `payroll_daily_pay.lines_json`) are shown separately under **`pending_approval_minutes`** with day status `PENDING_APPROVAL`.

## 3. Billable Hours, Extra Hours & Exact Money Arithmetic
Per branch and day (`work_date`) once its covering payroll week is `APPROVED` or `LOCKED`:
- `shortfall_minutes = max(0, contracted_minutes - worked_minutes)`
- `extra_above_contract = max(0, worked_minutes - contracted_minutes)`
- `client_requested_extra_minutes`: Extra minutes explicitly marked by admin as client-requested with a mandatory note (`<= extra_above_contract`).
- `extra_not_billed_minutes = max(0, extra_above_contract - client_requested_extra_minutes)`
- `billable_minutes = min(worked_minutes, contracted_minutes) + client_requested_extra_minutes`
- `amount_pence = roundLineAmountHalfUp(billable_minutes, client_rate_pence)` = `Math.floor((billable_minutes * client_rate_pence + 30) / 60)`
- All time is counted in integer minutes and all money is computed in integer pence; floating point money is never used.

## 4. Shortfall Explanations, Immutable History & Recheck Flag
- Any day with `shortfall_minutes > 0` requires a variance explanation (`category`: `guard_absent`, `late_arrival`, `no_cover`, `client_cancelled`, `other`, plus a mandatory `note`).
- Shortfall statuses:
  - **`NEEDS_EXPLANATION`**: `shortfall_minutes > 0` with no explanation recorded yet.
  - **`SHORTFALL_EXPLAINED`**: `shortfall_minutes > 0` with an explanation recorded.
  - **`OK`**: `shortfall_minutes === 0` (in an `APPROVED`/`LOCKED` week).
  - **`PENDING_APPROVAL`**: Payroll week is not yet approved/locked.
- Explanations and client-requested extra hours can be added or updated; every change appends an immutable row in `payroll_billing_day_history` and `audit_logs` and can never be deleted.
- When saving an explanation, Billing snapshots `worked_minutes` and `contracted_minutes`. If the payroll week is later unlocked and recalculated so `worked_minutes` or `contracted_minutes` changes while `shortfall_minutes > 0`, the existing explanation is preserved and flagged **`needs_recheck = true` ("Check again")** until confirmed/updated.

## 5. Privacy & Guard Pay Isolation
- Billing reconciliation **never** queries, returns, or exports guard names, guard IDs, guard hourly/overtime pay rates, guard gross pay amounts, emails, phone numbers, addresses, or licence details.

## 6. Monthly Exports (`payroll_exports`)
- `GET /payroll/billing/export?clientId=&month=YYYY-MM&format=xlsx|pdf` computes totals from the exact same `getBillingSummary()` logic as the UI.
- Both Excel (`Info`, `Branch summary`, `Daily detail`) and PDF exports carry the notice **`"Billing summary, not an invoice"`**.
- Text cells in both formats neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).
- Every export artifact and its SHA-256 checksum are persisted in `payroll_exports` (`export_kind = 'billing'`) and `audit_logs`, and can be re-downloaded byte-identically via `GET /payroll/exports/{exportId}/download`.
