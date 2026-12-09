import React from 'react';

export interface WebPluginSubNavItem {
  to: string;
  label: string;
  icon?: React.ReactNode;
}

export interface WebPluginNavItem {
  key: string;
  to: string;
  label: string;
  icon?: React.ReactNode;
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
