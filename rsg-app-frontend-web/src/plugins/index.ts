import React from 'react';
import { plugins } from './plugin.list';
import type { WebPlugin, WebPluginNavItem, WebPluginRoute } from './types';

export { plugins } from './plugin.list';
export type * from './types';

/**
 * Returns all currently enabled web plugins.
 */
export const getEnabledPlugins = (): WebPlugin[] => {
  return plugins.filter((p) => p.enabled);
};

/**
 * Collects sidebar navigation items from all enabled plugins.
 */
export const getPluginNavItems = (): WebPluginNavItem[] => {
  return getEnabledPlugins()
    .filter((p): p is WebPlugin & { navItem: WebPluginNavItem } => Boolean(p.navItem))
    .map((p) => p.navItem);
};

/**
 * Collects page routes from all enabled plugins.
 */
export const getPluginRoutes = (): WebPluginRoute[] => {
  const routes: WebPluginRoute[] = [];
  for (const plugin of getEnabledPlugins()) {
    if (plugin.routes) {
      routes.push(...plugin.routes);
    }
  }
  return routes;
};

/**
 * Collects optional Dashboard widgets/badges from all enabled plugins.
 */
export const getPluginDashboardWidgets = (): Array<{ name: string; element: React.ReactNode }> => {
  return getEnabledPlugins()
    .filter((p): p is WebPlugin & { dashboardWidget: React.ReactNode } => Boolean(p.dashboardWidget))
    .map((p) => ({ name: p.name, element: p.dashboardWidget }));
};
