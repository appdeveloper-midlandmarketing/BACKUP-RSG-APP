import { prisma } from '../../config/prisma';

let initialized = false;

export async function initHelpSupportDb(): Promise<void> {
  if (initialized) return;

  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS help_support_requests (
        id VARCHAR(36) PRIMARY KEY,
        request_number VARCHAR(50) NOT NULL UNIQUE,
        request_type ENUM('login_unlock', 'checkin_unlock', 'general') NOT NULL DEFAULT 'general',
        user_id VARCHAR(36) NULL,
        email VARCHAR(255) NULL,
        employee_name VARCHAR(255) NULL,
        branch_id VARCHAR(36) NULL,
        attendance_id VARCHAR(36) NULL,
        shift_id VARCHAR(36) NULL,
        reason TEXT NOT NULL,
        status ENUM('pending', 'in_progress', 'resolved', 'rejected') NOT NULL DEFAULT 'pending',
        admin_notes TEXT NULL,
        resolved_by VARCHAR(36) NULL,
        resolved_at DATETIME NULL,
        request_id VARCHAR(100) NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_hsr_status (status),
        INDEX idx_hsr_type (request_type),
        INDEX idx_hsr_user (user_id),
        INDEX idx_hsr_branch (branch_id),
        INDEX idx_hsr_created (created_at),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    initialized = true;
    console.log('[HelpSupportPlugin] Database table initialized');
  } catch (error) {
    console.error('[HelpSupportPlugin] Failed to initialize database table:', error);
    throw error;
  }
}
