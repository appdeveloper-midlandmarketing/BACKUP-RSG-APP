# Payroll Plugin (Phases A–G)

Self-contained Payroll plugin (`rsg-app-backend/src/plugins/payroll` and `rsg-app-frontend-web/src/plugins/payroll`).

## Implemented Scope
- **Database tables** (isolated migration in `payroll.db.ts`):
  - **Phase A**: `payroll_settings`, `payroll_employee_rates`, `payroll_branch_rates`, `payroll_leave_pay_rules`
  - **Phase C**: `payroll_periods`, `payroll_runs`, `payroll_lines`, `payroll_daily_pay`, `payroll_exceptions`, `payroll_adjustments`
  - **Phase D**: `payroll_period_history`, `payroll_tickets`, `payroll_ticket_messages`
  - **Phase F**: `payroll_exports`
  - **Phase G**: `payroll_client_contracts`, `payroll_billing_days`, `payroll_billing_day_history`
- **Calculation Engine (Phase B)**: Pure integer-minute / integer-pence calculation in `payroll.engine.ts` (`POST /payroll/calculate/dry-run`).
- **Persisted Runs, Daily Pay, Exceptions & Adjustments (Phase C)**:
  - Auto-created Monday–Sunday (or frequency-configured) periods keeping the next 4 periods ready (`GET /payroll/periods`, `GET /payroll/periods/:id/summary`, `GET /payroll/periods/:id/employees/:userId`).
  - Full-period calculation (`POST /payroll/periods/:id/calculate`) saving immutable run snapshots, lines, and exceptions, plus run history (`GET /payroll/periods/:id/runs`, `GET /payroll/runs/:id`).
  - Nightly daily pay cron (`payroll.cron.ts`, default `06:00 Europe/London`) and manual daily pay generation (`GET /payroll/daily`, `POST /payroll/daily/generate?date=YYYY-MM-DD`).
  - Exception queue & resolution (`GET /payroll/exceptions`, `PATCH /payroll/exceptions/:id`) — resolving never modifies source `attendance` rows.
  - Immutable append-only adjustments & reversals (`GET /payroll/adjustments`, `POST /payroll/adjustments`, `POST /payroll/adjustments/:id/reverse`) with automatic routing to the next `OPEN` period when targeting a locked period.
- **Approve, Lock, Unlock, Guard Own-Pay & Pay Queries (Phase D)**:
  - Approval gates, period lock/unlock with mandatory reason and revision history (`POST /payroll/periods/:id/approve`, `/lock`, `/unlock`, `GET /payroll/periods/:id/history`), and post-approval source change flagging.
  - Guard self-service own-pay APIs (`GET /payroll/me/days`, `/me/periods`, `/me/periods/:id`) with `PENDING_REVIEW` protection.
  - Pay queries (tickets) with immutable message threads, JPG/PNG/PDF attachments (up to 3 × 5 MB), reopen window enforcement, Alerts Queue integration, and guard notifications (`POST/GET /payroll/me/tickets*`, `GET/PATCH/POST /payroll/tickets*`).
- **Admin Web Screens & Approved Exports (Phases E & F)**:
  - Admin UI pages in `rsg-app-frontend-web/src/plugins/payroll/`: Pay Periods, Period Detail (weekly grid, Day Detail drawer, Exceptions, Adjustments, Exports, History), Pay Queries queue & thread, and Dashboard badge widget.
  - Frozen run exports (`GET /payroll/periods/:id/export?format=xlsx|csv&include_id_number=`, `GET /payroll/periods/:id/exports`, `GET /payroll/exports/:exportId/download`) with formula-injection protection, exact integer-pence conversion, SHA-256 verification, and audit logging.
- **Access**: Strict `admin` role for management & export endpoints (`403 FORBIDDEN` for managers and employees); `/payroll/me/*` strictly scoped to the logged-in guard (`403` for any other guard's data).
- **Idempotency & Audit**: Every write and export records an entry in `audit_logs`.

## Running & Testing
```bash
# Backend: run all Payroll Phase A–F tests, build, and regenerate Swagger
cd rsg-app-backend
npm test -- src/plugins/payroll/
npm run build
npm run export:swagger
npm run test:swagger

# Web portal: build & lint payroll plugin
cd ../rsg-app-frontend-web
npm run build
npx oxlint src/plugins/payroll
```
