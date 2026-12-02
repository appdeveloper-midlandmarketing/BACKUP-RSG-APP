/**
 * Quarantine / Plugin Configuration for Live Blink Check-In Verification.
 *
 * This feature is isolated inside `mobile/src/plugins/livenessCheckIn/`.
 * Set EXPO_PUBLIC_ENABLE_LIVENESS_CHECKIN="false" in `mobile/.env` to disable
 * live camera blink verification and revert to standard GPS-only check-in.
 */
export const LIVENESS_CHECKIN_PLUGIN = {
  id: 'liveness-checkin',
  name: 'Live Blink Check-In Verification',
  enabled: process.env.EXPO_PUBLIC_ENABLE_LIVENESS_CHECKIN !== 'false',
  eyeOpenThreshold: 0.28,
  eyeClosedThreshold: 0.42,
  minOpenFramesBeforeBlink: 3,
  captureQuality: 0.82,
} as const;
