import { Linking, PermissionsAndroid, Platform } from 'react-native';
import * as Location from 'expo-location';
import {
  canDrawOverlaysNative,
  isAccessibilityServiceEnabled,
  isIgnoringBatteryOptimizationsNative,
  isNativeModuleAvailable,
  openAccessibilitySettingsNative,
  openBatteryOptimizationSettingsNative,
  openOverlaySettingsNative,
} from './nativeBridge';
import { PermissionState, PermissionStatusSummary } from './types';

function mapExpoStatus(status: Location.PermissionStatus): PermissionState {
  if (status === Location.PermissionStatus.GRANTED) return 'granted';
  if (status === Location.PermissionStatus.DENIED) return 'denied';
  return 'undetermined';
}

export async function getPermissionSummary(): Promise<PermissionStatusSummary> {
  const platform: PermissionStatusSummary['platform'] =
    Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';

  let locationForeground: PermissionState = 'undetermined';
  let locationBackground: PermissionState = 'undetermined';
  let androidNotifications: PermissionStatusSummary['androidNotifications'] =
    Platform.OS === 'android' ? 'undetermined' : 'not_applicable';
  let androidAccessibility: PermissionStatusSummary['androidAccessibility'] =
    Platform.OS === 'android' ? 'undetermined' : 'not_applicable';
  let androidOverlay: PermissionStatusSummary['androidOverlay'] =
    Platform.OS === 'android' ? 'undetermined' : 'not_applicable';
  let androidBatteryUnrestricted: PermissionStatusSummary['androidBatteryUnrestricted'] =
    Platform.OS === 'android' ? 'undetermined' : 'not_applicable';

  try {
    const fg = await Location.getForegroundPermissionsAsync();
    locationForeground = mapExpoStatus(fg.status);
  } catch {
    locationForeground = 'undetermined';
  }

  try {
    const bg = await Location.getBackgroundPermissionsAsync();
    locationBackground = mapExpoStatus(bg.status);
  } catch {
    locationBackground = 'undetermined';
  }

  if (Platform.OS === 'android') {
    const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : 0;
    if (apiLevel >= 33) {
      try {
        const hasNotif = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
        );
        androidNotifications = hasNotif ? 'granted' : 'undetermined';
      } catch {
        androidNotifications = 'undetermined';
      }
    } else {
      androidNotifications = 'granted';
    }

    const [a11y, overlay, battery] = await Promise.all([
      isAccessibilityServiceEnabled(),
      canDrawOverlaysNative(),
      isIgnoringBatteryOptimizationsNative(),
    ]);

    androidAccessibility = a11y ? 'granted' : 'denied';
    androidOverlay = overlay ? 'granted' : 'denied';
    androidBatteryUnrestricted = battery ? 'granted' : 'denied';
  }

  return {
    platform,
    locationForeground,
    locationBackground,
    androidNotifications,
    androidAccessibility,
    androidOverlay,
    androidBatteryUnrestricted,
    nativeModuleAvailable: isNativeModuleAvailable(),
  };
}

export async function requestRequiredPermissions(): Promise<{
  summary: PermissionStatusSummary;
  minimumGranted: boolean;
}> {
  let fgStatus: PermissionState = 'undetermined';
  try {
    const fg = await Location.requestForegroundPermissionsAsync();
    fgStatus = mapExpoStatus(fg.status);
  } catch {
    fgStatus = 'denied';
  }

  if (fgStatus === 'granted') {
    try {
      await Location.requestBackgroundPermissionsAsync();
    } catch {
      // Background permission may require manual selection in OS Settings
    }
  }

  if (Platform.OS === 'android') {
    const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : 0;
    if (apiLevel >= 33) {
      try {
        await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
          {
            title: 'SOS Shortcut Notifications',
            message:
              'RSG Guard needs notification permission for SOS shortcut alerts.',
            buttonPositive: 'Allow',
            buttonNegative: 'Deny',
          }
        );
      } catch {
        // Ignore if user cancels
      }
    }
  }

  const summary = await getPermissionSummary();
  const minimumGranted = summary.locationForeground === 'granted';
  return { summary, minimumGranted };
}

export async function openDeviceSettings(): Promise<void> {
  try {
    await Linking.openSettings();
  } catch {
    // Ignore if unsupported
  }
}

export async function openAccessibilitySettings(): Promise<void> {
  const opened = await openAccessibilitySettingsNative();
  if (!opened) {
    await openDeviceSettings();
  }
}

export async function openOverlaySettings(): Promise<void> {
  const opened = await openOverlaySettingsNative();
  if (!opened) {
    await openDeviceSettings();
  }
}

export async function openBatterySettings(): Promise<void> {
  const opened = await openBatteryOptimizationSettingsNative();
  if (!opened) {
    await openDeviceSettings();
  }
}
