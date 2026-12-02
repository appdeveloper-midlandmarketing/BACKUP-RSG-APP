import React from 'react';
import type { WebPlugin } from '../types';
import { SOSNavIconAndBanner } from './components/SOSNavIconAndBanner';
import { SOSPage } from './pages/SOSPage';

export const sosPlugin: WebPlugin = {
  name: 'sos',
  enabled: true,
  navItem: {
    key: 'sos',
    to: '/sos',
    label: 'SOS Alerts',
    icon: <SOSNavIconAndBanner />,
  },
  routes: [
    {
      path: 'sos',
      element: <SOSPage />,
    },
    {
      path: 'sos/:id',
      element: <SOSPage />,
    },
  ],
};

export default sosPlugin;
export type * from './types';
export * from './api';
