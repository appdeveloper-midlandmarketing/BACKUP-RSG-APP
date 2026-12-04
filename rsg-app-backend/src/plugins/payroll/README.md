# Payroll Plugin (Phase A — Settings, Rates & Rules)

Self-contained Payroll plugin (`rsg-app-backend/src/plugins/payroll` and `rsg-app-frontend-web/src/plugins/payroll`).

## Phase A Scope
- **Database tables** (isolated migration in `payroll.db.ts`):
  - `payroll_settings` (versioned configuration snapshots)
  - `payroll_employee_rates` (immutable append-only employee rate card history, amounts in integer pence)
  - `payroll_branch_rates` (immutable append-only branch & employee+branch overrides)
  - `payroll_leave_pay_rules` (paid/unpaid flag per leave type)
- **Access**: Strict `admin` role only (`403 FORBIDDEN` for managers and employees).
- **Idempotency & Audit**: Every write requires `request_id` and records an entry in `audit_logs`.
- **No pay calculation** is performed in Phase A.

## Running & Testing
```bash
# Run Payroll Phase A & Phase B unit & API integration tests
cd rsg-app-backend
npm test -- src/plugins/payroll/

# Regenerate Swagger / OpenAPI specification & run Swagger audit
npm run export:swagger
npm run test:swagger
```
