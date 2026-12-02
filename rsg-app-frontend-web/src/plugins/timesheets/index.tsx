import React from 'react';
import { FileSpreadsheet } from 'lucide-react';
import type { WebPlugin } from '../types';
import { TimesheetsPage } from './pages/TimesheetsPage';

export const timesheetsPlugin: WebPlugin = {
  name: 'timesheets',
  enabled: true,
  navItem: {
    key: 'timesheets',
    to: '/timesheets',
    label: 'Timesheets',
    icon: <FileSpreadsheet size={20} />,
  },
  routes: [
    {
      path: 'timesheets',
      element: <TimesheetsPage />,
    },
  ],
};

export default timesheetsPlugin;
export type * from './types';
export * from './api';
