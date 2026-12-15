import { Linking, Platform } from 'react-native';
import * as Location from 'expo-location';

export type MockCheckReason =
  | 'ok'
  | 'mocked'
  | 'teleport'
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

// Teleportation thresholds: > 1 km jump within 5 minutes at > 100 m/s (360 km/h)
const MIN_TELEPORT_DISTANCE_M = 1000;
const MAX_TELEPORT_WINDOW_S = 300;
const MAX_PLAUSIBLE_SPEED_MPS = 100;

interface CoordBaseline {
  latitude: number;
  longitude: number;
  timestampMs: number;
}

let lastBaseline: CoordBaseline | null = null;

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dPhi = toRad(lat2 - lat1);
  const dLambda = toRad(lon2 - lon1);
  const a =
    Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) * Math.sin(dLambda / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function evaluatePosition(
  position: Location.LocationObject,
  ignoreTeleport: boolean
): { isBlocked: boolean; reason: 'ok' | 'mocked' | 'teleport' } {
  if (position.mocked === true) {
    return { isBlocked: true, reason: 'mocked' };
  }

  const { latitude, longitude } = position.coords;
  const ts = position.timestamp || Date.now();

  if (!ignoreTeleport && lastBaseline) {
    const dtSeconds = (ts - lastBaseline.timestampMs) / 1000;
    if (dtSeconds > 0 && dtSeconds <= MAX_TELEPORT_WINDOW_S) {
      const dist = haversineMeters(
        lastBaseline.latitude,
        lastBaseline.longitude,
        latitude,
        longitude
      );
      const speedMps = dist / dtSeconds;
      if (dist > MIN_TELEPORT_DISTANCE_M && speedMps > MAX_PLAUSIBLE_SPEED_MPS) {
        return { isBlocked: true, reason: 'teleport' };
      }
    }
  }

  lastBaseline = { latitude, longitude, timestampMs: ts };
  return { isBlocked: false, reason: 'ok' };
}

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
   * Reset the coordinate jump baseline (used when user manually retries after disabling mock GPS).
   */
  resetBaseline: (): void => {
    lastBaseline = null;
  },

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
   * Fast check using only cached/last-known GPS position (safe for frequent foreground polling).
   */
  checkLastKnownMockLocation: async (): Promise<MockLocationCheckResult> => {
    try {
      const servicesEnabled = await Location.hasServicesEnabledAsync();
      if (!servicesEnabled) {
        return { isMocked: false, checked: false, reason: 'services_disabled' };
      }

      const granted = await gpsSecurityService.hasLocationPermission();
      if (!granted) {
        return { isMocked: false, checked: false, reason: 'permission_denied' };
      }

      const lastKnown = await Location.getLastKnownPositionAsync().catch(() => null);
      if (!lastKnown) {
        return { isMocked: false, checked: false, reason: 'unavailable' };
      }

      const verdict = evaluatePosition(lastKnown, false);
      return {
        isMocked: verdict.isBlocked,
        checked: true,
        reason: verdict.reason,
      };
    } catch {
      return { isMocked: false, checked: false, reason: 'unavailable' };
    }
  },

  /**
   * Inspect device GPS readings to detect mock location providers, GPS emulators, or sudden GPS jumps.
   */
  checkMockLocation: async (options?: {
    ignoreTeleport?: boolean;
  }): Promise<MockLocationCheckResult> => {
    const ignoreTeleport = Boolean(options?.ignoreTeleport);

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
      if (lastKnown) {
        const fastVerdict = evaluatePosition(lastKnown, ignoreTeleport);
        if (fastVerdict.isBlocked) {
          return { isMocked: true, checked: true, reason: fastVerdict.reason };
        }
      }

      // Fresh GPS fix using BestForNavigation so Android queries the GPS provider directly
      let position = await withTimeout(
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.BestForNavigation }),
        POSITION_TIMEOUT_MS
      );

      if (!position) {
        position = await withTimeout(
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
          FALLBACK_TIMEOUT_MS
        );
      }

      if (!position) {
        if (lastKnown) {
          const fallbackVerdict = evaluatePosition(lastKnown, ignoreTeleport);
          return {
            isMocked: fallbackVerdict.isBlocked,
            checked: true,
            reason: fallbackVerdict.reason,
          };
        }
        return { isMocked: false, checked: false, reason: 'unavailable' };
      }

      const verdict = evaluatePosition(position, ignoreTeleport);
      return {
        isMocked: verdict.isBlocked,
        checked: true,
        reason: verdict.reason,
      };
    } catch {
      return { isMocked: false, checked: false, reason: 'unavailable' };
    }
  },

  /**
   * Subscribe to continuous high-accuracy foreground GPS updates to detect mock GPS enabled mid-session.
   */
  subscribeMockLocation: async (
    onStatus: (isBlocked: boolean, reason: 'ok' | 'mocked' | 'teleport') => void
  ): Promise<(() => void) | null> => {
    try {
      const granted = await gpsSecurityService.hasLocationPermission();
      if (!granted) return null;

      const servicesEnabled = await Location.hasServicesEnabledAsync();
      if (!servicesEnabled) return null;

      const subscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.BestForNavigation,
          timeInterval: 2000,
          distanceInterval: 0,
        },
        (position) => {
          const verdict = evaluatePosition(position, false);
          onStatus(verdict.isBlocked, verdict.reason);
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
