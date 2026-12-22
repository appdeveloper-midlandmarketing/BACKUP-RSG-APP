# SOS 3-Second Volume Hold Shortcut Plugin (`sos-power-shortcut`)

Isolated mobile plugin that lets guards trigger an SOS emergency alert by holding **Volume Up** or **Volume Down** continuously for **3 seconds** on Android (or via deep link / Apple Shortcuts on iOS).

## Enable / Disable
- **Global plugin toggle**: Set `enabled: true | false` in `src/plugins/plugin.list.ts` (or remove the folder and its entry in `plugin.list.ts` to uninstall cleanly).
- **Per-device toggle**: Open **More → SOS Shortcut (Hold Volume 3s)** inside the mobile app and toggle **Enable 3s Volume Hold SOS**.

## Required Android OS Permissions
1. **Location (Foreground & Background / All the time)** — attaches GPS coordinates to SOS alerts.
2. **Notifications** (Android 13+).
3. **Volume Hold Service (Accessibility)** — `SosVolumeHoldAccessibilityService` listens for a 3-second continuous hold of `KEYCODE_VOLUME_UP` or `KEYCODE_VOLUME_DOWN` (short presses still adjust volume normally). Enable in **Settings → Accessibility → Downloaded apps → RSG GAURD**.
4. **Display Over Other Apps (`SYSTEM_ALERT_WINDOW`)** — allows the SOS countdown modal to pop up over the lock/home screen.
5. **Battery Unrestricted** — prevents the OS from killing the service when the screen is off.

## Build & Testing
- Native Android changes (`SosVolumeHoldAccessibilityService.kt`, `SosPowerShortcutModule.kt`, `AndroidManifest.xml`) require rebuilding the Android APK (`npm run build:apk:local` or `npm run build:apk:eas`).
- JS/TS-only updates can be tested live via Metro or `npm run update:ota` without restarting the backend or Cloudflare tunnels.
- In-app test: tap **Test SOS Shortcut (3s Countdown)** on the settings screen to verify the 3-second safety countdown and cancellation/send flow.
