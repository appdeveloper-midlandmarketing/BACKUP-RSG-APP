# RSG Guard Terminal Mobile App (`/mobile`)

React Native + Expo mobile application designed for frontline security officers. Strictly complies with [AGENTS.md](../AGENTS.md) theme tokens and security architecture.

---

## Features

- **Theme Compliance**:
  - Primary `#eb0505`, Background `#333333`, Surface `#3d3d3d`, Border `#4a4a4a`, Text `#ffffff`, Muted `#bdbdbd`.
  - Defined once in `src/theme.ts`.
  - Large touch targets (min 48px, 72px giant clock button).

- **Biometric Security & Authentication (`expo-local-authentication`, `expo-secure-store`)**:
  - Face ID, Touch ID, and hardware biometric unlock.
  - Secure credential & JWT token persistence with auto-refresh.
  - Clear error states for suspended accounts (403), invalid credentials (401), and network drops.

- **Geofenced Attendance Engine (`expo-location`)**:
  - High-accuracy GPS snapshot collection.
  - Haversine distance geofence verification per branch radius.
  - Tactile **SWIPE TO PUNCH IN / SWIPE TO CLOCK OUT** slider button (`src/components/common/SwipeButton.tsx`) with live on-duty timer (`HH:MM:SS`).
  - Clear error states: outside geofence, weak GPS (>150m), permission denied, services disabled.

- **Offline Sync Queue (`expo-sqlite`)**:
  - All check-in, check-out, and patrol scans save to local SQLite queue when offline.
  - Differentiated **Pending Sync (Offline)** vs **Synced with Server** status.
  - Never displays unsynced data as verified.
  - Automatic background synchronization with exponential backoff and manual "Sync Queue Now" option.

- **QR Patrol Scanner (`expo-camera`)**:
  - Camera viewfinder with targeting reticle for scanning signed HMAC QR tokens.
  - Instant anomaly feedback (rapid duplicate scan detection, out-of-perimeter GPS).
  - Manual token entry fallback for testing without camera hardware.

- **Digital Employee ID Badge Card**:
  - Official officer credential badge with verified security hologram styling.
  - Officer photo placeholder, SIA/NI licence ID number, role, and branch allocation.

- **Assigned Rota Schedule (`GET /me/rota`)**:
  - Upcoming shifts, time windows, validation methods, and lunch break deductions.
  - Offline caching of rota schedule.

---

## How to Run & Test

### 1. Install Dependencies
```bash
cd mobile
npm install
```

### 2. Start Expo Development Server
```bash
npm start
# OR if your phone is on cellular data (4G/5G) or across different networks:
npm run start:tunnel
```

### 3. Running on Target Environments
- **Physical Device**: Scan the terminal QR code using **Expo Go** (Android) or Camera app (iOS).
  - *Note*: Your phone and PC must be on the **same Wi-Fi network**. If your phone is on **mobile data (4G/5G)**, Expo Go will fail with `Failed to download remote update`. In that case, either connect to Wi-Fi or run `npm run start:tunnel`.
- **Android Emulator**: Press `a` in the terminal.
- **iOS Simulator**: Press `i` in the terminal.
- **Web Browser Preview**: Press `w` in the terminal.

### 4. API Base URL Resolution

`mobile/src/config.ts` resolves the backend base URL in this priority order (port `4000` is a single constant, `API_PORT`):

