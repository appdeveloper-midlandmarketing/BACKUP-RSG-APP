import type { MobilePlugin } from '../types';
import { NotificationsScreen } from './NotificationsScreen';
import { NotificationOverlay } from './NotificationOverlay';

export const notificationsPlugin: MobilePlugin = {
  name: 'notifications',
  enabled: true,
  screens: [
    {
      name: 'Notifications',
      component: NotificationsScreen,
      options: {
        headerShown: false,
      },
    },
  ],
  buttons: [
    {
      id: 'notifications-center',
      title: 'Notifications',
      subtitle: 'Welfare, handover, shift & leave alerts',
      iconName: 'bell-ring-outline',
      screenName: 'Notifications',
    },
  ],
  rootOverlay: NotificationOverlay,
};

export default notificationsPlugin;
export { NotificationsScreen } from './NotificationsScreen';
export { NotificationOverlay } from './NotificationOverlay';
export { notificationMonitor } from './monitorService';
export { notificationStorage } from './storage';
export { pushService } from './pushService';
export * from './types';
