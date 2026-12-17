import crypto from 'crypto';
import { prisma } from '../../config/prisma';

let initialized = false;

const DEFAULT_CATEGORIES = [
  { name: 'Theft / Burglary', description: 'Unauthorised taking of property or break-in', default_severity: 'high' },
  { name: 'Trespassing / Intrusion', description: 'Unauthorised access to restricted property or premises', default_severity: 'medium' },
  { name: 'Property Damage / Vandalism', description: 'Intentional destruction or defacement of site assets', default_severity: 'medium' },
  { name: 'Fire / Safety Hazard', description: 'Fire alarm trigger, smoke, or dangerous safety hazard', default_severity: 'critical' },
  { name: 'Medical Emergency / First Aid', description: 'Physical injury, illness, or emergency medical response', default_severity: 'high' },
  { name: 'Verbal / Physical Altercation', description: 'Dispute, assault, or abusive behaviour on site', default_severity: 'high' },
  { name: 'Suspicious Behaviour / Vehicle', description: 'Unusual surveillance, loitering, or suspicious vehicle', default_severity: 'medium' },
  { name: 'Health & Safety Violation', description: 'Breach of HSE regulations or dangerous conditions', default_severity: 'low' },
  { name: 'Equipment / Alarm Failure', description: 'CCTV, barrier, lock, or intruder alarm malfunction', default_severity: 'low' },
  { name: 'Other Security Incident', description: 'Miscellaneous security occurrences requiring escalation', default_severity: 'medium' },
];

export async function initIncidentsDb(): Promise<void> {
  if (initialized) return;

  try {
    // 1. Incident Categories Table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS incident_categories (
        id VARCHAR(36) PRIMARY KEY,
        name VARCHAR(100) NOT NULL UNIQUE,
        description TEXT NULL,
        default_severity VARCHAR(20) NOT NULL DEFAULT 'medium',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_inc_cat_active (is_active)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. Incidents Table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS incidents (
        id VARCHAR(36) PRIMARY KEY,
        incident_number VARCHAR(50) NOT NULL UNIQUE,
        category_id VARCHAR(36) NOT NULL,
        severity VARCHAR(20) NOT NULL DEFAULT 'medium',
        status VARCHAR(20) NOT NULL DEFAULT 'draft',
        title VARCHAR(255) NOT NULL,
        description TEXT NOT NULL,
        location_name VARCHAR(255) NOT NULL,
        lat DECIMAL(10, 8) NULL,
        lng DECIMAL(11, 8) NULL,
        time_of_event DATETIME NOT NULL,
        actions_taken TEXT NOT NULL,
        witnesses TEXT NULL,
        guard_id VARCHAR(36) NOT NULL,
        shift_id VARCHAR(36) NULL,
        branch_id VARCHAR(36) NOT NULL,
        reviewed_by VARCHAR(36) NULL,
        reviewed_at DATETIME NULL,
        review_notes TEXT NULL,
        approved_by VARCHAR(36) NULL,
        approved_at DATETIME NULL,
        approval_notes TEXT NULL,
        closed_by VARCHAR(36) NULL,
        closed_at DATETIME NULL,
        closing_notes TEXT NULL,
        request_id VARCHAR(255) NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_inc_branch (branch_id),
        INDEX idx_inc_category (category_id),
        INDEX idx_inc_status (status),
        INDEX idx_inc_severity (severity),
        INDEX idx_inc_guard (guard_id),
        INDEX idx_inc_time (time_of_event),
        INDEX idx_inc_created (created_at),
        FOREIGN KEY (category_id) REFERENCES incident_categories(id),
        FOREIGN KEY (guard_id) REFERENCES users(id),
        FOREIGN KEY (branch_id) REFERENCES branches(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Incident Attachments Table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS incident_attachments (
        id VARCHAR(36) PRIMARY KEY,
        incident_id VARCHAR(36) NOT NULL,
        file_url VARCHAR(500) NOT NULL,
        file_name VARCHAR(255) NOT NULL,
        original_name VARCHAR(255) NOT NULL,
        file_type VARCHAR(100) NOT NULL,
        file_size INT NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_inc_att_inc (incident_id),
        FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. Incident Audit History Table (Who changed what, when)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS incident_history (
        id VARCHAR(36) PRIMARY KEY,
        incident_id VARCHAR(36) NOT NULL,
        action VARCHAR(50) NOT NULL,
        performed_by VARCHAR(36) NOT NULL,
        role VARCHAR(20) NOT NULL,
        note TEXT NULL,
        diff JSON NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_inc_hist_inc (incident_id),
        INDEX idx_inc_hist_created (created_at),
        FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE CASCADE,
        FOREIGN KEY (performed_by) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 5. Seed default categories if none exist
    const countRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*) as count FROM incident_categories`
    );
    const count = Number(countRows[0]?.count || 0);

    if (count === 0) {
      for (const cat of DEFAULT_CATEGORIES) {
        const catId = crypto.randomUUID();
        await prisma.$executeRawUnsafe(
          `INSERT INTO incident_categories (id, name, description, default_severity, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, TRUE, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
          catId,
          cat.name,
          cat.description,
          cat.default_severity
        );
      }
    }

    initialized = true;
  } catch (error: any) {
    // eslint-disable-next-line no-console
    console.error('❌ [IncidentsDB] Failed to initialize tables:', error?.message || error);
    throw error;
  }
}
