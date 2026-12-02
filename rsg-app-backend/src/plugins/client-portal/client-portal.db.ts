import { prisma } from '../../config/prisma';

let initialized = false;

export async function initClientPortalDb(): Promise<void> {
  if (initialized) return;

  try {
    // 1. Ensure `portal_access` column exists on `clients`
    const cols: any[] = await prisma.$queryRawUnsafe(`
      SELECT COUNT(*) as cnt 
      FROM information_schema.COLUMNS 
      WHERE TABLE_SCHEMA = DATABASE() 
        AND TABLE_NAME = 'clients' 
        AND COLUMN_NAME = 'portal_access'
    `);
    const count = Number(cols?.[0]?.cnt || cols?.[0]?.count || 0);
    if (count === 0) {
      await prisma.$executeRawUnsafe(`
        ALTER TABLE clients ADD COLUMN portal_access BOOLEAN NOT NULL DEFAULT TRUE
      `);
      // eslint-disable-next-line no-console
      console.log('✅ Added portal_access column to clients table');
    }

    // 2. Client Refresh Tokens Table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS client_refresh_tokens (
        id VARCHAR(36) PRIMARY KEY,
        client_id VARCHAR(36) NOT NULL,
        token_hash VARCHAR(255) NOT NULL UNIQUE,
        expires_at DATETIME NOT NULL,
        revoked BOOLEAN NOT NULL DEFAULT FALSE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_crt_client (client_id),
        INDEX idx_crt_hash (token_hash),
        INDEX idx_crt_expires (expires_at),
        FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Client Password Resets Table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS client_password_resets (
        id VARCHAR(36) PRIMARY KEY,
        client_id VARCHAR(36) NOT NULL,
        token_hash VARCHAR(255) NOT NULL UNIQUE,
        expires_at DATETIME NOT NULL,
        used BOOLEAN NOT NULL DEFAULT FALSE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_cpr_client (client_id),
        INDEX idx_cpr_hash (token_hash),
        FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. Client Requests Table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS client_requests (
        id VARCHAR(36) PRIMARY KEY,
        client_id VARCHAR(36) NOT NULL,
        branch_id VARCHAR(36) NULL,
        incident_id VARCHAR(36) NULL,
        type VARCHAR(30) NOT NULL DEFAULT 'comment',
        title VARCHAR(255) NOT NULL,
        message TEXT NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'open',
        reply TEXT NULL,
        replied_by VARCHAR(36) NULL,
        replied_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_creq_client (client_id),
        INDEX idx_creq_branch (branch_id),
        INDEX idx_creq_status (status),
        INDEX idx_creq_created (created_at),
        FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 5. Client Access Logs Table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS client_access_logs (
        id VARCHAR(36) PRIMARY KEY,
        client_id VARCHAR(36) NOT NULL,
        action VARCHAR(50) NOT NULL,
        ip_address VARCHAR(45) NULL,
        user_agent TEXT NULL,
        details JSON NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_cal_client (client_id),
        INDEX idx_cal_action (action),
        INDEX idx_cal_created (created_at),
        FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    initialized = true;
    // eslint-disable-next-line no-console
    console.log('✅ Client Portal database schema verified/migrated');
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('❌ Failed to initialize Client Portal DB:', error);
    throw error;
  }
}
