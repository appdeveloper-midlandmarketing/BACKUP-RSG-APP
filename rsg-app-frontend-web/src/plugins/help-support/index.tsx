import React from 'react';
import { LifeBuoy } from 'lucide-react';
import type { WebPlugin } from '../types';
import { HelpSupportPage } from './HelpSupportPage';
import { registerNotificationSource } from '../../features/notifications/registry';
import { helpSupportNotificationSource } from './helpSupportNotificationSource';

registerNotificationSource(helpSupportNotificationSource);

export const helpSupportPlugin: WebPlugin = {
  name: 'help-support',
  enabled: true,
  navItem: {
    key: 'help-support',
    to: '/help-support',
    label: 'Help & Support',
    icon: <LifeBuoy size={20} />,
    roles: ['admin', 'manager'],
  },
  routes: [
    {
      path: 'help-support',
      element: <HelpSupportPage />,
    },
  ],
};

export default helpSupportPlugin;
