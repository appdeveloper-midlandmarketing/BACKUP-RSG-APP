import crypto from 'crypto';
import { prisma } from '../../config/prisma';

let initialized = false;

const DEFAULT_ENTRY_TYPES = [
  { key: 'visitor', label: 'Visitor / Contractor', description: 'Visitor sign-in, escort, contractor badge issue or collection', sort_order: 1 },
  { key: 'vehicle', label: 'Vehicle Access / Inspection', description: 'Authorized/unauthorized vehicle arrival, parking, delivery vehicle search', sort_order: 2 },
  { key: 'delivery', label: 'Delivery / Courier', description: 'Package delivery, courier sign-off, mail intake', sort_order: 3 },
  { key: 'cctv_check', label: 'CCTV & System Check', description: 'Periodic CCTV check, camera alignment, monitoring panel verification', sort_order: 4 },
  { key: 'keys', label: 'Key Issue / Return', description: 'Key audit, master key log-out, contractor key return', sort_order: 5 },
  { key: 'fire_alarm', label: 'Fire Alarm / Evacuation', description: 'Routine test, false alarm trigger, panel fault check, emergency evacuation', sort_order: 6 },
  { key: 'gate', label: 'Gate & Barrier Operation', description: 'Opening/closing of main gates, barrier malfunction, lock verification', sort_order: 7 },
  { key: 'hazard', label: 'Safety Hazard / Defect', description: 'Broken glass, slip hazard, lighting failure, security barrier damage', sort_order: 8 },
  { key: 'instruction', label: 'Manager Instruction', description: 'Direct instruction or temporary site order issued by management/client', sort_order: 9 },
  { key: 'other', label: 'General Occurrence', description: 'Other notable event or observation not covered by standard categories', sort_order: 10 },
];

const DEFAULT_HANDOVER_TEMPLATES = [
  { title: 'Check and secure all perimeter gates, doors, and site access points', description: 'Verify physical security of all external boundaries', is_required: true, sort_order: 1 },
  { title: 'Audit key register; ensure all issued keys are accounted for in key safe', description: 'Match physical keys with sign-out register', is_required: true, sort_order: 2 },
  { title: 'Verify CCTV monitors, alarm panels, and video recording operation', description: 'Check control room monitors for healthy feeds and no faults', is_required: true, sort_order: 3 },
  { title: 'Review visitor, vehicle, and contractor log sheets', description: 'Ensure all daytime visitors have signed out', is_required: true, sort_order: 4 },
  { title: 'Inspect fire alarm panel for normal status (no faults or isolated zones)', description: 'Confirm zero active trouble signals', is_required: true, sort_order: 5 },
  { title: 'Confirm two-way radios, patrol wands, and torches are docked and charging', description: 'Equipment hand-off to incoming officer', is_required: true, sort_order: 6 },
  { title: 'Brief incoming officer on outstanding actions, open hazards, and client instructions', description: 'Verbal and written briefing of active shift duties', is_required: true, sort_order: 7 },
];

