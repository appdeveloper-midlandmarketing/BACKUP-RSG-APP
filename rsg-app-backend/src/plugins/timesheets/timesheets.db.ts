import { prisma } from '../../config/prisma';

let initialized = false;

export async function initTimesheetsDb(): Promise<void> {
  if (initialized) return;

  try {
    // 1. Weekly Timesheets table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS timesheets (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        branch_id VARCHAR(36) NULL,
        branch_timezone VARCHAR(64) NOT NULL DEFAULT 'Europe/London',
        week_start VARCHAR(10) NOT NULL,
        week_end VARCHAR(10) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'open',
        total_planned_hours DECIMAL(6,2) NOT NULL DEFAULT 0.00,
        total_actual_hours DECIMAL(6,2) NOT NULL DEFAULT 0.00,
        total_regular_hours DECIMAL(6,2) NOT NULL DEFAULT 0.00,
        total_overtime_hours DECIMAL(6,2) NOT NULL DEFAULT 0.00,
        total_break_minutes INT NOT NULL DEFAULT 0,
        total_lunch_deduction_minutes INT NOT NULL DEFAULT 0,
        total_leave_days DECIMAL(4,1) NOT NULL DEFAULT 0.0,
        system_checkout_count INT NOT NULL DEFAULT 0,
        missing_checkout_count INT NOT NULL DEFAULT 0,
        submitted_by VARCHAR(36) NULL,
        submitted_at DATETIME NULL,
        approved_by VARCHAR(36) NULL,
        approved_at DATETIME NULL,
        locked_by VARCHAR(36) NULL,
        locked_at DATETIME NULL,
        unlocked_by VARCHAR(36) NULL,
        unlocked_at DATETIME NULL,
        last_synced_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uk_ts_user_week (user_id, week_start),
        INDEX idx_ts_branch_week (branch_id, week_start),
        INDEX idx_ts_status (status),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. Daily Timesheet Rows table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS timesheet_days (
        id VARCHAR(36) PRIMARY KEY,
        timesheet_id VARCHAR(36) NOT NULL,
        work_date VARCHAR(10) NOT NULL,
        shift_id VARCHAR(36) NULL,
        shift_name VARCHAR(150) NULL,
        shift_start_time VARCHAR(5) NULL,
        shift_end_time VARCHAR(5) NULL,
        planned_hours DECIMAL(5,2) NOT NULL DEFAULT 0.00,
        attendance_id VARCHAR(36) NULL,
        attendance_status VARCHAR(30) NULL,
        actual_check_in VARCHAR(5) NULL,
        actual_check_out VARCHAR(5) NULL,
        actual_check_in_utc DATETIME NULL,
        actual_check_out_utc DATETIME NULL,
        actual_hours DECIMAL(5,2) NOT NULL DEFAULT 0.00,
        regular_hours DECIMAL(5,2) NOT NULL DEFAULT 0.00,
        overtime_hours DECIMAL(5,2) NOT NULL DEFAULT 0.00,
        break_minutes INT NOT NULL DEFAULT 0,
        lunch_deduction_minutes INT NOT NULL DEFAULT 0,
        is_system_generated_checkout BOOLEAN NOT NULL DEFAULT FALSE,
        is_missing_checkout BOOLEAN NOT NULL DEFAULT FALSE,
        is_leave_day BOOLEAN NOT NULL DEFAULT FALSE,
        leave_request_id VARCHAR(36) NULL,
        leave_type VARCHAR(50) NULL,
        leave_type_name VARCHAR(100) NULL,
        leave_is_half_day BOOLEAN NOT NULL DEFAULT FALSE,
        leave_half_day_period VARCHAR(20) NULL,
        is_corrected BOOLEAN NOT NULL DEFAULT FALSE,
        correction_id VARCHAR(36) NULL,
        corrected_check_in VARCHAR(5) NULL,
        corrected_check_out VARCHAR(5) NULL,
        notes TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_tsd_sheet_date (timesheet_id, work_date),
        INDEX idx_tsd_date (work_date),
        FOREIGN KEY (timesheet_id) REFERENCES timesheets(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Timesheet Corrections table (never modifies original attendance table)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS timesheet_corrections (
        id VARCHAR(36) PRIMARY KEY,
        timesheet_id VARCHAR(36) NOT NULL,
        timesheet_day_id VARCHAR(36) NULL,
        user_id VARCHAR(36) NOT NULL,
        branch_id VARCHAR(36) NULL,
        work_date VARCHAR(10) NOT NULL,
        original_check_in VARCHAR(5) NULL,
        original_check_out VARCHAR(5) NULL,
        original_actual_hours DECIMAL(5,2) NOT NULL DEFAULT 0.00,
        original_overtime_hours DECIMAL(5,2) NOT NULL DEFAULT 0.00,
        requested_check_in VARCHAR(5) NOT NULL,
        requested_check_out VARCHAR(5) NOT NULL,
        requested_break_minutes INT NOT NULL DEFAULT 0,
        requested_lunch_deduction_minutes INT NULL,
        reason TEXT NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        manager_note TEXT NULL,
        reviewed_by VARCHAR(36) NULL,
        reviewed_at DATETIME NULL,
        request_id VARCHAR(255) NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_tc_timesheet (timesheet_id),
        INDEX idx_tc_user (user_id),
        INDEX idx_tc_branch_status (branch_id, status),
        FOREIGN KEY (timesheet_id) REFERENCES timesheets(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. Append-Only Timesheet History table (who, when, what, why)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS timesheet_history (
        id VARCHAR(36) PRIMARY KEY,
        timesheet_id VARCHAR(36) NOT NULL,
        actor_id VARCHAR(36) NULL,
        actor_name VARCHAR(255) NOT NULL,
        actor_role VARCHAR(30) NOT NULL,
        action VARCHAR(50) NOT NULL,
        previous_status VARCHAR(20) NULL,
        new_status VARCHAR(20) NOT NULL,
        summary TEXT NOT NULL,
        reason TEXT NULL,
        metadata JSON NULL,
        request_id VARCHAR(255) NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_th_timesheet (timesheet_id, created_at),
        FOREIGN KEY (timesheet_id) REFERENCES timesheets(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 5. Idempotency Keys table for write operations
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS timesheet_idempotency_keys (
        request_id VARCHAR(255) PRIMARY KEY,
        action VARCHAR(50) NOT NULL,
        entity_id VARCHAR(36) NOT NULL,
        response_data JSON NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    initialized = true;
    // eslint-disable-next-line no-console
    console.log('✅ [Plugin: timesheets] Database initialized and verified.');
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('❌ [Plugin: timesheets] Database initialization failed:', error);
    throw error;
  }
}

export function resetTimesheetsDbInitForTest(): void {
  initialized = false;
}
