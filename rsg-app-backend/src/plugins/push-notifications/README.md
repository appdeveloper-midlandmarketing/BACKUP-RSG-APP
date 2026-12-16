# Push Notifications Backend Plugin (`push-notifications`)

Delivers remote push notifications via the **Expo Push Service** (`https://exp.host/--/api/v2/push/send`) so guards receive **Welfare Check**, **Shift Handover**, **Shift Assignment**, **Leave Approval**, and **Payroll Ticket** alerts even when the mobile app is backgrounded or closed.

## Endpoints (Swagger: `Push Notifications`)
- `POST /push-notifications/register` — Registers or refreshes the authenticated user's Expo push token in `device_push_tokens`.
- `POST /push-notifications/unregister` — Marks a device push token inactive on logout.
- `POST /push-notifications/test` — Sends a test remote push notification to the authenticated user's active devices.

## How to Enable / Disable / Remove
- **Toggle ON/OFF**: Set `enabled: true | false` on `pushNotificationsPlugin` in `rsg-app-backend/src/plugins/plugin.list.ts`.
- **Remove completely**: Remove `pushNotificationsPlugin` from `plugin.list.ts` and delete `rsg-app-backend/src/plugins/push-notifications/`.

## How to Run & Test
1. Start the backend (`cd rsg-app-backend && npm run dev`). The `device_push_tokens` table is created automatically on startup.
2. On Android standalone/local APK builds (`build:apk:local` or `expo run:android`), place your Firebase `google-services.json` (package `com.rsg.guardterminal`) in `rsg-app-frontend-mobile/` and reference it in `app.json` (`expo.android.googleServicesFile`) before building the APK, or upload your FCM V1 service account key in Expo/EAS. (In Expo Go, push tokens work out of the box.)
3. Sign in on the mobile app so it registers its token via `POST /push-notifications/register`.
4. Close the mobile app completely, then call `POST /push-notifications/test` (or trigger a welfare check / handover / shift assignment / leave approval / payroll reply) — the notification will arrive on the device while the app is closed.
