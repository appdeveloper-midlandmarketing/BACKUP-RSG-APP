import { prisma } from '../../config/prisma';

let initialized = false;

export async function initPermissionsDb(): Promise<void> {
  if (initialized) return;

  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS permission_requests (
        id VARCHAR(36) PRIMARY KEY,
        request_number VARCHAR(50) NOT NULL UNIQUE,
        user_id VARCHAR(36) NOT NULL,
        branch_id VARCHAR(36) NULL,
        shift_id VARCHAR(36) NULL,
        duration_type VARCHAR(20) NOT NULL,
        permission_date VARCHAR(10) NOT NULL,
        start_time VARCHAR(10) NOT NULL,
        end_time VARCHAR(10) NOT NULL,
        hours DECIMAL(4,2) NOT NULL DEFAULT 1.00,
        half_day_period VARCHAR(20) NULL,
        reason TEXT NOT NULL,
        status VARCHAR(25) NOT NULL DEFAULT 'pending_guard',
        assigned_guard_id VARCHAR(36) NULL,
        assignment_source VARCHAR(25) NULL,
        assigned_by VARCHAR(36) NULL,
        assigned_at DATETIME NULL,
        admin_note TEXT NULL,
        reviewed_by VARCHAR(36) NULL,
        reviewed_at DATETIME NULL,
        cancelled_at DATETIME NULL,
        request_id VARCHAR(255) NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_pr_user (user_id),
        INDEX idx_pr_branch (branch_id),
        INDEX idx_pr_status (status),
        INDEX idx_pr_date (permission_date),
        INDEX idx_pr_assigned_guard (assigned_guard_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL,
        FOREIGN KEY (shift_id) REFERENCES shifts(id) ON DELETE SET NULL,
        FOREIGN KEY (assigned_guard_id) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS permission_responses (
        id VARCHAR(36) PRIMARY KEY,
        permission_id VARCHAR(36) NOT NULL,
        guard_id VARCHAR(36) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        response_note TEXT NULL,
        responded_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uk_perm_guard (permission_id, guard_id),
        INDEX idx_presp_guard_status (guard_id, status),
        INDEX idx_presp_perm (permission_id),
        FOREIGN KEY (permission_id) REFERENCES permission_requests(id) ON DELETE CASCADE,
        FOREIGN KEY (guard_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    initialized = true;
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('❌ [permissions.db] Failed to initialize tables:', err);
    throw err;
  }
}