export async function initOccurrenceBookDb(): Promise<void> {
  if (initialized) return;

  try {
    // 1. Entry Types table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS occurrence_entry_types (
        id VARCHAR(36) PRIMARY KEY,
        \`key\` VARCHAR(50) NOT NULL UNIQUE,
        label VARCHAR(100) NOT NULL,
        description TEXT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        sort_order INT NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_ob_type_active (is_active, sort_order)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. Entries table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS occurrence_entries (
        id VARCHAR(36) PRIMARY KEY,
        entry_number VARCHAR(50) NOT NULL UNIQUE,
        branch_id VARCHAR(36) NOT NULL,
        shift_id VARCHAR(36) NULL,
        author_id VARCHAR(36) NOT NULL,
        type VARCHAR(50) NOT NULL,
        narrative TEXT NOT NULL,
        time_of_event DATETIME NOT NULL,
        version INT NOT NULL DEFAULT 1,
        is_hidden_from_report BOOLEAN NOT NULL DEFAULT FALSE,
        request_id VARCHAR(255) NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_ob_branch_time (branch_id, time_of_event),
        INDEX idx_ob_type (type),
        INDEX idx_ob_author (author_id),
        INDEX idx_ob_report (is_hidden_from_report),
        INDEX idx_ob_created (created_at),
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE CASCADE,
        FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Entry Versions table (immutable history)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS occurrence_entry_versions (
        id VARCHAR(36) PRIMARY KEY,
        entry_id VARCHAR(36) NOT NULL,
        version_number INT NOT NULL,
        type VARCHAR(50) NOT NULL,
        narrative TEXT NOT NULL,
        time_of_event DATETIME NOT NULL,
        correction_reason TEXT NULL,
        author_id VARCHAR(36) NOT NULL,
        author_name VARCHAR(255) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_ob_ver_entry (entry_id, version_number),
        FOREIGN KEY (entry_id) REFERENCES occurrence_entries(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. Attachments table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS occurrence_entry_attachments (
        id VARCHAR(36) PRIMARY KEY,
        entry_id VARCHAR(36) NOT NULL,
        version_number INT NOT NULL DEFAULT 1,
        file_url VARCHAR(500) NOT NULL,
        file_name VARCHAR(255) NOT NULL,
        original_name VARCHAR(255) NOT NULL,
        file_type VARCHAR(100) NOT NULL,
        file_size INT NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_ob_att_entry (entry_id),
        FOREIGN KEY (entry_id) REFERENCES occurrence_entries(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 5. Handover Templates table (configurable by manager)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS occurrence_handover_templates (
        id VARCHAR(36) PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        description TEXT NULL,
        is_required BOOLEAN NOT NULL DEFAULT TRUE,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        sort_order INT NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_ob_ht_active (is_active, sort_order)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 6. Shift Handovers table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS occurrence_handovers (
        id VARCHAR(36) PRIMARY KEY,
        handover_number VARCHAR(50) NOT NULL UNIQUE,
        branch_id VARCHAR(36) NOT NULL,
        shift_id VARCHAR(36) NULL,
        offgoing_guard_id VARCHAR(36) NOT NULL,
        incoming_guard_id VARCHAR(36) NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        notes TEXT NULL,
        checklist JSON NOT NULL,
        outstanding_actions JSON NOT NULL,
        ack_deadline_minutes INT NOT NULL DEFAULT 60,
        ack_deadline_at DATETIME NOT NULL,
        acknowledged_at DATETIME NULL,
        acknowledged_by VARCHAR(36) NULL,
        acknowledgment_notes TEXT NULL,
        alert_created BOOLEAN NOT NULL DEFAULT FALSE,
        request_id VARCHAR(255) NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_ob_ho_branch (branch_id),
        INDEX idx_ob_ho_status (status),
        INDEX idx_ob_ho_deadline (status, alert_created, ack_deadline_at),
        INDEX idx_ob_ho_created (created_at),
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE CASCADE,
        FOREIGN KEY (offgoing_guard_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 7. Config / Settings table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS occurrence_settings (
        setting_key VARCHAR(50) PRIMARY KEY,
        setting_value VARCHAR(255) NOT NULL,
        description TEXT NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Seed default entry types if empty
    const typeCountRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*) as count FROM occurrence_entry_types`
    );
    if (Number(typeCountRows[0]?.count || 0) === 0) {
      for (const t of DEFAULT_ENTRY_TYPES) {
        await prisma.$executeRawUnsafe(
          `INSERT INTO occurrence_entry_types (id, \`key\`, label, description, is_active, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, TRUE, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
          crypto.randomUUID(),
          t.key,
          t.label,
          t.description,
          t.sort_order
        );
      }
    }

    // Seed default handover checklist templates if empty
    const templateCountRows: any[] = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*) as count FROM occurrence_handover_templates`
    );
    if (Number(templateCountRows[0]?.count || 0) === 0) {
      for (const item of DEFAULT_HANDOVER_TEMPLATES) {
        await prisma.$executeRawUnsafe(
          `INSERT INTO occurrence_handover_templates (id, title, description, is_required, is_active, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, TRUE, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
          crypto.randomUUID(),
          item.title,
          item.description,
          item.is_required,
          item.sort_order
        );
      }
    }

    // Seed default setting for handover acknowledgment timeout (60 minutes)
    await prisma.$executeRawUnsafe(`
      INSERT INTO occurrence_settings (setting_key, setting_value, description)
      VALUES ('handover_ack_timeout_minutes', '60', 'Default time in minutes for incoming guard to acknowledge shift handover before alert triggers')
      ON DUPLICATE KEY UPDATE setting_key = setting_key;
    `);

    initialized = true;
  } catch (error: any) {
    // eslint-disable-next-line no-console
    console.error('❌ [OccurrenceBookDB] Failed to initialize tables:', error?.message || error);
    throw error;
  }
}
