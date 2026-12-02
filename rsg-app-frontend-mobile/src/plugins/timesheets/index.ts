import type { MobilePlugin } from '../types';
import { MyTimesheetScreen } from './MyTimesheetScreen';
import { MyCorrectionsScreen } from './MyCorrectionsScreen';
import { timesheetsSyncManager } from './syncManager';

// Auto-start offline background sync runner for queued timesheet corrections
timesheetsSyncManager.start();

export const timesheetsPlugin: MobilePlugin = {
  name: 'timesheets',
  enabled: true,
  screens: [
    {
      name: 'MyTimesheet',
      component: MyTimesheetScreen,
      options: {
        headerShown: false,
      },
    },
    {
      name: 'MyCorrections',
      component: MyCorrectionsScreen,
      options: {
        headerShown: false,
      },
    },
  ],
  buttons: [
    {
      id: 'timesheets',
      title: 'My Timesheet',
      subtitle: 'Weekly hours, overtime & corrections',
      iconName: 'calendar-clock-outline',
      screenName: 'MyTimesheet',
    },
  ],
};

export default timesheetsPlugin;
export { MyTimesheetScreen } from './MyTimesheetScreen';
export { MyCorrectionsScreen } from './MyCorrectionsScreen';
export { RequestCorrectionModal } from './RequestCorrectionModal';
export { timesheetsApi } from './api';
export { timesheetsStorage } from './storage';
export { timesheetsSyncManager } from './syncManager';
export * from './types';
