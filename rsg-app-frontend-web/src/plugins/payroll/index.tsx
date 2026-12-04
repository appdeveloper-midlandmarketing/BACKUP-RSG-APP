import React from 'react';
import { Navigate } from 'react-router-dom';
import { PoundSterling, SlidersHorizontal } from 'lucide-react';
import type { WebPlugin } from '../types';
import { RatesAndRulesPage } from './pages/RatesAndRulesPage';

export const payrollPlugin: WebPlugin = {
  name: 'payroll',
  enabled: true,
  navItem: {
    key: 'payroll',
    to: '/payroll',
    label: 'Payroll',
    icon: <PoundSterling size={20} />,
    children: [
      {
        to: '/payroll/rates-and-rules',
        label: 'Rates and Rules',
        icon: <SlidersHorizontal size={16} />,
      },
    ],
  },
  routes: [
    {
      path: 'payroll',
      element: <Navigate to="/payroll/rates-and-rules" replace />,
    },
    {
      path: 'payroll/rates-and-rules',
      element: <RatesAndRulesPage />,
    },
  ],
};

export default payrollPlugin;
export type * from './types';
export * from './api';
