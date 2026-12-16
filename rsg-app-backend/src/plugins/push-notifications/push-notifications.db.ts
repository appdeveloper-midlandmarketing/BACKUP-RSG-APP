import { prisma } from '../../config/prisma';

let initialized = false;

/**
 * Initializes MySQL table for storing Expo / FCM device push tokens.
 * Safe to run multiple times (uses CREATE TABLE IF NOT EXISTS).
 */
export async function initPushNotificationsDb(): Promise<void> {
  if (initialized) return;

  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS device_push_tokens (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        expo_push_token VARCHAR(255) NOT NULL,
        platform VARCHAR(20) NOT NULL DEFAULT 'android',
        device_name VARCHAR(120) NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_push_token (expo_push_token),
        INDEX idx_push_user_active (user_id, is_active),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    initialized = true;
  } catch (error: any) {
    // eslint-disable-next-line no-console
    console.error('❌ [PushNotificationsDB] Failed to initialize tables:', error?.message || error);
    throw error;
  }
}
