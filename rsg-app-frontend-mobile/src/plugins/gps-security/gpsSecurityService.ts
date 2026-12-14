import { Linking, Platform } from 'react-native';
import * as Location from 'expo-location';

export type MockCheckReason =
  | 'ok'
  | 'mocked'
  | 'services_disabled'
  | 'permission_denied'
  | 'unavailable';

export interface MockLocationCheckResult {
  isMocked: boolean;
  checked: boolean;
  reason: MockCheckReason;
}

const POSITION_TIMEOUT_MS = 6000;
const FALLBACK_TIMEOUT_MS = 4000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise<T | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(null);
      });
  });
}

export const gpsSecurityService = {
  /**
   * Check whether foreground location permission is currently granted.
   */
  hasLocationPermission: async (): Promise<boolean> => {
    try {
      const perm = await Location.getForegroundPermissionsAsync();
      return perm.granted;
    } catch {
      return false;
    }
  },

  /**
   * Request foreground location permission if not yet granted.
   */
  requestLocationPermission: async (): Promise<boolean> => {
    try {
      const current = await Location.getForegroundPermissionsAsync();
      if (current.granted) return true;
      if (!current.canAskAgain) return false;
      const requested = await Location.requestForegroundPermissionsAsync();
      return requested.granted;
    } catch {
      return false;
    }
  },

  /**
   * Inspect device GPS readings to detect mock location providers or GPS emulators.
   */
  checkMockLocation: async (): Promise<MockLocationCheckResult> => {
    try {
      const servicesEnabled = await Location.hasServicesEnabledAsync();
      if (!servicesEnabled) {
        return { isMocked: false, checked: false, reason: 'services_disabled' };
      }

      const granted = await gpsSecurityService.hasLocationPermission();
      if (!granted) {
        return { isMocked: false, checked: false, reason: 'permission_denied' };
      }

      // Fast check on last known position first
      const lastKnown = await Location.getLastKnownPositionAsync().catch(() => null);
      if (lastKnown?.mocked === true) {
        return { isMocked: true, checked: true, reason: 'mocked' };
      }

      // Fresh position check (High accuracy, then Balanced fallback)
      let position = await withTimeout(
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
        POSITION_TIMEOUT_MS
      );

      if (!position) {
        position = await withTimeout(
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
          FALLBACK_TIMEOUT_MS
        );
      }

      if (!position) {
        if (lastKnown) {
          return {
            isMocked: Boolean(lastKnown.mocked),
            checked: true,
            reason: lastKnown.mocked ? 'mocked' : 'ok',
          };
        }
        return { isMocked: false, checked: false, reason: 'unavailable' };
      }

      const isMocked = Boolean(position.mocked);
      return {
        isMocked,
        checked: true,
        reason: isMocked ? 'mocked' : 'ok',
      };
    } catch {
      return { isMocked: false, checked: false, reason: 'unavailable' };
    }
  },

  /**
   * Subscribe to continuous foreground GPS updates to detect mock GPS enabled mid-session.
   */
  subscribeMockLocation: async (
    onStatus: (isMocked: boolean) => void
  ): Promise<(() => void) | null> => {
    try {
      const granted = await gpsSecurityService.hasLocationPermission();
      if (!granted) return null;

      const servicesEnabled = await Location.hasServicesEnabledAsync();
      if (!servicesEnabled) return null;

      const subscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.High,
          timeInterval: 3000,
          distanceInterval: 0,
        },
        (position) => {
          onStatus(Boolean(position.mocked));
        }
      );

      return () => {
        try {
          subscription.remove();
        } catch {
          // Ignore cleanup errors
        }
      };
    } catch {
      return null;
    }
  },

  /**
   * Navigate the user to Developer Options (where Mock Location app is configured on Android),
   * falling back to Location Settings or App Settings if unavailable.
   */
  openMockLocationSettings: async (): Promise<void> => {
    if (Platform.OS === 'android') {
      try {
        await Linking.sendIntent('android.settings.APPLICATION_DEVELOPMENT_SETTINGS');
        return;
      } catch {
        // Developer options may be hidden or blocked by OEM; try Location Settings next
      }

      try {
        await Linking.sendIntent('android.settings.LOCATION_SOURCE_SETTINGS');
        return;
      } catch {
        // Fall through to app settings
      }
    }

    try {
      await Linking.openSettings();
    } catch {
      // Ignore if settings cannot be opened
    }
  },

  /**
   * Navigate the user to device Location Settings (Android) or App Settings (iOS).
   */
  openLocationSettings: async (): Promise<void> => {
    if (Platform.OS === 'android') {
      try {
        await Linking.sendIntent('android.settings.LOCATION_SOURCE_SETTINGS');
        return;
      } catch {
        // Fall through to app settings
      }
    }

    try {
      await Linking.openSettings();
    } catch {
      // Ignore if settings cannot be opened
    }
  },
};
