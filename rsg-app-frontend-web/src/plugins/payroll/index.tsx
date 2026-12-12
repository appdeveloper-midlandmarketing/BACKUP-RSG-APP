import React from 'react';
import { Navigate } from 'react-router-dom';
import {
  Building2,
  CalendarRange,
  Clock,
  MessageSquareWarning,
  PoundSterling,
  SlidersHorizontal,
} from 'lucide-react';
import type { WebPlugin } from '../types';
import { DailyPayPage } from './pages/DailyPayPage';
import { RatesAndRulesPage } from './pages/RatesAndRulesPage';
import { PayPeriodsPage } from './pages/PayPeriodsPage';
import { PeriodDetailPage } from './pages/PeriodDetailPage';
import { PayQueriesPage } from './pages/PayQueriesPage';
import { BillingPage } from './pages/BillingPage';
import { PayrollDashboardWidget } from './components/PayrollDashboardWidget';

export const payrollPlugin: WebPlugin = {
  name: 'payroll',
  enabled: true,
  navItem: {
    key: 'payroll',
    to: '/payroll',
    label: 'Payroll',
    icon: <PoundSterling size={20} />,
    group: 'payroll',
    roles: ['admin'],
    children: [
      {
        to: '/payroll/daily-pay',
        label: 'Daily Pay',
        icon: <Clock size={16} />,
      },
      {
        to: '/payroll/periods',
        label: 'Pay Periods',
        icon: <CalendarRange size={16} />,
      },
      {
        to: '/payroll/queries',
        label: 'Pay Queries',
        icon: <MessageSquareWarning size={16} />,
      },
      {
        to: '/payroll/billing',
        label: 'Billing',
        icon: <Building2 size={16} />,
      },
      {
        to: '/payroll/rates-and-rules',
        label: 'Rates and Rules',
        icon: <SlidersHorizontal size={16} />,
      },
    ],
  },
  dashboardWidget: <PayrollDashboardWidget />,
  routes: [
    {
      path: 'payroll',
      element: <Navigate to="/payroll/daily-pay" replace />,
    },
    {
      path: 'payroll/daily-pay',
      element: <DailyPayPage />,
    },
    {
      path: 'payroll/periods',
      element: <PayPeriodsPage />,
    },
    {
      path: 'payroll/periods/:id',
      element: <PeriodDetailPage />,
    },
    {
      path: 'payroll/queries',
      element: <PayQueriesPage />,
    },
    {
      path: 'payroll/billing',
      element: <BillingPage />,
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
