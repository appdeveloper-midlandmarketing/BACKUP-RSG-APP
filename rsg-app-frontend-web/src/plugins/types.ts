import React from 'react';

export type NavRole = 'admin' | 'manager' | 'employee';

export interface WebPluginSubNavItem {
  to: string;
  label: string;
  icon?: React.ReactNode;
  roles?: NavRole[];
}

export interface WebPluginNavItem {
  key: string;
  to: string;
  label: string;
  icon?: React.ReactNode;
  /** Optional sidebar group key (e.g. 'clients', 'employees', 'shifts', 'payroll'). Unknown groups fall back to top level. */
  group?: string;
  /** Optional list of roles allowed to see this menu item. Omit to allow all portal roles. */
  roles?: NavRole[];
  children?: WebPluginSubNavItem[];
}

export interface WebPluginRoute {
  path: string;
  element: React.ReactNode;
}

export interface WebPlugin {
  name: string;
  enabled: boolean;
  navItem?: WebPluginNavItem;
  routes?: WebPluginRoute[];
  dashboardWidget?: React.ReactNode;
}
