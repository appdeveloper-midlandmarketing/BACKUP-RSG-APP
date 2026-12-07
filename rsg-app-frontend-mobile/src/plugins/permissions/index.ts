import type { MobilePlugin } from '../types';
import { OvertimeDetailsScreen } from './OvertimeDetailsScreen';
import { PermissionNotificationOverlay } from './PermissionNotificationOverlay';

export const permissionsPlugin: MobilePlugin = {
  name: 'permissions',
  enabled: true,
  screens: [
    {
      name: 'OvertimeDetails',
      component: OvertimeDetailsScreen,
      options: {
        headerShown: false,
      },
    },
  ],
  buttons: [],
  rootOverlay: PermissionNotificationOverlay,
};

export { OvertimeDetailsScreen } from './OvertimeDetailsScreen';
export { PermissionNotificationOverlay } from './PermissionNotificationOverlay';
export { RequestPermissionModal } from './RequestPermissionModal';
export { permissionsApi } from './api';
export * from './types';
