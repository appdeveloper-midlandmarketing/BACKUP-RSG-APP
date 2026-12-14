import * as Location from 'expo-location';
import { Platform } from 'react-native';
import { theme } from '../../theme';
import { api } from '../../services/api';
import { authStorage } from '../../services/storage';
import {
  BACKGROUND_GEOFENCE_TASK,
} from './task';
import {
  BackgroundGeofenceContext,
  backgroundGeofenceStorage,
} from './storage';

let isSyncing = false;

async function ensureBackgroundLocationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const fg = await Location.getForegroundPermissionsAsync();
    if (!fg.granted) {
      const reqFg = await Location.requestForegroundPermissionsAsync();
      if (!reqFg.granted) return false;
    }

    const bg = await Location.getBackgroundPermissionsAsync();
    if (bg.granted) return true;

    const reqBg = await Location.requestBackgroundPermissionsAsync();
    return reqBg.granted;
  } catch {
    return false;
  }
}

export const backgroundGeofenceService = {
  async startTracking(ctx: Omit<BackgroundGeofenceContext, 'consecutiveOutsideCount'>): Promise<boolean> {
    if (Platform.OS === 'web') return false;

    const hasPermission = await ensureBackgroundLocationPermission();
    if (!hasPermission) {
      return false;
    }

    await backgroundGeofenceStorage.saveContext({
      ...ctx,
      consecutiveOutsideCount: 0,
    });

    const alreadyStarted = await Location.hasStartedLocationUpdatesAsync(
      BACKGROUND_GEOFENCE_TASK
    ).catch(() => false);

    if (alreadyStarted) {
      return true;
    }

    await Location.startLocationUpdatesAsync(BACKGROUND_GEOFENCE_TASK, {
      accuracy: Location.Accuracy.Balanced,
      timeInterval: 30_000,
      distanceInterval: 20,
      deferredUpdatesInterval: 30_000,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: 'RSG Shift Geofence Active',
        notificationBody: `Monitoring ${ctx.branchName} boundary (${ctx.radiusMeters}m). Leaving site will auto check out.`,
        notificationColor: theme.colors.primary,
      },
    });

    return true;
  },

  async stopTracking(): Promise<void> {
    await backgroundGeofenceStorage.clearContext();
    if (Platform.OS === 'web') return;
    try {
      const started = await Location.hasStartedLocationUpdatesAsync(
        BACKGROUND_GEOFENCE_TASK
      );
      if (started) {
        await Location.stopLocationUpdatesAsync(BACKGROUND_GEOFENCE_TASK);
      }
    } catch {
      // Ignore if not running
    }
  },

  /**
   * Synchronizes background geofence tracking with the user's current shift state.
   * Starts tracking if checked in with valid branch coordinates; stops it otherwise.
   */
  async syncWithActiveAttendance(): Promise<void> {
    if (Platform.OS === 'web' || isSyncing) return;
    isSyncing = true;
    try {
      const user = await authStorage.getUser();
      if (!user?.id) {
        await this.stopTracking();
        return;
      }

      const active = await api.getCurrentAttendance();
      if (!active || active.status !== 'checked_in' || active.check_out_at) {
        await this.stopTracking();
        return;
      }

      const branch = active.shift?.branch || user.branch;
      const branchLat = Number(branch?.lat);
      const branchLng = Number(branch?.lng);
      const radiusMeters = Number(branch?.radius_m) || 150;
      const shiftId = active.shift_id || active.shift?.id;

      if (
        !shiftId ||
        !Number.isFinite(branchLat) ||
        !Number.isFinite(branchLng) ||
        (branchLat === 0 && branchLng === 0)
      ) {
        return;
      }

      await this.startTracking({
        userId: user.id,
        shiftId,
        branchId: branch?.id || '',
        branchName: branch?.name || 'Branch',
        branchLat,
        branchLng,
        radiusMeters,
      });
    } catch {
      // Keep existing tracking state if offline or transient API failure
    } finally {
      isSyncing = false;
    }
  },
};
