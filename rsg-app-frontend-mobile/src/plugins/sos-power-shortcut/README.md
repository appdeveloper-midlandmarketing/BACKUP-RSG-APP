# SOS 3x Power Button Shortcut Plugin (`sos-power-shortcut`)

Isolated mobile plugin that lets guards enable or disable a quick SOS emergency shortcut on their device.

## Enable / Disable
- **Global plugin toggle**: Set `enabled: true | false` in `src/plugins/plugin.list.ts` (or remove the folder and its entry in `plugin.list.ts` to uninstall cleanly).
- **Per-device toggle**: Open **More → 3x Power SOS Shortcut** inside the mobile app and toggle **Enable SOS Shortcut**.

## Permissions (Android & iPhone / iOS)
- **Android**: Foreground Location (`ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION`), Background Location (`ACCESS_BACKGROUND_LOCATION`), Foreground Service (`FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE`), `WAKE_LOCK`, `VIBRATE`, and `POST_NOTIFICATIONS` (Android 13+).
- **iPhone (iOS)**: `NSLocationWhenInUseUsageDescription`, `NSLocationAlwaysAndWhenInUseUsageDescription`, and URL scheme `rsgguard://sos-shortcut`.

## Platform Behavior & Testing
1. **Android**:
   - In a prebuilt / EAS dev build with native module `SosPowerShortcutModule`, pressing the Power button 3 times within 2.5s triggers SOS even when the screen is off.
   - In Expo Go, rapid 3x screen lock/unlock transitions while the app is open trigger the shortcut.
2. **iPhone (iOS)**:
   - iOS reserves the physical Side/Power button for Apple Pay and built-in Emergency SOS.
   - Rapid 3x lock/unlock transitions while the app is open trigger SOS, and guards can bind **Back Tap (Triple Tap)** or **Action Button** via Apple Shortcuts to `rsgguard://sos-shortcut`.
3. **In-App Test**:
   - Enable the toggle in **More → 3x Power SOS Shortcut**, grant permissions, and tap **Test SOS Shortcut (3s Countdown)** to verify the 3-second safety countdown and cancellation/send flow.
