import React from 'react';
import { CalendarOff } from 'lucide-react';
import type { WebPlugin } from '../types';
import { LeavePage } from './pages/LeavePage';

export const leavePlugin: WebPlugin = {
  name: 'leave',
  enabled: true,
  navItem: {
    key: 'leave',
    to: '/leave',
    label: 'Leave',
    icon: <CalendarOff size={16} />,
    group: 'employees',
  },
  routes: [
    {
      path: 'leave',
      element: <LeavePage />,
    },
  ],
};

export default leavePlugin;
export type * from './types';
export * from './api';
