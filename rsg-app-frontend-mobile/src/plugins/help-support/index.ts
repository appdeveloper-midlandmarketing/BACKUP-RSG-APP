import type { MobilePlugin } from '../types';
import { HelpSupportScreen } from './HelpSupportScreen';

export const helpSupportPlugin: MobilePlugin = {
  name: 'help-support',
  enabled: true,
  screens: [
    {
      name: 'HelpSupport',
      component: HelpSupportScreen,
    },
  ],
  buttons: [
    {
      id: 'help-support-btn',
      title: 'Help & Support',
      subtitle: 'Unlock check-in / check-out or contact support',
      iconName: 'lifebuoy',
      screenName: 'HelpSupport',
    },
  ],
};

export default helpSupportPlugin;
