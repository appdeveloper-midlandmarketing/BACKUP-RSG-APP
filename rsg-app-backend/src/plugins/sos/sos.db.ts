import { prisma } from '../../config/prisma';

let initialized = false;

/**
 * Initializes MySQL tables for the SOS Emergency Alert plugin.
 * Safe to execute multiple times (uses CREATE TABLE IF NOT EXISTS).
 */
export async function initSosDb(): Promise<void> {
  if (initialized) return;

  try {
    // 1. SOS Alerts Table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS sos_alerts (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        shift_id VARCHAR(36) NULL,
        branch_id VARCHAR(36) NOT NULL,
        alert_id VARCHAR(36) NULL,
        device_time DATETIME NOT NULL,
        server_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        lat DECIMAL(10, 8) NOT NULL,
        lng DECIMAL(11, 8) NOT NULL,
        accuracy_m FLOAT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'active',
        guard_note TEXT NULL,
        guard_status_updated_at DATETIME NULL,
        request_id VARCHAR(255) NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_sos_user (user_id),
        INDEX idx_sos_shift (shift_id),
        INDEX idx_sos_branch (branch_id),
        INDEX idx_sos_status (status),
        INDEX idx_sos_created (created_at),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. SOS Audit History Table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS sos_history (
        id VARCHAR(36) PRIMARY KEY,
        sos_id VARCHAR(36) NOT NULL,
        action VARCHAR(50) NOT NULL,
        performed_by VARCHAR(36) NOT NULL,
        role VARCHAR(20) NOT NULL,
        note TEXT NULL,
        details JSON NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_soshist_sos (sos_id),
        INDEX idx_soshist_action (action),
        INDEX idx_soshist_created (created_at),
        FOREIGN KEY (sos_id) REFERENCES sos_alerts(id) ON DELETE CASCADE,
        FOREIGN KEY (performed_by) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    initialized = true;
  } catch (error: any) {
    // eslint-disable-next-line no-console
    console.error('❌ [SosDB] Failed to initialize tables:', error?.message || error);
    throw error;
  }
}
