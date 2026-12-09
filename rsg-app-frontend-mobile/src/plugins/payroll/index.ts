import type { MobilePlugin } from '../types';
import { PayrollHomeCard } from './PayrollHomeCard';
import { PayrollNotificationOverlay } from './PayrollNotificationOverlay';
import { MyPayScreen } from './MyPayScreen';
import { PayDayDetailScreen } from './PayDayDetailScreen';
import { RaisePayQueryScreen } from './RaisePayQueryScreen';
import { MyPayQueriesScreen } from './MyPayQueriesScreen';
import { PayQueryDetailScreen } from './PayQueryDetailScreen';

export const payrollPlugin: MobilePlugin = {
  name: 'payroll',
  enabled: true,
  homeWidget: PayrollHomeCard,
  homeSpot: 'bottom',
  homeOrder: 40,
  rootOverlay: PayrollNotificationOverlay,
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
      subtitle: 'Check your weekly pay & queries',
      iconName: 'cash-multiple',
      screenName: 'MyPay',
    },
  ],
};
