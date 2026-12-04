import type { MobilePlugin } from '../types';
import { PermissionsScreen } from './PermissionsScreen';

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
      subtitle: 'Hourly/half-day requests & branch cover',
      iconName: 'clock-alert-outline',
      screenName: 'Permissions',
    },
  ],
};

export { PermissionsScreen } from './PermissionsScreen';
export { RequestPermissionModal } from './RequestPermissionModal';
export { permissionsApi } from './api';
export * from './types';
