import type { MobilePlugin } from '../types';
import { PayrollProfileCard } from './PayrollProfileCard';
import { PayrollNotificationOverlay } from './PayrollNotificationOverlay';
import { emitPayrollDataChanged } from './navigationBridge';
import { RaisePayQueryScreen } from './RaisePayQueryScreen';
import { MyPayQueriesScreen } from './MyPayQueriesScreen';
import { PayQueryDetailScreen } from './PayQueryDetailScreen';

export const payrollPlugin: MobilePlugin = {
  name: 'payroll',
  enabled: true,
  profileQuickCard: PayrollProfileCard,
  rootOverlay: PayrollNotificationOverlay,
  onAttendanceEvent: () => {
    emitPayrollDataChanged();
  },
  screens: [
    { name: 'RaisePayQuery', component: RaisePayQueryScreen },
    { name: 'MyPayQueries', component: MyPayQueriesScreen },
    { name: 'PayQueryDetail', component: PayQueryDetailScreen },
  ],
  buttons: [
    {
      id: 'raise-pay-query',
      title: 'Raise Pay Query',
      subtitle: 'Report missing shift, wrong hours, rate or overtime',
      iconName: 'cash-multiple',
      screenName: 'RaisePayQuery',
    },
    {
      id: 'my-pay-queries',
      title: 'My Pay Queries',
      subtitle: 'View your submitted pay queries & replies',
      iconName: 'message-text-outline',
      screenName: 'MyPayQueries',
    },
  ],
};
