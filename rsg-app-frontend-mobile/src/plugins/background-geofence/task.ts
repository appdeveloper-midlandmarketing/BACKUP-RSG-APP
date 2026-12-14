import * as TaskManager from 'expo-task-manager';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from '../../services/api';
import { authStorage } from '../../services/storage';
import { generateRequestId } from '../../utils/uuid';
import { backgroundGeofenceStorage } from './storage';

export const BACKGROUND_GEOFENCE_TASK = 'RSG_BACKGROUND_GEOFENCE_TRACKING';

const MAX_ACCEPTABLE_ACCURACY_METERS = 100;
const CONSECUTIVE_OUTSIDE_THRESHOLD = 2;
const IMMEDIATE_EXIT_BUFFER_METERS = 50;

function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

async function stopLocationUpdatesSafe(): Promise<void> {
  try {
    const started = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_GEOFENCE_TASK);
    if (started) {
      await Location.stopLocationUpdatesAsync(BACKGROUND_GEOFENCE_TASK);
    }
  } catch {
    // Ignore errors when stopping already-stopped task
  }
}

async function sendAutoCheckoutNotification(
  branchName: string,
  distanceMeters: number,
  radiusMeters: number
): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Auto Checked Out',
        body: `You left ${branchName || 'the site'} geofence (${Math.round(distanceMeters)}m away, limit ${radiusMeters}m) and were automatically checked out.`,
        sound: true,
        data: { targetScreen: 'Home', reason: 'geofence_exit_auto_checkout' },
      },
      trigger: null,
    });
  } catch {
    // Ignore notification delivery errors in background
  }
}

let isProcessingTask = false;

// Must be defined at top-level module scope so OS wakeups after app kill execute it.
if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(BACKGROUND_GEOFENCE_TASK)) {
  TaskManager.defineTask(BACKGROUND_GEOFENCE_TASK, async ({ data, error }) => {
    if (error || !data || isProcessingTask) return;

    const { locations } = data as { locations?: Location.LocationObject[] };
    if (!locations || locations.length === 0) return;

    isProcessingTask = true;
    try {
      const ctx = await backgroundGeofenceStorage.getContext();
      if (!ctx || ctx.autoCheckedOutAt) {
        await stopLocationUpdatesSafe();
        return;
      }

      const latest = locations[locations.length - 1];
      const accuracy = latest.coords.accuracy ?? 999;

      // Skip low-accuracy fixes to avoid false geofence exits from cell-tower jumps
      if (accuracy > MAX_ACCEPTABLE_ACCURACY_METERS) {
        return;
      }

      const distance = haversineDistanceMeters(
        latest.coords.latitude,
        latest.coords.longitude,
        ctx.branchLat,
        ctx.branchLng
      );

      if (distance <= ctx.radiusMeters) {
        if (ctx.consecutiveOutsideCount !== 0) {
          await backgroundGeofenceStorage.saveContext({
            ...ctx,
            consecutiveOutsideCount: 0,
          });
        }
        return;
      }

      const nextCount = (ctx.consecutiveOutsideCount || 0) + 1;
      const isFarOutside = distance > ctx.radiusMeters + IMMEDIATE_EXIT_BUFFER_METERS;

      if (nextCount < CONSECUTIVE_OUTSIDE_THRESHOLD && !isFarOutside) {
        await backgroundGeofenceStorage.saveContext({
          ...ctx,
          consecutiveOutsideCount: nextCount,
        });
        return;
      }

      // Check local break state first so guards on an approved break are not auto-checked out
      const localBreak = await authStorage.getBreakState();
      if (localBreak && localBreak.startMs !== null) {
        return;
      }

      // Verify current attendance on server when reachable
      try {
        const current = await api.getCurrentAttendance();
        if (!current || current.status !== 'checked_in' || current.check_out_at) {
          await backgroundGeofenceStorage.clearContext();
          await stopLocationUpdatesSafe();
          return;
        }
        if (current.is_on_break) {
          return;
        }
      } catch {
        // If offline or server unreachable, proceed with api.checkOut (which queues offline)
      }

      const deviceTime = new Date(latest.timestamp || Date.now()).toISOString();

      await api.checkOut({
        shift_id: ctx.shiftId,
        lat: latest.coords.latitude,
        lng: latest.coords.longitude,
        accuracy_m: Math.round(accuracy),
        device_time: deviceTime,
        method: 'gps',
        request_id: generateRequestId(),
      });

      await authStorage.clearDutyStartTime();
      await backgroundGeofenceStorage.clearContext();
      await stopLocationUpdatesSafe();

      await sendAutoCheckoutNotification(ctx.branchName, distance, ctx.radiusMeters);
    } catch {
      // Do not crash background task on transient errors; next location update will retry
    } finally {
      isProcessingTask = false;
    }
  });
}
