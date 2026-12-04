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

    // Seed initial default settings row if empty
    const existingSettings: any[] = await prisma.$queryRawUnsafe(
      `SELECT id FROM payroll_settings LIMIT 1`
    );
    if (existingSettings.length === 0) {
      await prisma.$executeRawUnsafe(
        `INSERT INTO payroll_settings (
          id, version, pay_frequency, week_start_day, month_start_day, timezone, currency,
          daily_pay_generation_time, query_reopen_days, block_approval_with_open_queries,
          overtime_mode, default_overtime_type, default_overtime_rate_pence, default_overtime_multiplier,
          night_premium_enabled, night_premium_type, night_premium_rate_pence, night_premium_multiplier,
          night_window_start, night_window_end,
          weekend_premium_enabled, weekend_premium_type, weekend_premium_rate_pence, weekend_premium_multiplier,
          weekend_days,
          bank_holiday_premium_enabled, bank_holiday_premium_type, bank_holiday_premium_rate_pence, bank_holiday_premium_multiplier,
          bank_holiday_dates, blocking_exception_types, changed_by, reason, request_id
        ) VALUES (?, 1, 'weekly', 'monday', 1, 'Europe/London', 'GBP', '06:00', 7, FALSE,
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
