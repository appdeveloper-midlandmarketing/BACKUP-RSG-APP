import crypto from 'crypto';
import { prisma } from '../../config/prisma';
import type { PayrollExceptionType, WeekdayName } from './types';

let initialized = false;

export const ALL_EXCEPTION_TYPES: PayrollExceptionType[] = [
  'missing_clock_out',
  'system_generated_clock_out',
  'pending_sync_or_unverified',
  'outside_geofence',
  'fraud_flag',
  'overlapping_attendance',
  'no_pay_rate',
  'extra_time_above_limit',
  'extra_time_not_allowed',
  'absent_without_leave',
];

export const DEFAULT_WEEKEND_DAYS: WeekdayName[] = ['saturday', 'sunday'];

const FALLBACK_LEAVE_TYPES = [
  { id: 'leave-type-annual', key: 'annual', name: 'Annual Leave', is_paid: true },
  { id: 'leave-type-casual', key: 'casual', name: 'Casual Leave', is_paid: true },
  { id: 'leave-type-medical', key: 'medical', name: 'Medical / Sick Leave', is_paid: true },
  { id: 'leave-type-unpaid', key: 'unpaid', name: 'Unpaid Leave', is_paid: false },
];

export async function initPayrollDb(): Promise<void> {
  if (initialized) return;

  try {
    // 1. payroll_settings (versioned append-only configuration snapshots)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS payroll_settings (
        id VARCHAR(36) PRIMARY KEY,
        version INT NOT NULL DEFAULT 1,
        pay_frequency VARCHAR(20) NOT NULL DEFAULT 'weekly',
        week_start_day VARCHAR(15) NOT NULL DEFAULT 'monday',
        month_start_day INT NOT NULL DEFAULT 1,
        timezone VARCHAR(64) NOT NULL DEFAULT 'Europe/London',
        currency VARCHAR(10) NOT NULL DEFAULT 'GBP',
        daily_pay_generation_time VARCHAR(5) NOT NULL DEFAULT '06:00',
        live_update_mode VARCHAR(20) NOT NULL DEFAULT 'HOURLY',
        query_reopen_days INT NOT NULL DEFAULT 7,
        block_approval_with_open_queries BOOLEAN NOT NULL DEFAULT FALSE,
        overtime_mode VARCHAR(40) NOT NULL DEFAULT 'after_scheduled_end',
        default_overtime_type VARCHAR(20) NOT NULL DEFAULT 'multiplier',
        default_overtime_rate_pence INT NULL,
        default_overtime_multiplier DECIMAL(6,3) NULL,
        night_premium_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        night_premium_type VARCHAR(20) NOT NULL DEFAULT 'multiplier',
        night_premium_rate_pence INT NULL,
        night_premium_multiplier DECIMAL(6,3) NULL,
        night_window_start VARCHAR(5) NOT NULL DEFAULT '22:00',
        night_window_end VARCHAR(5) NOT NULL DEFAULT '06:00',
        weekend_premium_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        weekend_premium_type VARCHAR(20) NOT NULL DEFAULT 'multiplier',
        weekend_premium_rate_pence INT NULL,
        weekend_premium_multiplier DECIMAL(6,3) NULL,
        weekend_days JSON NOT NULL,
        bank_holiday_premium_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        bank_holiday_premium_type VARCHAR(20) NOT NULL DEFAULT 'multiplier',
        bank_holiday_premium_rate_pence INT NULL,
        bank_holiday_premium_multiplier DECIMAL(6,3) NULL,
        bank_holiday_dates JSON NOT NULL,
        blocking_exception_types JSON NOT NULL,
        changed_by VARCHAR(36) NULL,
        reason VARCHAR(500) NULL,
        request_id VARCHAR(255) NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_ps_version (version)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. payroll_employee_rates (immutable append-only rate card history)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS payroll_employee_rates (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        hourly_rate_pence INT NOT NULL,
        overtime_type VARCHAR(20) NULL,
        overtime_rate_pence INT NULL,
        overtime_multiplier DECIMAL(6,3) NULL,
        effective_from VARCHAR(10) NOT NULL,
        effective_from_time VARCHAR(5) NULL,
        effective_to VARCHAR(10) NULL,
        reason VARCHAR(500) NOT NULL,
        created_by VARCHAR(36) NULL,
        request_id VARCHAR(255) NOT NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_per_user_effective (user_id, effective_from),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. payroll_branch_rates (immutable append-only branch & employee+branch overrides)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS payroll_branch_rates (
        id VARCHAR(36) PRIMARY KEY,
        branch_id VARCHAR(36) NOT NULL,
        user_id VARCHAR(36) NULL,
        hourly_rate_pence INT NULL,
        overtime_type VARCHAR(20) NULL,
        overtime_rate_pence INT NULL,
        overtime_multiplier DECIMAL(6,3) NULL,
        effective_from VARCHAR(10) NOT NULL,
        effective_from_time VARCHAR(5) NULL,
        effective_to VARCHAR(10) NULL,
        reason VARCHAR(500) NOT NULL,
        created_by VARCHAR(36) NULL,
        request_id VARCHAR(255) NOT NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_pbr_branch_user_effective (branch_id, user_id, effective_from),
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. payroll_leave_pay_rules (paid / unpaid flag per leave type, isolated from leave_types FK)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS payroll_leave_pay_rules (
        id VARCHAR(36) PRIMARY KEY,
        leave_type_id VARCHAR(36) NOT NULL UNIQUE,
        leave_type_key VARCHAR(50) NOT NULL,
        leave_type_name VARCHAR(100) NOT NULL,
        is_paid BOOLEAN NOT NULL DEFAULT TRUE,
        updated_by VARCHAR(36) NULL,
        request_id VARCHAR(255) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_plpr_key (leave_type_key)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Ensure live_update_mode & effective_from_time columns on pre-existing tables (MySQL 8 compatible)
    await ensureSettingsAndRateLiveColumns();

    // Seed initial default settings row if empty
    const existingSettings: any[] = await prisma.$queryRawUnsafe(
      `SELECT id FROM payroll_settings LIMIT 1`
    );
    if (existingSettings.length === 0) {
      await prisma.$executeRawUnsafe(
        `INSERT INTO payroll_settings (
          id, version, pay_frequency, week_start_day, month_start_day, timezone, currency,
          daily_pay_generation_time, live_update_mode, query_reopen_days, block_approval_with_open_queries,
          overtime_mode, default_overtime_type, default_overtime_rate_pence, default_overtime_multiplier,
          night_premium_enabled, night_premium_type, night_premium_rate_pence, night_premium_multiplier,
          night_window_start, night_window_end,
          weekend_premium_enabled, weekend_premium_type, weekend_premium_rate_pence, weekend_premium_multiplier,
          weekend_days,
          bank_holiday_premium_enabled, bank_holiday_premium_type, bank_holiday_premium_rate_pence, bank_holiday_premium_multiplier,
          bank_holiday_dates, blocking_exception_types, changed_by, reason, request_id
        ) VALUES (?, 1, 'weekly', 'monday', 1, 'Europe/London', 'GBP', '06:00', 'HOURLY', 7, FALSE,
          'after_scheduled_end', 'multiplier', NULL, 1.500,
          TRUE, 'multiplier', NULL, 1.000, '22:00', '06:00',
          TRUE, 'multiplier', NULL, 1.000, ?,
          TRUE, 'multiplier', NULL, 1.000, ?, ?, NULL, 'Initial default payroll settings', 'seed-payroll-settings-v1')`,
        crypto.randomUUID(),
        JSON.stringify(DEFAULT_WEEKEND_DAYS),
        JSON.stringify([]),
        JSON.stringify(ALL_EXCEPTION_TYPES)
      );
    }

    // Seed leave pay rules from leave_types if available, else fallback defaults
    await syncLeavePayRulesWithDb();

    // 5. payroll_periods (Phase C: pay period containers — OPEN / IN_REVIEW / APPROVED / LOCKED)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS payroll_periods (
        id VARCHAR(36) PRIMARY KEY,
        start_date VARCHAR(10) NOT NULL,
        end_date VARCHAR(10) NOT NULL,
        pay_frequency VARCHAR(20) NOT NULL DEFAULT 'weekly',
        status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
        current_run_id VARCHAR(36) NULL,
        approved_by VARCHAR(36) NULL,
        approved_at DATETIME NULL,
        locked_by VARCHAR(36) NULL,
        locked_at DATETIME NULL,
        unlocked_by VARCHAR(36) NULL,
        unlocked_at DATETIME NULL,
        unlock_reason VARCHAR(500) NULL,
        data_changed_after_approval BOOLEAN NOT NULL DEFAULT FALSE,
        data_changed_details JSON NULL,
        data_changed_detected_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_pp_dates (start_date, end_date),
        INDEX idx_pp_status_dates (status, start_date)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Ensure Phase D columns on pre-existing payroll_periods tables (MySQL 8 compatible)
    await ensurePeriodPhaseDColumns();

    // 6. payroll_runs (Phase C: immutable calculation run history & rule snapshots)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS payroll_runs (
        id VARCHAR(36) PRIMARY KEY,
        period_id VARCHAR(36) NOT NULL,
        run_number INT NOT NULL,
        calculated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        calculated_by VARCHAR(64) NOT NULL,
        rules_snapshot JSON NOT NULL,
        input_hash VARCHAR(64) NOT NULL,
        warnings_json JSON NOT NULL,
        totals_json JSON NOT NULL,
        changed_dates_json JSON NOT NULL,
        is_current BOOLEAN NOT NULL DEFAULT TRUE,
        request_id VARCHAR(255) NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_pr_period_run (period_id, run_number),
        INDEX idx_pr_period_current (period_id, is_current),
        FOREIGN KEY (period_id) REFERENCES payroll_periods(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 7. payroll_lines (Phase C: persisted lines per run in integer minutes & integer pence)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS payroll_lines (
        id VARCHAR(36) PRIMARY KEY,
        run_id VARCHAR(36) NOT NULL,
        period_id VARCHAR(36) NOT NULL,
        user_id VARCHAR(36) NOT NULL,
        work_date VARCHAR(10) NOT NULL,
        attendance_id VARCHAR(36) NULL,
        shift_id VARCHAR(36) NULL,
        branch_id VARCHAR(36) NULL,
        adjustment_id VARCHAR(36) NULL,
        line_type VARCHAR(30) NOT NULL,
        premium_kind VARCHAR(20) NULL,
        minutes INT NOT NULL DEFAULT 0,
        rate_pence INT NOT NULL DEFAULT 0,
        amount_pence INT NOT NULL DEFAULT 0,
        is_manual BOOLEAN NOT NULL DEFAULT FALSE,
        note VARCHAR(500) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_pl_run_user_date (run_id, user_id, work_date),
        INDEX idx_pl_period (period_id),
        FOREIGN KEY (run_id) REFERENCES payroll_runs(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 8. payroll_daily_pay (Phase C: daily pay records per guard/day, UNIQUE(user_id, work_date))
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS payroll_daily_pay (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        work_date VARCHAR(10) NOT NULL,
        period_id VARCHAR(36) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'PROVISIONAL',
        regular_minutes INT NOT NULL DEFAULT 0,
        overtime_minutes INT NOT NULL DEFAULT 0,
        premium_minutes INT NOT NULL DEFAULT 0,
        paid_leave_minutes INT NOT NULL DEFAULT 0,
        unpaid_leave_minutes INT NOT NULL DEFAULT 0,
        absent_minutes INT NOT NULL DEFAULT 0,
        adjustment_minutes INT NOT NULL DEFAULT 0,
        total_paid_minutes INT NOT NULL DEFAULT 0,
        regular_pence INT NOT NULL DEFAULT 0,
        overtime_pence INT NOT NULL DEFAULT 0,
        premium_pence INT NOT NULL DEFAULT 0,
        paid_leave_pence INT NOT NULL DEFAULT 0,
        adjustment_pence INT NOT NULL DEFAULT 0,
        total_gross_pence INT NOT NULL DEFAULT 0,
        lines_json JSON NOT NULL,
        notes_json JSON NOT NULL,
        explanation_json JSON NOT NULL,
        differs_from_calculation BOOLEAN NOT NULL DEFAULT FALSE,
        last_calculated_gross_pence INT NULL,
        generated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        generated_by VARCHAR(64) NOT NULL,
        generated_by_name VARCHAR(255) NULL,
        request_id VARCHAR(255) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_pdp_user_date (user_id, work_date),
        INDEX idx_pdp_period (period_id),
        INDEX idx_pdp_date (work_date),
        FOREIGN KEY (period_id) REFERENCES payroll_periods(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 9. payroll_exceptions (Phase C: tracked exceptions with owner & resolution)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS payroll_exceptions (
        id VARCHAR(36) PRIMARY KEY,
        period_id VARCHAR(36) NOT NULL,
        run_id VARCHAR(36) NULL,
        user_id VARCHAR(36) NOT NULL,
        work_date VARCHAR(10) NOT NULL,
        attendance_id VARCHAR(36) NULL,
        shift_id VARCHAR(36) NULL,
        type VARCHAR(50) NOT NULL,
        dedup_key VARCHAR(255) NOT NULL,
        blocking BOOLEAN NOT NULL DEFAULT TRUE,
        message VARCHAR(500) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'open',
        owner_id VARCHAR(36) NULL,
        resolution VARCHAR(50) NULL,
        resolution_note VARCHAR(1000) NULL,
        adjustment_id VARCHAR(36) NULL,
        resolved_by VARCHAR(36) NULL,
        resolved_at DATETIME NULL,
        request_id VARCHAR(255) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_pe_period_dedup (period_id, dedup_key),
        INDEX idx_pe_filters (period_id, status, type, user_id),
        FOREIGN KEY (period_id) REFERENCES payroll_periods(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 10. payroll_adjustments (Phase C: immutable append-only adjustments & reversals)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS payroll_adjustments (
        id VARCHAR(36) PRIMARY KEY,
        period_id VARCHAR(36) NOT NULL,
        original_period_id VARCHAR(36) NULL,
        user_id VARCHAR(36) NOT NULL,
        work_date VARCHAR(10) NULL,
        attendance_id VARCHAR(36) NULL,
        type VARCHAR(40) NOT NULL,
        minutes INT NULL,
        amount_pence INT NULL,
        payable_start_at DATETIME NULL,
        payable_end_at DATETIME NULL,
        reason VARCHAR(500) NOT NULL,
        created_by VARCHAR(64) NOT NULL,
        reverses_id VARCHAR(36) NULL,
        request_id VARCHAR(255) NOT NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_pa_period_user (period_id, user_id),
        INDEX idx_pa_reverses (reverses_id),
        FOREIGN KEY (period_id) REFERENCES payroll_periods(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 11. payroll_period_history (Phase D: immutable status transition & unlock history)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS payroll_period_history (
        id VARCHAR(36) PRIMARY KEY,
        period_id VARCHAR(36) NOT NULL,
        run_id VARCHAR(36) NULL,
        run_number INT NULL,
        from_status VARCHAR(20) NULL,
        to_status VARCHAR(20) NOT NULL,
        action VARCHAR(40) NOT NULL,
        actor_id VARCHAR(64) NOT NULL,
        actor_name VARCHAR(255) NULL,
        reason VARCHAR(500) NULL,
        details_json JSON NULL,
        request_id VARCHAR(255) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_pph_period (period_id, created_at),
        INDEX idx_pph_req (request_id),
        FOREIGN KEY (period_id) REFERENCES payroll_periods(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 12. payroll_tickets (Phase D: guard pay queries)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS payroll_tickets (
        id VARCHAR(36) PRIMARY KEY,
        ticket_number VARCHAR(30) NOT NULL UNIQUE,
        user_id VARCHAR(36) NOT NULL,
        period_id VARCHAR(36) NOT NULL,
        work_date VARCHAR(10) NULL,
        category VARCHAR(40) NOT NULL,
        subject VARCHAR(200) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
        owner_id VARCHAR(36) NULL,
        resolution_outcome VARCHAR(40) NULL,
        resolution_note VARCHAR(1000) NULL,
        linked_adjustment_id VARCHAR(36) NULL,
        resolved_by VARCHAR(64) NULL,
        resolved_at DATETIME NULL,
        reopened_at DATETIME NULL,
        reopen_count INT NOT NULL DEFAULT 0,
        alert_id VARCHAR(36) NULL,
        request_id VARCHAR(255) NOT NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_pt_user_status (user_id, status),
        INDEX idx_pt_period_status (period_id, status),
        INDEX idx_pt_owner (owner_id),
        FOREIGN KEY (period_id) REFERENCES payroll_periods(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 13. payroll_ticket_messages (Phase D: immutable append-only ticket thread messages)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS payroll_ticket_messages (
        id VARCHAR(36) PRIMARY KEY,
        ticket_id VARCHAR(36) NOT NULL,
        author_id VARCHAR(64) NOT NULL,
        author_role VARCHAR(20) NOT NULL,
        body TEXT NOT NULL,
        attachments_json JSON NOT NULL,
        request_id VARCHAR(255) NOT NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_ptm_ticket (ticket_id, created_at),
        FOREIGN KEY (ticket_id) REFERENCES payroll_tickets(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 14. payroll_exports (Phase F & G: saved export artifacts & integrity checksums)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS payroll_exports (
        id VARCHAR(36) PRIMARY KEY,
        export_kind VARCHAR(20) NOT NULL DEFAULT 'payroll',
        period_id VARCHAR(36) NULL,
        run_id VARCHAR(36) NULL,
        run_number INT NULL,
        client_id VARCHAR(36) NULL,
        month VARCHAR(7) NULL,
        format VARCHAR(10) NOT NULL,
        file_name VARCHAR(255) NOT NULL,
        file_path VARCHAR(500) NOT NULL,
        mime_type VARCHAR(120) NOT NULL,
        size_bytes INT NOT NULL,
        checksum VARCHAR(64) NOT NULL,
        include_id_number BOOLEAN NOT NULL DEFAULT FALSE,
        exported_by VARCHAR(64) NOT NULL,
        exported_by_name VARCHAR(255) NULL,
        exported_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        request_id VARCHAR(255) NULL UNIQUE,
        INDEX idx_px_period (period_id, exported_at),
        INDEX idx_px_billing (export_kind, client_id, month, exported_at),
        FOREIGN KEY (period_id) REFERENCES payroll_periods(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await ensureExportsBillingColumns();

    // 15. payroll_client_contracts (Phase G: append-only branch billing contract & rate history)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS payroll_client_contracts (
        id VARCHAR(36) PRIMARY KEY,
        branch_id VARCHAR(36) NOT NULL,
        client_id VARCHAR(36) NULL,
        client_rate_pence INT NOT NULL,
        currency VARCHAR(10) NOT NULL DEFAULT 'GBP',
        mon_minutes INT NOT NULL DEFAULT 0,
        tue_minutes INT NOT NULL DEFAULT 0,
        wed_minutes INT NOT NULL DEFAULT 0,
        thu_minutes INT NOT NULL DEFAULT 0,
        fri_minutes INT NOT NULL DEFAULT 0,
        sat_minutes INT NOT NULL DEFAULT 0,
        sun_minutes INT NOT NULL DEFAULT 0,
        effective_from VARCHAR(10) NOT NULL,
        reason VARCHAR(500) NOT NULL,
        created_by VARCHAR(64) NOT NULL,
        created_by_name VARCHAR(255) NULL,
        request_id VARCHAR(255) NOT NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_pcc_branch_eff (branch_id, effective_from, created_at),
        INDEX idx_pcc_client (client_id),
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 16. payroll_billing_days (Phase G: per-branch per-day explanations & client-requested extra hours)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS payroll_billing_days (
        id VARCHAR(36) PRIMARY KEY,
        branch_id VARCHAR(36) NOT NULL,
        work_date VARCHAR(10) NOT NULL,
        explanation_category VARCHAR(30) NULL,
        explanation_note VARCHAR(1000) NULL,
        explanation_updated_by VARCHAR(64) NULL,
        explanation_updated_by_name VARCHAR(255) NULL,
        explanation_updated_at DATETIME NULL,
        explanation_contracted_minutes INT NULL,
        explanation_worked_minutes INT NULL,
        explanation_run_id VARCHAR(36) NULL,
        client_requested_extra_minutes INT NOT NULL DEFAULT 0,
        extra_hours_note VARCHAR(1000) NULL,
        extra_hours_updated_by VARCHAR(64) NULL,
        extra_hours_updated_by_name VARCHAR(255) NULL,
        extra_hours_updated_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_pbd_branch_date (branch_id, work_date),
        INDEX idx_pbd_date (work_date),
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 17. payroll_billing_day_history (Phase G: immutable append-only variance & extra-hours audit history)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS payroll_billing_day_history (
        id VARCHAR(36) PRIMARY KEY,
        branch_id VARCHAR(36) NOT NULL,
        work_date VARCHAR(10) NOT NULL,
        action VARCHAR(30) NOT NULL,
        category VARCHAR(30) NULL,
        minutes INT NULL,
        note VARCHAR(1000) NOT NULL,
        worked_minutes_snapshot INT NULL,
        contracted_minutes_snapshot INT NULL,
        actor_id VARCHAR(64) NOT NULL,
        actor_name VARCHAR(255) NULL,
        request_id VARCHAR(255) NOT NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_pbdh_branch_date (branch_id, work_date, created_at),
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    initialized = true;
    // eslint-disable-next-line no-console
    console.log('✅ [Plugin: payroll] Database initialized and verified.');
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('❌ [Plugin: payroll] Database initialization failed:', error);
    throw error;
  }
}

export async function syncLeavePayRulesWithDb(): Promise<void> {
  try {
    const leaveTypes: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, \`key\`, name FROM leave_types ORDER BY sort_order ASC, name ASC`
    );

    if (leaveTypes.length > 0) {
      for (const lt of leaveTypes) {
        const isPaidDefault = String(lt.key).toLowerCase() !== 'unpaid';
        await prisma.$executeRawUnsafe(
          `INSERT INTO payroll_leave_pay_rules (id, leave_type_id, leave_type_key, leave_type_name, is_paid)
           VALUES (?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             leave_type_key = VALUES(leave_type_key),
             leave_type_name = VALUES(leave_type_name)`,
          crypto.randomUUID(),
          lt.id,
          lt.key,
          lt.name,
          isPaidDefault
        );
      }
      return;
    }
  } catch {
    // leave_types table may not exist if Leave plugin is disabled; fall back safely
  }

  const existingRules: any[] = await prisma.$queryRawUnsafe(
    `SELECT id FROM payroll_leave_pay_rules LIMIT 1`
  );
  if (existingRules.length === 0) {
    for (const lt of FALLBACK_LEAVE_TYPES) {
      await prisma.$executeRawUnsafe(
        `INSERT IGNORE INTO payroll_leave_pay_rules (id, leave_type_id, leave_type_key, leave_type_name, is_paid)
         VALUES (?, ?, ?, ?, ?)`,
        crypto.randomUUID(),
        lt.id,
        lt.key,
        lt.name,
        lt.is_paid
      );
    }
  }
}

export function resetPayrollDbInitForTest(): void {
  initialized = false;
}

async function ensureSettingsAndRateLiveColumns(): Promise<void> {
  const checks: Array<{ table: string; column: string; ddl: string }> = [
    {
      table: 'payroll_settings',
      column: 'live_update_mode',
      ddl: "VARCHAR(20) NOT NULL DEFAULT 'HOURLY'",
    },
    {
      table: 'payroll_employee_rates',
      column: 'effective_from_time',
      ddl: 'VARCHAR(5) NULL',
    },
    {
      table: 'payroll_branch_rates',
      column: 'effective_from_time',
      ddl: 'VARCHAR(5) NULL',
    },
  ];

  for (const c of checks) {
    try {
      const existing: any[] = await prisma.$queryRawUnsafe(
        `SELECT COUNT(*) AS cnt
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = ?
           AND COLUMN_NAME = ?`,
        c.table,
        c.column
      );
      if (existing.length > 0 && Number(existing[0]?.cnt ?? 0) === 0) {
        await prisma.$executeRawUnsafe(
          `ALTER TABLE ${c.table} ADD COLUMN ${c.column} ${c.ddl}`
        );
      }
    } catch {
      // Safe no-op in mocked environments or if already present
    }
  }
}

async function ensurePeriodPhaseDColumns(): Promise<void> {
  const columns: Array<{ name: string; ddl: string }> = [
    { name: 'unlocked_by', ddl: 'VARCHAR(36) NULL' },
    { name: 'unlocked_at', ddl: 'DATETIME NULL' },
    { name: 'unlock_reason', ddl: 'VARCHAR(500) NULL' },
    { name: 'data_changed_after_approval', ddl: 'BOOLEAN NOT NULL DEFAULT FALSE' },
    { name: 'data_changed_details', ddl: 'JSON NULL' },
    { name: 'data_changed_detected_at', ddl: 'DATETIME NULL' },
  ];

  for (const col of columns) {
    try {
      const existing: any[] = await prisma.$queryRawUnsafe(
        `SELECT COUNT(*) AS cnt
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'payroll_periods'
           AND COLUMN_NAME = ?`,
        col.name
      );
      if (existing.length > 0 && Number(existing[0]?.cnt ?? 0) === 0) {
        await prisma.$executeRawUnsafe(
          `ALTER TABLE payroll_periods ADD COLUMN ${col.name} ${col.ddl}`
        );
      }
    } catch {
      // Safe no-op in mocked environments or if already present
    }
  }
}

async function ensureExportsBillingColumns(): Promise<void> {
  try {
    const nullableCheck: any[] = await prisma.$queryRawUnsafe(
      `SELECT IS_NULLABLE FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payroll_exports' AND COLUMN_NAME = 'period_id' LIMIT 1`
    );
    if (nullableCheck.length > 0 && nullableCheck[0]?.IS_NULLABLE === 'NO') {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE payroll_exports
         MODIFY COLUMN period_id VARCHAR(36) NULL,
         MODIFY COLUMN run_id VARCHAR(36) NULL,
         MODIFY COLUMN run_number INT NULL`
      );
    }
  } catch {
    // Safe no-op in mocked environments
  }

  const columns: Array<{ name: string; ddl: string }> = [
    { name: 'export_kind', ddl: "VARCHAR(20) NOT NULL DEFAULT 'payroll'" },
    { name: 'client_id', ddl: 'VARCHAR(36) NULL' },
    { name: 'month', ddl: 'VARCHAR(7) NULL' },
  ];
  for (const col of columns) {
    try {
      const existing: any[] = await prisma.$queryRawUnsafe(
        `SELECT COUNT(*) AS cnt FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payroll_exports' AND COLUMN_NAME = ?`,
        col.name
      );
      if (existing.length > 0 && Number(existing[0]?.cnt ?? 0) === 0) {
        await prisma.$executeRawUnsafe(
          `ALTER TABLE payroll_exports ADD COLUMN ${col.name} ${col.ddl}`
        );
      }
    } catch {
      // Safe no-op in mocked environments
    }
  }
}
