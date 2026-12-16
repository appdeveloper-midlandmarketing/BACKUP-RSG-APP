import { Platform, Vibration } from 'react-native';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { apiClient } from '../../api/client';
import { generateRequestId } from '../../utils/uuid';
import type { NotificationCategory, NotificationItem, NotificationPreferences } from './types';

let handlerConfigured = false;
let channelsConfigured = false;
let lastRegisteredToken: string | null = null;

export const pushService = {
  /**
   * Configures foreground notification behavior and requests OS permissions.
   */
  initialize: async (): Promise<boolean> => {
    if (Platform.OS === 'web') {
      return false;
    }

    try {
      if (!handlerConfigured) {
        Notifications.setNotificationHandler({
          handleNotification: async () => ({
            shouldShowAlert: true,
            shouldPlaySound: true,
            shouldSetBadge: true,
            shouldShowBanner: true,
            shouldShowList: true,
          }),
        });
        handlerConfigured = true;
      }

      if (Platform.OS === 'android' && !channelsConfigured) {
        await Notifications.setNotificationChannelAsync('rsg-alerts', {
          name: 'RSG Guard Alerts',
          importance: Notifications.AndroidImportance.HIGH,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: '#eb0505',
          sound: 'default',
        });

        await Notifications.setNotificationChannelAsync('rsg-welfare-urgent', {
          name: 'Welfare Safety Alerts',
          importance: Notifications.AndroidImportance.MAX,
          vibrationPattern: [0, 500, 250, 500],
          lightColor: '#eb0505',
          sound: 'default',
        });
        channelsConfigured = true;
      }

      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      if (existingStatus === 'granted') {
        return true;
      }

      const { status } = await Notifications.requestPermissionsAsync();
      return status === 'granted';
    } catch {
      return false;
    }
  },

  /**
   * Fires an immediate local OS push notification (and optional vibration).
   */
  sendLocalPush: async (
    item: NotificationItem,
    prefs: NotificationPreferences
  ): Promise<void> => {
    if (prefs.vibrationEnabled && Platform.OS !== 'web') {
      try {
        if (item.category === 'welfare') {
          Vibration.vibrate([0, 400, 200, 400]);
        } else {
          Vibration.vibrate(250);
        }
      } catch {
        // Ignore vibration failures
      }
    }

    if (Platform.OS === 'web') {
      return;
    }

    try {
      const channelId =
        item.category === 'welfare' ? 'rsg-welfare-urgent' : 'rsg-alerts';

      await Notifications.scheduleNotificationAsync({
        content: {
          title: item.title,
          body: item.body,
          sound: prefs.soundEnabled ? 'default' : undefined,
          data: {
            notificationId: item.id,
            category: item.category,
            targetScreen: item.targetScreen,
            entityId: item.entityId || '',
          },
          ...(Platform.OS === 'android' ? { channelId } : {}),
        },
        trigger: null,
      });
    } catch {
      // Graceful fallback: in-app banner & notification center still work
    }
  },

  /**
   * Schedules a future local OS notification for when break time exceeds the allowed limit
   * (so the user is still notified if the app is backgrounded during break).
   */
  scheduleBreakExceededNotification: async (
    delaySeconds: number,
    allowedMinutes: number,
    prefs: NotificationPreferences
  ): Promise<string | null> => {
    if (Platform.OS === 'web' || delaySeconds <= 0) {
      return null;
    }

    try {
      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title: 'Break Time Exceeded',
          body: `Your ${allowedMinutes}m break time limit has been exceeded. Please resume duty.`,
          sound: prefs.soundEnabled ? 'default' : undefined,
          data: {
            notificationId: `break_exceeded_scheduled_${Date.now()}`,
            category: 'shift' as NotificationCategory,
            targetScreen: 'Home',
          },
          ...(Platform.OS === 'android' ? { channelId: 'rsg-alerts' } : {}),
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
          seconds: Math.max(1, Math.ceil(delaySeconds)),
          repeats: false,
          ...(Platform.OS === 'android' ? { channelId: 'rsg-alerts' } : {}),
        },
      });
      return id;
    } catch {
      return null;
    }
  },

  /**
   * Cancels a previously scheduled local OS notification.
   */
  cancelScheduledNotification: async (identifier: string): Promise<void> => {
    if (Platform.OS === 'web' || !identifier) {
      return;
    }
    try {
      await Notifications.cancelScheduledNotificationAsync(identifier);
    } catch {
      // ignore cancel errors
    }
  },

  /**
   * Dismisses any presented OS notification(s) matching the given notificationId(s)
   * from the system notification tray (WhatsApp-style auto-close after seen/read).
   */
  dismissNotificationsByIds: async (notificationIds: string[]): Promise<void> => {
    if (Platform.OS === 'web' || notificationIds.length === 0) {
      return;
    }
    try {
      const targetIds = new Set(notificationIds);
      const presented = await Notifications.getPresentedNotificationsAsync();
      await Promise.all(
        presented
          .filter((item) => {
            const data = item.request?.content?.data as Record<string, unknown> | undefined;
            return typeof data?.notificationId === 'string' && targetIds.has(data.notificationId);
          })
          .map((item) =>
            Notifications.dismissNotificationAsync(item.request.identifier).catch(() => {})
          )
      );
    } catch {
      // ignore dismiss errors
    }
  },

  /**
   * Dismisses a single presented OS notification by its app notificationId.
   */
  dismissNotificationById: async (notificationId: string): Promise<void> => {
    if (!notificationId) return;
    await pushService.dismissNotificationsByIds([notificationId]);
  },

  /**
   * Dismisses all presented OS notifications from the system notification tray.
   */
  dismissAllNotifications: async (): Promise<void> => {
    if (Platform.OS === 'web') {
      return;
    }
    try {
      await Notifications.dismissAllNotificationsAsync();
    } catch {
      // ignore dismiss errors
    }
  },

  /**
   * Updates the app icon badge count to reflect remaining unread notifications.
   */
  syncBadgeCount: async (unreadCount: number): Promise<void> => {
    if (Platform.OS === 'web') {
      return;
    }
    try {
      await Notifications.setBadgeCountAsync(Math.max(0, unreadCount));
    } catch {
      // ignore badge errors
    }
  },

  /**
   * Obtains the device's Expo Push Token and registers it with the backend
   * so the user receives remote push notifications even when the app is closed.
   */
  registerRemotePushToken: async (): Promise<string | null> => {
    if (Platform.OS === 'web') {
      return null;
    }

    try {
      const granted = await pushService.initialize();
      if (!granted) {
        return null;
      }

      const projectId =
        Constants.expoConfig?.extra?.eas?.projectId ??
        (Constants as any).easConfig?.projectId;

      const tokenRes = await Notifications.getExpoPushTokenAsync(
        projectId ? { projectId } : undefined
      );
      const token = tokenRes?.data;
      if (!token) {
        return null;
      }

      lastRegisteredToken = token;
      await apiClient.post('/push-notifications/register', {
        token,
        platform: Platform.OS === 'ios' ? 'ios' : 'android',
        request_id: generateRequestId(),
      });

      return token;
    } catch {
      // Graceful fallback (e.g., simulator or local APK without google-services.json yet)
      return null;
    }
  },

  /**
   * Unregisters the current device's push token from the backend on logout.
   */
  unregisterRemotePushToken: async (): Promise<void> => {
    if (Platform.OS === 'web' || !lastRegisteredToken) {
      return;
    }
    const tokenToRemove = lastRegisteredToken;
    lastRegisteredToken = null;
    try {
      await apiClient.post('/push-notifications/unregister', {
        token: tokenToRemove,
        request_id: generateRequestId(),
      });
    } catch {
      // Ignore unregister failures on logout
    }
  },

  /**
   * Returns the notification tap payload if the app was cold-launched by tapping a notification.
   */
  getInitialNotificationTap: async (): Promise<{
    notificationId?: string;
    category?: NotificationCategory;
    targetScreen?: string;
    entityId?: string;
  } | null> => {
    if (Platform.OS === 'web') {
      return null;
    }
    try {
      const response = await Notifications.getLastNotificationResponseAsync();
      const data = response?.notification?.request?.content?.data as any;
      if (!data) return null;
      return {
        notificationId:
          typeof data.notificationId === 'string' ? data.notificationId : undefined,
        category: data.category,
        targetScreen:
          typeof data.targetScreen === 'string'
            ? data.targetScreen
            : typeof data.screen === 'string'
              ? data.screen
              : undefined,
        entityId:
          typeof data.entityId === 'string' && data.entityId.length > 0
            ? data.entityId
            : typeof data.ticketId === 'string' && data.ticketId.length > 0
              ? data.ticketId
              : undefined,
      };
    } catch {
      return null;
    }
  },

  /**
   * Subscribes to OS notification tap events so tapping a notification
   * navigates to the relevant screen.
   */
  addTapListener: (
    onTap: (data: {
      notificationId?: string;
      category?: NotificationCategory;
      targetScreen?: string;
      entityId?: string;
    }) => void
  ): (() => void) => {
    if (Platform.OS === 'web') {
      return () => {};
    }

    try {
      const subscription = Notifications.addNotificationResponseReceivedListener(
        (response) => {
          const data = response.notification.request.content.data as any;
          if (data) {
            onTap({
              notificationId:
                typeof data.notificationId === 'string'
                  ? data.notificationId
                  : undefined,
              category: data.category,
              targetScreen:
                typeof data.targetScreen === 'string'
                  ? data.targetScreen
                  : typeof data.screen === 'string'
                    ? data.screen
                    : undefined,
              entityId:
                typeof data.entityId === 'string' && data.entityId.length > 0
                  ? data.entityId
                  : typeof data.ticketId === 'string' && data.ticketId.length > 0
                    ? data.ticketId
                    : undefined,
            });
          }
        }
      );
      return () => {
        try {
          subscription.remove();
        } catch {
          // ignore
        }
      };
    } catch {
      return () => {};
    }
  },
};
