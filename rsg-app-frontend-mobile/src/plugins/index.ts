import { plugins } from './plugin.list';
import type {
  MobilePlugin,
  MobilePluginScreen,
  MobilePluginTab,
  MobilePluginButton,
} from './types';

export { plugins } from './plugin.list';
export type * from './types';

/**
 * Returns all currently enabled mobile plugins.
 */
export const getEnabledMobilePlugins = (): MobilePlugin[] => {
  return plugins.filter((p) => p.enabled);
};

/**
 * Collects stack screens from all enabled plugins.
 */
export const getPluginScreens = (): MobilePluginScreen[] => {
  const screens: MobilePluginScreen[] = [];
  for (const plugin of getEnabledMobilePlugins()) {
    if (plugin.screens) {
      screens.push(...plugin.screens);
    }
  }
  return screens;
};

/**
 * Collects tab screens from all enabled plugins.
 */
export const getPluginTabs = (): MobilePluginTab[] => {
  const tabs: MobilePluginTab[] = [];
  for (const plugin of getEnabledMobilePlugins()) {
    if (plugin.tabs) {
      tabs.push(...plugin.tabs);
    }
  }
  return tabs;
};

/**
 * Collects quick action / buttons from all enabled plugins.
 */
export const getPluginButtons = (): MobilePluginButton[] => {
  const buttons: MobilePluginButton[] = [];
  for (const plugin of getEnabledMobilePlugins()) {
    if (plugin.buttons) {
      buttons.push(...plugin.buttons);
    }
  }
  return buttons;
};

/**
 * Collects home screen widget components from all enabled plugins,
 * ordered by their designated fixed home spot:
 * - 'top' (SOS spot, right under the check-in area)
 * - 'middle' (Welfare Check spot)
 * - 'bottom' (Incident Reporting card lower down)
 *
 * If two plugins ask for the same spot, both are shown one after the other.
 * A plugin never replaces or hides another plugin's spot.
 */
export const getPluginHomeWidgets = (): React.ComponentType<any>[] => {
  const spotRank: Record<string, number> = {
    top: 10,
    middle: 20,
    bottom: 30,
  };

  const enabled = getEnabledMobilePlugins().filter((p) => Boolean(p.homeWidget));

  // Sort by spot/order; stable sort preserves registration order for ties
  const sorted = [...enabled].sort((a, b) => {
    const rankA =
      typeof a.homeSpot === 'number'
        ? a.homeSpot
        : a.homeSpot && spotRank[a.homeSpot] !== undefined
        ? spotRank[a.homeSpot]
        : a.homeOrder ?? 50;

    const rankB =
      typeof b.homeSpot === 'number'
        ? b.homeSpot
        : b.homeSpot && spotRank[b.homeSpot] !== undefined
        ? spotRank[b.homeSpot]
        : b.homeOrder ?? 50;

    return rankA - rankB;
  });

  return sorted.map((p) => p.homeWidget!);
};

/**
 * Collects profile quick-grid card components from all enabled plugins.
 */
export const getPluginProfileCards = (): React.ComponentType<any>[] => {
  const cards: React.ComponentType<any>[] = [];
  for (const plugin of getEnabledMobilePlugins()) {
    if (plugin.profileQuickCard) {
      cards.push(plugin.profileQuickCard);
    }
  }
  return cards;
};

/**
 * Collects global root overlay/listener components from all enabled plugins.
 * Mounted once when the user is authenticated.
 */
export const getPluginRootOverlays = (): React.ComponentType<any>[] => {
  const overlays: React.ComponentType<any>[] = [];
  for (const plugin of getEnabledMobilePlugins()) {
    if (plugin.rootOverlay) {
      overlays.push(plugin.rootOverlay);
    }
  }
  return overlays;
};

/**
 * Collects global app-level overlays from all enabled plugins.
 * Mounted at the app root regardless of authentication state.
 */
export const getPluginAppOverlays = (): React.ComponentType<any>[] => {
  const overlays: React.ComponentType<any>[] = [];
  for (const plugin of getEnabledMobilePlugins()) {
    if (plugin.appOverlay) {
      overlays.push(plugin.appOverlay);
    }
  }
  return overlays;
};

/**
 * Notifies all enabled plugins whenever attendance state changes on the device
 * (check-in, break start/end, check-out) without coupling core screens to plugins.
 */
export const notifyMobileAttendanceEvent = (): void => {
  for (const plugin of getEnabledMobilePlugins()) {
    if (plugin.onAttendanceEvent) {
      try {
        plugin.onAttendanceEvent();
      } catch {
        // Isolate plugin listener failures from core attendance flow
      }
    }
  }
};
