import type { MobilePlugin } from '../types';
import { SosPowerShortcutListener } from './SosPowerShortcutListener';
import { SosPowerShortcutScreen } from './SosPowerShortcutScreen';

export const sosPowerShortcutPlugin: MobilePlugin = {
  name: 'sos-power-shortcut',
  enabled: true,
  screens: [
    {
      name: 'SosPowerShortcutScreen',
      component: SosPowerShortcutScreen,
    },
  ],
  buttons: [
    {
      id: 'sos-power-shortcut-btn',
      title: '3x Power SOS Shortcut',
      subtitle: 'Enable/disable hardware & device SOS shortcut',
      iconName: 'power-standby',
      screenName: 'SosPowerShortcutScreen',
    },
  ],
  rootOverlay: SosPowerShortcutListener,
};

export default sosPowerShortcutPlugin;
export * from './types';
export * from './storage';
export * from './permissions';
export * from './nativeBridge';
export * from './triggerSosFromShortcut';
export * from './SosPowerShortcutListener';
export * from './SosPowerShortcutScreen';
