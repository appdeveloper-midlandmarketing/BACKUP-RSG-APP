export type ShortcutTriggerSource =
  | 'volume_hold_native'
  | 'power_button_native'
  | 'screen_toggle_fallback'
  | 'deep_link'
  | 'manual_test';

export interface SosShortcutSettings {
  enabled: boolean;
  holdDurationMs: number;
  pressCountThreshold: number;
  windowMs: number;
  countdownSeconds: number;
  vibrateOnTrigger: boolean;
}

export const DEFAULT_SOS_SHORTCUT_SETTINGS: SosShortcutSettings = {
  enabled: false,
  holdDurationMs: 3000,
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
  androidAccessibility: PermissionState | 'not_applicable';
  androidOverlay: PermissionState | 'not_applicable';
  androidBatteryUnrestricted: PermissionState | 'not_applicable';
  nativeModuleAvailable: boolean;
}
