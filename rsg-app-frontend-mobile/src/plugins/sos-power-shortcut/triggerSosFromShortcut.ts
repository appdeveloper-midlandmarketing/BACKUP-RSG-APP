import * as Location from 'expo-location';
import { apiFetch } from '../../api/client';
import { generateRequestId } from '../../utils/uuid';
import { ShortcutTriggerSource } from './types';

export const SOS_SHORTCUT_DEEP_LINK = 'rsgguard://sos-shortcut';

export interface SosTriggerResult {
  success: boolean;
  requestId: string;
  alertId?: string;
  errorMessage?: string;
}

const SOURCE_LABELS: Record<ShortcutTriggerSource, string> = {
  volume_hold_native: 'Triggered via 3-second Volume button hold SOS shortcut',
  power_button_native: 'Triggered via hardware button SOS shortcut',
  screen_toggle_fallback: 'Triggered via rapid screen lock/unlock shortcut',
  deep_link: 'Triggered via device SOS shortcut link',
  manual_test: 'Triggered via SOS Shortcut test action',
};

export async function triggerSosFromShortcut(
  source: ShortcutTriggerSource
): Promise<SosTriggerResult> {
  const requestId = generateRequestId();
  const deviceTime = new Date().toISOString();

  let lat = 0;
  let lng = 0;
  let accuracy_m: number | null = null;
  let gpsNote = '';

  try {
    let position: Location.LocationObject | null = null;
    try {
      position = await Promise.race([
        Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
      ]);
    } catch {
      position = null;
    }

    if (!position) {
      try {
        position = await Location.getLastKnownPositionAsync();
        if (position) {
          gpsNote = ' (last known GPS)';
        }
      } catch {
        position = null;
      }
    }

    if (position?.coords) {
      lat = position.coords.latitude;
      lng = position.coords.longitude;
      accuracy_m = position.coords.accuracy ?? null;
    } else {
      gpsNote = ' (GPS unavailable at trigger time)';
    }
  } catch {
    gpsNote = ' (GPS unavailable at trigger time)';
  }

  try {
    const res = await apiFetch<{ alert?: { id?: string }; message?: string }>(
      '/sos',
      {
        method: 'POST',
        body: {
          lat,
          lng,
          accuracy_m,
          device_time: deviceTime,
          note: `${SOURCE_LABELS[source]}${gpsNote}`,
          request_id: requestId,
        },
      }
    );

    return {
      success: true,
      requestId,
      alertId: res?.alert?.id,
    };
  } catch (err: any) {
    return {
      success: false,
      requestId,
      errorMessage:
        err?.message || 'Unable to reach control room. Please call emergency services.',
    };
  }
}
