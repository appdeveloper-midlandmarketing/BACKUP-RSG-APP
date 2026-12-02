# Timesheets Plugin (`timesheets`)

Self-contained weekly timesheets plugin for Region Security Guarding (RSG).

## Features
- Automatically builds weekly (Monday–Sunday) timesheets per employee from real `attendance`, `shift_assignments`, `shifts`, and approved `leave_requests` records.
- Plain `YYYY-MM-DD` calendar dates and branch IANA timezone calculations (DST spring-forward / fall-back safe).
- Tracks planned hours, actual hours, regular hours, overtime hours, break & lunch deductions, leave days, system-generated check-outs, and missing check-outs.
- Lifecycle statuses: `open` → `submitted` → `approved` → `locked` (plus `unlock` with mandatory reason).
- Append-only `timesheet_history` (who, when, what, why) plus central `audit_logs`.
- Guard correction requests & manager approve/reject (updates timesheet only; never edits original `attendance`).
- CSV & Excel exports for approved/locked timesheets labelled `"Approved hours only, not final payroll"` without calculating pay.

## Running & Testing
```bash
cd rsg-app-backend
npm test -- src/plugins/timesheets/timesheets.test.ts
npm run export:swagger
npm run test:swagger
```
