import { prisma } from '../../config/prisma';

let initialized = false;

/**
 * Initializes MySQL tables for the Welfare Check plugin.
 * Safe to run multiple times (uses CREATE TABLE IF NOT EXISTS).
 */
export async function initWelfareCheckDb(): Promise<void> {
  if (initialized) return;

  try {
    // 1. Shift Welfare Settings table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS shift_welfare_settings (
        shift_id VARCHAR(36) PRIMARY KEY,
        enabled BOOLEAN NOT NULL DEFAULT FALSE,
        interval_minutes INT NOT NULL DEFAULT 60,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_shift_welfare_enabled (enabled),
        FOREIGN KEY (shift_id) REFERENCES shifts(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. Welfare Checks table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS welfare_checks (
        id VARCHAR(36) PRIMARY KEY,
        attendance_id VARCHAR(36) NOT NULL,
        user_id VARCHAR(36) NOT NULL,
        shift_id VARCHAR(36) NOT NULL,
        branch_id VARCHAR(36) NOT NULL,
        scheduled_time DATETIME NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        answered_at DATETIME NULL,
        lat DECIMAL(10, 8) NULL,
        lng DECIMAL(11, 8) NULL,
        accuracy_m FLOAT NULL,
        device_time DATETIME NULL,
        server_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        reminder_sent BOOLEAN NOT NULL DEFAULT FALSE,
        alert_id VARCHAR(36) NULL,
        request_id VARCHAR(255) NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_wc_att (attendance_id),
        INDEX idx_wc_status (status),
        INDEX idx_wc_shift (shift_id),
        INDEX idx_wc_user (user_id),
        INDEX idx_wc_branch (branch_id),
        INDEX idx_wc_sched (scheduled_time),
        FOREIGN KEY (attendance_id) REFERENCES attendance(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (shift_id) REFERENCES shifts(id) ON DELETE CASCADE,
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Welfare Alert Resolutions table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS welfare_alert_resolutions (
        id VARCHAR(36) PRIMARY KEY,
        alert_id VARCHAR(36) NOT NULL UNIQUE,
        resolved_by VARCHAR(36) NOT NULL,
        resolution_note TEXT NOT NULL,
        resolved_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (alert_id) REFERENCES alerts(id) ON DELETE CASCADE,
        FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    initialized = true;
  } catch (error: any) {
    // eslint-disable-next-line no-console
    console.error('❌ [WelfareCheckDB] Failed to initialize tables:', error?.message || error);
    throw error;
  }
}
