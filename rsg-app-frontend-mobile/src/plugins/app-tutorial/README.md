# App Tutorial Plugin (`app-tutorial`)

Interactive first-time-per-page onboarding walkthrough ("touch here" spotlight coach marks + shift reminders) for the RSG Guard Mobile App.

## What It Does
- **Per-Page First-Time Tours**: Automatically launches the first time a guard visits any page (`Home`, `Calendar`, `Rota`, `OccurrenceBook`, `Patrol`, `More`, `Insights`, `MyPay`, `MyLeaves`, `MyIncidents`, `ReportIncident`, `Notifications`, `Permissions`, `HelpSupport`, `SosPowerShortcut`).
- **Exact Container Alignment**: Renders inside the `AppNavigator` root container using measured `onLayout` dimensions rather than a `Modal`, ensuring spotlights align accurately with the floating SOS button, bottom tab bar, header buttons, and Home controls across Android, iOS, and Web.
- **Persistent Per User & Per Page**: Stores completion per `userId` and `pageKey` in `expo-secure-store` (or `localStorage` on web).
- **Replay Anytime**: Adds an **App Guide & Shift Reminders** card on the Home screen to replay the Home tour.

## How to Test
1. Start the mobile app (`npm start` in `rsg-app-frontend-mobile`).
2. Log in with a guard account — the **Home Tour** starts automatically.
3. Navigate to `Calendar`, `Shift` (Rota), `Logs` (Occurrence Book), `Patrol`, `More`, or any plugin screen for the first time — each page's dedicated tutorial starts automatically.
4. Re-visit a page after completing/skipping its tour — it will not auto-show again.

## How to Toggle or Remove
- To disable: set `enabled: false` in `src/plugins/app-tutorial/index.ts`.
- To remove: delete `src/plugins/app-tutorial/` and remove its import/entry from `src/plugins/plugin.list.ts`.