1. **Custom URL** — if `EXPO_PUBLIC_API_URL` is set and non-empty (in `mobile/.env`), it is used verbatim. Use this for a remote/staging backend or to override auto-detection.
2. **Real phone (dev build)** — otherwise, if a dev server is connected, the app derives the PC LAN IP from `Constants.expoConfig.hostUri` (e.g. `192.168.1.5:8081`) and uses `http://<that-ip>:4000`. The backend must be reachable from the phone (same Wi-Fi, firewall open).
3. **Android emulator** — otherwise `http://10.0.2.2:4000` (the emulator alias for the host's localhost). **iOS Simulator / web** fall back to `http://127.0.0.1:4000`.

The resolved URL is printed to the console at startup and shown on the Login screen in `__DEV__`. Use the **Test connection** button on the Login screen to probe `GET <baseURL>/health` (5 s timeout) — it shows "Server reachable" or "Cannot reach <URL>".

You can also retarget the backend at runtime from the Login / More screen "Backend" setting (stored in SecureStore); it overrides the resolved URL for subsequent requests. See `mobile/.env.example` for all three cases.

#### Prerequisites for a real phone
- The phone and the PC running the backend are on the **same Wi-Fi/LAN**.
- The backend is started (`cd backend && npm run dev`) and listening on `0.0.0.0:4000` (or the LAN IP).
- **Windows firewall** allows inbound TCP on port 4000. Run once in an elevated PowerShell:
  ```powershell
  netsh advfirewall firewall add rule name="RSG Backend 4000" dir=in action=allow protocol=TCP localport=4000
  ```
  Remove it later with `netsh advfirewall firewall delete rule name="RSG Backend 4000"`.

#### Android cleartext HTTP
Expo Go and debug / dev-client builds already allow cleartext `http://` traffic **in development**, so reaching the LAN IP requires no extra config and **no rebuild**. Production / release builds block cleartext by default; prefer HTTPS, or (not recommended) enable cleartext via the `expo-build-properties` plugin (`android.usesCleartextTraffic: true`), which requires a prebuild / EAS rebuild to take effect.

---

## Test Accounts

| Role | Email | Password |
| :--- | :--- | :--- |
| **Guard 1 (Standard)** | `guard1@region.com` | `Guard123!` |
| **Guard 2 (Standard)** | `guard2@region.com` | `Guard123!` |
| **Operations Manager** | `manager@region.com` | `Manager123!` |
| **Suspended Account** | `suspended@region.com` | `Guard123!` |

*(Tap the quick demo fill pills on the Login screen to auto-fill credentials without typing).*

---

## Testing the Swipe-to-Punch-In Button

1. Start the backend (`cd backend && npm run dev`) and the Expo mobile app (`cd mobile && npm start` or `npm run web`).
2. Sign in with a guard account (e.g., `guard1@region.com` / `Guard123!`) that has an assigned shift.
3. On the **Home** screen:
   - Verify the primary slider reads **SWIPE TO PUNCH IN** and tapping the thumb without dragging snaps back without punching in.
   - Drag the thumb horizontally past ~75% of the track to trigger GPS verification and check-in; while processing, it locks on the right displaying **PUNCHING IN...** with a spinner.
   - If geofence/GPS fails, the thumb automatically resets to the start so you can retry.
   - Once checked in, the slider switches to **SWIPE TO CLOCK OUT**; swipe right to conclude the shift.

---

## Testing the White/Red/Black Home Screen & 5-Tab Navigation Bar

1. Start the backend (`cd backend && npm run dev`) and Expo (`cd mobile && npm start`, or `npm run web` for browser preview).
2. Verify the **Home** screen displays on a pure white (`#ffffff`) background with black (`#111111`) and red (`#eb0505`) design & press states:
   - Top brand header (`Region Security Guarding` logo & name, smaller employee name/branch subtitle, offline badge, and profile icon button).
   - 5-day horizontal date strip with red active date pill and black onClick feedback.
   - **Today Attendance** 2×2 metric grid (**Check In**, **Check Out** / live timer, **Break Time**, **Total Days**).
   - Inline **Swipe to Check In** / **Swipe to Clock Out** slider placed directly below the **Break Time** and **Total Days** cards, followed by active shift & GPS geofence status and **Your Activity** (**View All**).
3. Verify the bottom navigation bar renders all 5 tabs on a white bar: **Home**, **Calendar**, centered floating **QR** button, **Shifts**, and **Insights** (**Attendance Insights**).
4. Run `cd mobile && npx tsc --noEmit` to confirm zero TypeScript errors.
