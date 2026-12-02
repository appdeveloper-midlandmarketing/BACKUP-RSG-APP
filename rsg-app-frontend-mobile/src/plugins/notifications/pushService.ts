import { Platform, Vibration } from 'react-native';
import * as Notifications from 'expo-notifications';
import type { NotificationCategory, NotificationItem, NotificationPreferences } from './types';

let handlerConfigured = false;
let channelsConfigured = false;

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
   * Subscribes to OS notification tap events so tapping a notification
   * navigates to the relevant screen.
   */
  addTapListener: (
    onTap: (data: {
      notificationId?: string;
      category?: NotificationCategory;
      targetScreen?: string;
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
