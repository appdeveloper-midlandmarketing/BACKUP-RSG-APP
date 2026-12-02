import React from 'react';
import { HeartPulse } from 'lucide-react';
import type { WebPlugin } from '../types';
import { WelfareChecksPage } from './pages/WelfareChecksPage';

export const welfareCheckPlugin: WebPlugin = {
  name: 'welfare-check',
  enabled: true,
  navItem: {
    key: 'welfare-checks',
    to: '/welfare-checks',
    label: 'Welfare Checks',
    icon: <HeartPulse size={18} />,
  },
  routes: [
    {
      path: '/welfare-checks',
      element: <WelfareChecksPage />,
    },
  ],
};

export * from './api';
export * from './pages/WelfareChecksPage';
export * from './components/AttendanceWelfareRow';
export * from './components/ResolveAlertModal';
