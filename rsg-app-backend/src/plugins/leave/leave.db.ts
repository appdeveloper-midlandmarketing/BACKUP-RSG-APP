import crypto from 'crypto';
import { prisma } from '../../config/prisma';

let initialized = false;

const DEFAULT_LEAVE_TYPES = [
  {
    key: 'annual',
    name: 'Annual Leave',
    description: 'Paid holiday entitlement for scheduled time off and vacation',
    needs_balance: true,
    attachment_allowed: false,
    min_notice_days: 14,
    default_days: 28.0,
    sort_order: 1,
  },
  {
    key: 'casual',
    name: 'Casual Leave',
    description: 'Short unplanned absence for personal or urgent domestic reasons',
    needs_balance: true,
    attachment_allowed: false,
    min_notice_days: 2,
    default_days: 7.0,
    sort_order: 2,
  },
  {
    key: 'medical',
    name: 'Medical / Sick Leave',
    description: 'Absence due to illness or injury. Medical certificates can be attached and backdated up to 3 days',
    needs_balance: true,
    attachment_allowed: true,
    min_notice_days: 0,
    default_days: 10.0,
    sort_order: 3,
  },
  {
    key: 'unpaid',
    name: 'Unpaid Leave',
    description: 'Approved time off without remuneration when paid entitlements are exhausted',
    needs_balance: false,
    attachment_allowed: true,
    min_notice_days: 7,
    default_days: 0.0,
    sort_order: 4,
  },
];

export async function initLeaveDb(): Promise<void> {
  if (initialized) return;

  try {
    // 1. Leave Types table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS leave_types (
        id VARCHAR(36) PRIMARY KEY,
        \`key\` VARCHAR(50) NOT NULL UNIQUE,
        name VARCHAR(100) NOT NULL,
        description TEXT NULL,
        needs_balance BOOLEAN NOT NULL DEFAULT TRUE,
        attachment_allowed BOOLEAN NOT NULL DEFAULT FALSE,
        min_notice_days INT NOT NULL DEFAULT 0,
        default_days_per_year DECIMAL(5,1) NOT NULL DEFAULT 0.0,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        sort_order INT NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_leave_type_active (is_active)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. Leave Balances table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS leave_balances (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        leave_type_id VARCHAR(36) NOT NULL,
        year INT NOT NULL,
        entitlement_days DECIMAL(5,1) NOT NULL DEFAULT 0.0,
        used_days DECIMAL(5,1) NOT NULL DEFAULT 0.0,
        pending_days DECIMAL(5,1) NOT NULL DEFAULT 0.0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uk_user_type_year (user_id, leave_type_id, year),
        INDEX idx_lb_user_year (user_id, year),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (leave_type_id) REFERENCES leave_types(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Leave Requests table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS leave_requests (
        id VARCHAR(36) PRIMARY KEY,
        request_number VARCHAR(50) NOT NULL UNIQUE,
        user_id VARCHAR(36) NOT NULL,
        branch_id VARCHAR(36) NULL,
        leave_type_id VARCHAR(36) NOT NULL,
        start_date VARCHAR(10) NOT NULL,
        end_date VARCHAR(10) NOT NULL,
        is_half_day BOOLEAN NOT NULL DEFAULT FALSE,
        half_day_period VARCHAR(20) NULL,
        days_count DECIMAL(5,1) NOT NULL DEFAULT 1.0,
        reason TEXT NULL,
        attachment_url VARCHAR(500) NULL,
        attachment_name VARCHAR(255) NULL,
        attachment_size INT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        manager_note TEXT NULL,
        reviewed_by VARCHAR(36) NULL,
        reviewed_at DATETIME NULL,
        cancelled_at DATETIME NULL,
        clash_shifts JSON NULL,
        affected_assignments JSON NULL,
        added_by_manager BOOLEAN NOT NULL DEFAULT FALSE,
        request_id VARCHAR(255) NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_lr_user (user_id),
        INDEX idx_lr_status (status),
        INDEX idx_lr_dates (start_date, end_date),
        INDEX idx_lr_created (created_at),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (leave_type_id) REFERENCES leave_types(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Ensure branch_id is nullable on existing installations
    await prisma.$executeRawUnsafe(`
      ALTER TABLE leave_requests MODIFY COLUMN branch_id VARCHAR(36) NULL;
    `).catch(() => {});

    // 4. Leave Audit Logs table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS leave_audit_logs (
        id VARCHAR(36) PRIMARY KEY,
        leave_request_id VARCHAR(36) NOT NULL,
        user_id VARCHAR(36) NOT NULL,
        action VARCHAR(50) NOT NULL,
        note TEXT NULL,
        previous_status VARCHAR(20) NULL,
        new_status VARCHAR(20) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_lal_request (leave_request_id),
        INDEX idx_lal_user (user_id),
        FOREIGN KEY (leave_request_id) REFERENCES leave_requests(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 5. Seed default leave types
    for (const type of DEFAULT_LEAVE_TYPES) {
      const existing: any[] = await prisma.$queryRawUnsafe(
        `SELECT id FROM leave_types WHERE \`key\` = ? OR name = ?`,
        type.key,
        type.name
      );
      if (existing.length === 0) {
        const id = crypto.randomUUID();
        await prisma.$executeRawUnsafe(
          `INSERT INTO leave_types (id, \`key\`, name, description, needs_balance, attachment_allowed, min_notice_days, default_days_per_year, is_active, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, TRUE, ?)`,
          id,
          type.key,
          type.name,
          type.description,
          type.needs_balance,
          type.attachment_allowed,
          type.min_notice_days,
          type.default_days,
          type.sort_order
        );
      }
    }

    // 6. Ensure current year balances exist for active users
    const currentYear = new Date().getFullYear();
    const types: any[] = await prisma.$queryRawUnsafe(`SELECT * FROM leave_types WHERE is_active = TRUE`);
    const users: any[] = await prisma.$queryRawUnsafe(`SELECT id FROM users WHERE status != 'deleted'`);

    for (const u of users) {
      for (const t of types) {
        if (!t.needs_balance) continue;

        const existing: any[] = await prisma.$queryRawUnsafe(
          `SELECT id FROM leave_balances WHERE user_id = ? AND leave_type_id = ? AND year = ?`,
          u.id,
          t.id,
          currentYear
        );

        if (existing.length === 0) {
          const balanceId = crypto.randomUUID();
          const defDays = Number(t.default_days_per_year || 0);
          await prisma.$executeRawUnsafe(
            `INSERT INTO leave_balances (id, user_id, leave_type_id, year, entitlement_days, used_days, pending_days)
             VALUES (?, ?, ?, ?, ?, 0.0, 0.0)`,
            balanceId,
            u.id,
            t.id,
            currentYear,
            defDays
          );
        }
      }
    }

    initialized = true;
    console.log('✅ [Plugin: leave] Database initialized and verified.');
  } catch (error) {
    console.error('❌ [Plugin: leave] Database initialization failed:', error);
    throw error;
  }
}
