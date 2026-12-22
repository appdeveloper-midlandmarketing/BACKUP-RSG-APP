import crypto from 'crypto';
import { prisma } from '../../config/prisma';
import type { AttendanceLifecycleEvent, PushNotificationEvent } from '../types';
import type {
  RegisterPushTokenInput,
  TestPushNotificationInput,
  UnregisterPushTokenInput,
} from './push-notifications.validation';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_BATCH_SIZE = 100;

interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  sound?: 'default';
  priority?: 'default' | 'normal' | 'high';
  channelId?: string;
  data?: Record<string, unknown>;
}

interface ExpoPushTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: {
    error?: string;
  };
}

function isValidExpoToken(token: string): boolean {
  return (
    typeof token === 'string' &&
    (token.startsWith('ExponentPushToken[') || token.startsWith('ExpoPushToken['))
  );
}

export class PushNotificationsService {
  /**
   * Registers or refreshes an Expo push token for the authenticated user.
   */
  async registerToken(
    userId: string,
    input: RegisterPushTokenInput
  ): Promise<{ registered: boolean; platform: string }> {
    const id = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO device_push_tokens
         (id, user_id, expo_push_token, platform, device_name, is_active, last_seen_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, TRUE, UTC_TIMESTAMP(), UTC_TIMESTAMP(), UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE
         user_id = VALUES(user_id),
         platform = VALUES(platform),
         device_name = VALUES(device_name),
         is_active = TRUE,
         last_seen_at = UTC_TIMESTAMP(),
         updated_at = UTC_TIMESTAMP()`,
      id,
      userId,
      input.token,
      input.platform,
      input.device_name || null
    );

    return { registered: true, platform: input.platform };
  }

  /**
   * Marks a device push token inactive on logout / opt-out.
   */
  async unregisterToken(
    userId: string,
    input: UnregisterPushTokenInput
  ): Promise<{ unregistered: boolean }> {
    await prisma.$executeRawUnsafe(
      `UPDATE device_push_tokens
       SET is_active = FALSE, updated_at = UTC_TIMESTAMP()
       WHERE expo_push_token = ? AND user_id = ?`,
      input.token,
      userId
    );

    return { unregistered: true };
  }

  /**
   * Sends a test push notification to all active devices of the authenticated user.
   */
  async sendTestPush(
    userId: string,
    input: TestPushNotificationInput
  ): Promise<{ sentCount: number }> {
    const tokens = await this.getActiveTokensForUsers([userId]);
    if (tokens.length === 0) {
      return { sentCount: 0 };
    }

    const title = input.title || 'RSG Remote Push Test';
    const body =
      input.body || 'Remote push delivery is active. Alerts will arrive even when the app is closed.';

    await this.dispatchExpoMessages(
      tokens.map((token) => ({
        to: token,
        title,
        body,
        sound: 'default',
        priority: 'high',
        channelId: 'rsg-alerts',
        data: {
          notificationId: `remote_test_${Date.now()}`,
          category: 'welfare',
          targetScreen: 'Notifications',
        },
      }))
    );

    return { sentCount: tokens.length };
  }

  /**
   * Handles a cross-plugin push notification event dispatched via the plugin registry.
   */
  async handlePushEvent(event: PushNotificationEvent): Promise<void> {
    let targetUserIds = Array.isArray(event.userIds)
      ? [...new Set(event.userIds.filter(Boolean))]
      : [];

    if (targetUserIds.length === 0 && event.branchId) {
      targetUserIds = await this.getActiveBranchEmployeeIds(
        event.branchId,
        event.excludeUserId
      );
    }

    if (event.excludeUserId) {
      targetUserIds = targetUserIds.filter((id) => id !== event.excludeUserId);
    }

    if (targetUserIds.length === 0) {
      return;
    }

    const tokens = await this.getActiveTokensForUsers(targetUserIds);
    if (tokens.length === 0) {
      return;
    }

    const channelId =
      event.channelId ||
      (event.category === 'welfare' ? 'rsg-welfare-urgent' : 'rsg-alerts');
    const priority = event.priority || (event.category === 'welfare' ? 'high' : 'high');

    const messages: ExpoPushMessage[] = tokens.map((token) => ({
      to: token,
      title: event.title,
      body: event.body,
      sound: 'default',
      priority,
      channelId,
      data: {
        category: event.category,
        ...(event.data || {}),
      },
    }));

    await this.dispatchExpoMessages(messages);
  }

  /**
   * Sends a push notification to the guard when auto check-out or force check-out occurs.
   */
  async handleAttendanceCompleted(event: AttendanceLifecycleEvent): Promise<void> {
    if (event.action !== 'auto_checkout' && event.action !== 'force_checkout') {
      return;
    }

    const isAuto = event.action === 'auto_checkout';
    await this.handlePushEvent({
      userIds: [event.userId],
      category: 'shift',
      title: isAuto ? 'Shift Auto Checked Out' : 'Shift Force Checked Out',
      body: isAuto
        ? 'Your shift has ended and you were automatically checked out. Please submit your shift handover.'
        : 'An administrator has checked you out of your shift. Please submit your shift handover.',
      data: {
        notificationId: `checkout_${event.action}_${event.attendanceId}`,
        category: 'shift',
        targetScreen: 'Home',
        entityId: event.attendanceId,
      },
    });
  }

  private async getActiveBranchEmployeeIds(
    branchId: string,
    excludeUserId?: string
  ): Promise<string[]> {
    const rows: Array<{ id: string }> = await prisma.$queryRawUnsafe(
      `SELECT id
       FROM users
       WHERE branch_id = ?
         AND status = 'active'
         AND (? IS NULL OR id != ?)`,
      branchId,
      excludeUserId || null,
      excludeUserId || null
    );
    return rows.map((r) => r.id);
  }

  private async getActiveTokensForUsers(userIds: string[]): Promise<string[]> {
    if (userIds.length === 0) return [];
    const placeholders = userIds.map(() => '?').join(', ');
    const rows: Array<{ expo_push_token: string }> = await prisma.$queryRawUnsafe(
      `SELECT DISTINCT expo_push_token
       FROM device_push_tokens
       WHERE is_active = TRUE
         AND user_id IN (${placeholders})`,
      ...userIds
    );
    return rows.map((r) => r.expo_push_token).filter(isValidExpoToken);
  }

  private async deactivateTokens(tokens: string[]): Promise<void> {
    if (tokens.length === 0) return;
    const placeholders = tokens.map(() => '?').join(', ');
    await prisma.$executeRawUnsafe(
      `UPDATE device_push_tokens
       SET is_active = FALSE, updated_at = UTC_TIMESTAMP()
       WHERE expo_push_token IN (${placeholders})`,
      ...tokens
    );
  }

  private async dispatchExpoMessages(messages: ExpoPushMessage[]): Promise<void> {
    if (messages.length === 0) return;

    for (let i = 0; i < messages.length; i += EXPO_BATCH_SIZE) {
      const batch = messages.slice(i, i + EXPO_BATCH_SIZE);
      try {
        const res = await fetch(EXPO_PUSH_URL, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Accept-encoding': 'gzip, deflate',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(batch),
        });

        if (!res.ok) {
          // eslint-disable-next-line no-console
          console.error(`⚠️ [PushNotifications] Expo Push API returned HTTP ${res.status}`);
          continue;
        }

        const json = (await res.json()) as { data?: ExpoPushTicket[] };
        const tickets = Array.isArray(json?.data) ? json.data : [];
        const deadTokens: string[] = [];

        tickets.forEach((ticket, idx) => {
          if (
            ticket?.status === 'error' &&
            ticket?.details?.error === 'DeviceNotRegistered' &&
            batch[idx]?.to
          ) {
            deadTokens.push(batch[idx].to);
          }
        });

        if (deadTokens.length > 0) {
          await this.deactivateTokens(deadTokens).catch(() => {});
        }
      } catch (err: any) {
        // eslint-disable-next-line no-console
        console.error('⚠️ [PushNotifications] Failed to dispatch push batch:', err?.message || err);
      }
    }
  }
}

export const pushNotificationsService = new PushNotificationsService();
