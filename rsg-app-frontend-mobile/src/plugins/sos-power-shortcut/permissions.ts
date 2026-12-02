import { Linking, PermissionsAndroid, Platform } from 'react-native';
import * as Location from 'expo-location';
import { isNativeModuleAvailable } from './nativeBridge';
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
  }

  return {
    platform,
    locationForeground,
    locationBackground,
    androidNotifications,
    nativeModuleAvailable: isNativeModuleAvailable(),
  };
}

export async function requestRequiredPermissions(): Promise<{
  summary: PermissionStatusSummary;
  minimumGranted: boolean;
}> {
  // 1. Foreground Location (required on both iOS & Android to attach GPS to SOS)
  let fgStatus: PermissionState = 'undetermined';
  try {
    const fg = await Location.requestForegroundPermissionsAsync();
    fgStatus = mapExpoStatus(fg.status);
  } catch {
    fgStatus = 'denied';
  }

  // 2. Background Location ("Always" on iOS, "Allow all the time" on Android)
  // Needed when SOS is triggered from lock screen / shortcut while app is backgrounded
  if (fgStatus === 'granted') {
    try {
      await Location.requestBackgroundPermissionsAsync();
    } catch {
      // Background permission may require manual selection in OS Settings on iOS/Android
    }
  }

  // 3. Android 13+ Notification permission for the persistent foreground power-button listener
  if (Platform.OS === 'android') {
    const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : 0;
    if (apiLevel >= 33) {
      try {
        await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
          {
            title: 'SOS Shortcut Background Service',
            message:
              'RSG Guard needs notification permission to keep the 3x Power Button SOS listener active.',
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
