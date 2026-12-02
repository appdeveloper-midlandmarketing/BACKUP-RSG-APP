import type { MobilePlugin } from '../types';
import { MyLeavesScreen } from './MyLeavesScreen';
import { leaveSyncManager } from './syncManager';

// Auto-start offline background sync runner
leaveSyncManager.start();

export const leavePlugin: MobilePlugin = {
  name: 'leave',
  enabled: true,
  screens: [
    {
      name: 'MyLeaves',
      component: MyLeavesScreen,
      options: {
        headerShown: false,
      },
    },
  ],
  buttons: [
    {
      id: 'leave-management',
      title: 'Leave Management',
      subtitle: 'Entitlements, requests & balances',
      iconName: 'calendar-clock',
      screenName: 'MyLeaves',
    },
  ],
};

export { MyLeavesScreen } from './MyLeavesScreen';
export { ApplyLeaveModal } from './ApplyLeaveModal';
export { leaveApi, getLeaveFileUrl } from './api';
export { leaveStorage } from './storage';
export { leaveSyncManager } from './syncManager';
export * from './types';
