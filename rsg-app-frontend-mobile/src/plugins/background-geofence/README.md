# Background Geofence Auto-Checkout Plugin

Tracks the employee's GPS location even when the app is backgrounded or closed (via `expo-task-manager` and `expo-location` foreground service on Android / background location updates on iOS) during an active checked-in shift, and automatically checks them out if they leave the branch geofence.

## How It Works
1. When an employee is checked in (`onAttendanceEvent` or app startup/foreground), `backgroundGeofenceService.syncWithActiveAttendance()` checks `GET /attendance/current`.
2. If checked in, it stores the shift/branch coordinates and radius in `SecureStore` and starts `Location.startLocationUpdatesAsync` with `RSG_BACKGROUND_GEOFENCE_TRACKING`.
3. When the app is closed or backgrounded, the OS delivers location updates to `task.ts`:
   - Ignores low-accuracy fixes (`> 100m`).
   - Computes Haversine distance against the branch geofence radius.
   - Requires 2 consecutive outside readings (or 1 reading > `radius + 50m`) to avoid false positives from GPS drift.
   - Skips auto-checkout if the employee is currently on break.
   - Calls `POST /attendance/check-out` (with offline queue fallback), clears tracking state, stops background updates, and sends a local push notification.
4. When the employee checks out manually, tracking stops automatically.

## Testing
1. Rebuild the native Android/iOS client (`npx expo run:android` or EAS build) because `expo-task-manager` and `FOREGROUND_SERVICE_LOCATION` are native changes.
2. Check in to a shift and grant **"Allow all the time"** background location permission.
3. Swipe/close the app completely; verify the persistent `"RSG Shift Geofence Active"` notification remains on Android.
4. Move (or mock GPS) outside the branch radius (`radius_m`); after 2 updates (or > `radius_m + 50m`), verify the `"Auto Checked Out"` notification appears and the shift is checked out on the backend.
