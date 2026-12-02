import crypto from 'crypto';
import { prisma } from '../../config/prisma';

export interface EmployeeFaceRecord {
  id: string;
  user_id: string;
  face_key_hash: string;
  face_photo_data: string | null;
  face_features: number[] | null;
  enrolled_at: Date;
  updated_at: Date;
}

let tableInitialized = false;

/**
 * Ensures the `employee_authentication_data` table exists in MySQL.
 */
export async function ensureFaceAuthTable(): Promise<void> {
  if (tableInitialized) return;
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS employee_authentication_data (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL UNIQUE,
        face_key_hash VARCHAR(255) NOT NULL UNIQUE,
        face_photo_data LONGTEXT NULL,
        face_features LONGTEXT NULL,
        enrolled_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_employee_auth_user (user_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    tableInitialized = true;
  } catch (err: any) {
    console.error('[FaceAuthDB] Error ensuring employee_authentication_data table:', err?.message || err);
  }
}

/**
 * Stores or updates an employee's facial biometric authentication data in the database.
 */
export async function saveEmployeeFaceData(
  userId: string,
  faceKeyHash: string,
  photoData?: string | null,
  features?: number[] | null
): Promise<void> {
  await ensureFaceAuthTable();

  const id = crypto.randomUUID();
  const featuresJson = features && Array.isArray(features) ? JSON.stringify(features) : null;
  const photo = photoData || null;

  await prisma.$executeRawUnsafe(
    `
    INSERT INTO employee_authentication_data 
      (id, user_id, face_key_hash, face_photo_data, face_features, enrolled_at, updated_at)
    VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())
    ON DUPLICATE KEY UPDATE
      face_key_hash = VALUES(face_key_hash),
      face_photo_data = VALUES(face_photo_data),
      face_features = VALUES(face_features),
      updated_at = UTC_TIMESTAMP()
    `,
    id,
    userId,
    faceKeyHash,
    photo,
    featuresJson
  );
}

/**
 * Retrieves an employee's facial biometric authentication data from the database.
 */
export async function getEmployeeFaceData(userId: string): Promise<EmployeeFaceRecord | null> {
  await ensureFaceAuthTable();

  const rows: any[] = await prisma.$queryRawUnsafe(
    `SELECT id, user_id, face_key_hash, face_photo_data, face_features, enrolled_at, updated_at 
     FROM employee_authentication_data 
     WHERE user_id = ? 
     LIMIT 1`,
    userId
  );

  if (!rows || rows.length === 0) {
    return null;
  }

  const row = rows[0];
  let parsedFeatures: number[] | null = null;
  if (row.face_features) {
    try {
      parsedFeatures = typeof row.face_features === 'string' 
        ? JSON.parse(row.face_features) 
        : row.face_features;
    } catch {
      parsedFeatures = null;
    }
  }

  return {
    id: row.id,
    user_id: row.user_id,
    face_key_hash: row.face_key_hash,
    face_photo_data: row.face_photo_data,
    face_features: parsedFeatures,
    enrolled_at: new Date(row.enrolled_at),
    updated_at: new Date(row.updated_at),
  };
}

/**
 * Deletes an employee's face authentication data when biometrics is toggled off.
 */
export async function deleteEmployeeFaceData(userId: string): Promise<void> {
  await ensureFaceAuthTable();

  await prisma.$executeRawUnsafe(
    `DELETE FROM employee_authentication_data WHERE user_id = ?`,
    userId
  );
}
