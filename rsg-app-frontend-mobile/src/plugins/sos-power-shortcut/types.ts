export type ShortcutTriggerSource =
  | 'power_button_native'
  | 'screen_toggle_fallback'
  | 'deep_link'
  | 'manual_test';

export interface SosShortcutSettings {
  enabled: boolean;
  pressCountThreshold: number;
  windowMs: number;
  countdownSeconds: number;
  vibrateOnTrigger: boolean;
}

export const DEFAULT_SOS_SHORTCUT_SETTINGS: SosShortcutSettings = {
  enabled: false,
  pressCountThreshold: 3,
  windowMs: 2500,
  countdownSeconds: 3,
  vibrateOnTrigger: true,
};

export type PermissionState = 'granted' | 'denied' | 'undetermined';

export interface PermissionStatusSummary {
  platform: 'ios' | 'android' | 'web';
  locationForeground: PermissionState;
  locationBackground: PermissionState;
  androidNotifications: PermissionState | 'not_applicable';
  nativeModuleAvailable: boolean;
}
