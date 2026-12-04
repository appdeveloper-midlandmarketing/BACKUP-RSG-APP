import type { MobilePlugin } from '../types';
import { PermissionsScreen } from './PermissionsScreen';
import { PermissionNotificationOverlay } from './PermissionNotificationOverlay';

export const permissionsPlugin: MobilePlugin = {
  name: 'permissions',
  enabled: true,
  screens: [
    {
      name: 'Permissions',
      component: PermissionsScreen,
      options: {
        headerShown: false,
      },
    },
  ],
  buttons: [
    {
      id: 'permissions-workflow',
      title: 'Permissions & Cover',
      subtitle: 'Hourly/half-day requests & overtime cover',
      iconName: 'clock-alert-outline',
      screenName: 'Permissions',
    },
  ],
  rootOverlay: PermissionNotificationOverlay,
};

export { PermissionsScreen } from './PermissionsScreen';
export { PermissionNotificationOverlay } from './PermissionNotificationOverlay';
export { RequestPermissionModal } from './RequestPermissionModal';
export { permissionsApi } from './api';
export * from './types';
