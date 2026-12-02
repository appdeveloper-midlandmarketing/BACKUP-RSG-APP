# Notifications Mobile Plugin (`notifications`)

Self-contained mobile-only notification plugin for the RSG Guard Terminal app.

## Supported Notifications
1. **Welfare Check Alert** (`GET /welfare-check/active`): Fires immediately when a pending welfare safety check is detected.
2. **Shift Handover Submitted** (`GET /occurrence-book/handovers?status=pending&limit=20`): Fires when another shift staff member submits a new handover.
3. **Shift Assignment** (`GET /me/rota`): Fires when a new shift assignment appears in the guard's rota.
4. **Leave Request Approved** (`GET /leave/my-requests`): Fires when a leave request transitions to `approved`.

## How to Enable / Disable / Remove
- **Toggle ON/OFF**: In `rsg-app-frontend-mobile/src/plugins/plugin.list.ts`, set `{ ...notificationsPlugin, enabled: false }` (or `true`).
- **Remove completely**: Remove `notificationsPlugin` from `rsg-app-frontend-mobile/src/plugins/plugin.list.ts` and delete the `rsg-app-frontend-mobile/src/plugins/notifications/` folder.

## How to Run & Test
1. Start the backend (`rsg-app-backend`) and mobile app (`cd rsg-app-frontend-mobile && npx expo start`).
2. Sign in as a guard on the mobile app.
3. Open **More → Notifications** to view alert history, filter by category, pull-to-refresh, or tap the gear icon to configure preferences and send a **Test Notification**.
4. Trigger any of the 4 events from the backend/web portal (welfare check, staff handover, shift assignment, or leave approval) to receive an OS local push notification and an in-app top banner.
