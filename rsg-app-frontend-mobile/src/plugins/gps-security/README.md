# GPS Security Plugin (`gps-security`)

Detects GPS emulators and mock location providers on Android (`location.isMock` / `isFromMockProvider` via `expo-location`'s `mocked` flag) and simulated locations on iOS (`isSimulatedBySoftware`).

## Behaviour
- Runs automatically when the app opens (both before and after login) via `appOverlay`, on every foreground resume (`AppState`), and continuously in the foreground via `Location.watchPositionAsync`.
- If a GPS emulator or mock location is detected (`position.mocked === true`), the app is blocked with a non-dismissible full-screen error overlay instructing the user to disable mock locations.
- Provides direct navigation buttons:
  - **Open Developer Settings** (Android `APPLICATION_DEVELOPMENT_SETTINGS`, falling back to Location Settings / App Settings)
  - **Open Location Settings** (Android `LOCATION_SOURCE_SETTINGS`)
  - **I've Turned It Off — Re-check GPS** to re-verify and unlock the app.

## How to Test
1. On an Android device, enable **Developer Options** and install/select a mock GPS app under **Select mock location app**, then start mocking a location.
2. Open **RSG Guard Terminal** (or bring it to the foreground).
3. Verify the blocking screen appears immediately and prevents accessing login or shift screens.
4. Tap **Open Developer Settings**, set **Select mock location app** to **None**, and stop the mock GPS app.
5. Return to the app (or tap **I've Turned It Off — Re-check GPS**) and verify the app unlocks.

## Toggle / Remove
- To disable without deleting: set `enabled: false` in `src/plugins/gps-security/index.ts` or in `src/plugins/plugin.list.ts`.
- To remove: delete `src/plugins/gps-security/` and remove its entry from `src/plugins/plugin.list.ts`.
