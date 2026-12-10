import React from 'react';
import { Clock } from 'lucide-react';
import type { WebPlugin } from '../types';
import { PermissionsPage } from './pages/PermissionsPage';

export const permissionsPlugin: WebPlugin = {
  name: 'permissions',
  enabled: true,
  navItem: {
    key: 'permissions',
    to: '/permissions',
    label: 'Permissions',
    icon: <Clock size={16} />,
    group: 'employees',
  },
  routes: [
    {
      path: 'permissions',
      element: <PermissionsPage />,
    },
  ],
};

export default permissionsPlugin;
export type * from './types';
export * from './api';
