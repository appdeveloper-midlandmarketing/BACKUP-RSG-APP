import type { MobilePlugin } from '../types';
import { PayrollProfileCard } from './PayrollProfileCard';
import { PayrollNotificationOverlay } from './PayrollNotificationOverlay';
import { emitPayrollDataChanged } from './navigationBridge';
import { MyPayScreen } from './MyPayScreen';
import { PayDayDetailScreen } from './PayDayDetailScreen';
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
    { name: 'MyPay', component: MyPayScreen },
    { name: 'PayDayDetail', component: PayDayDetailScreen },
    { name: 'RaisePayQuery', component: RaisePayQueryScreen },
    { name: 'MyPayQueries', component: MyPayQueriesScreen },
    { name: 'PayQueryDetail', component: PayQueryDetailScreen },
  ],
  buttons: [
    {
      id: 'my-pay',
      title: 'My Pay',
      subtitle: 'Check your live pay, weekly pay & queries',
      iconName: 'cash-multiple',
      screenName: 'MyPay',
    },
  ],
};
