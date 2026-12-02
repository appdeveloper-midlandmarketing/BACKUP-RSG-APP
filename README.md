# Region Security Guarding - Guard Management Platform

Enterprise guard management platform adhering strictly to [AGENTS.md](./AGENTS.md).

## Subsystems

1. [Backend API (`/backend`)](./backend/README.md)
   - Node.js, Express, TypeScript, MySQL 8, Prisma ORM
   - JWT authentication with token rotation & refresh
   - Haversine geofenced attendance engine with 5-minute clock rounding
   - HMAC-signed QR patrol monitoring with anomaly detection
   - Automated background cron jobs (`node-cron`) for missed patrols and auto-absent shifts
   - Comprehensive test suite (73 tests passing)

2. [Management Web Portal (`/web-portal`)](./web-portal/README.md)
   - React, Vite, TypeScript, TanStack Query, Leaflet
   - Strict adherence to RSG Theme: Primary `#eb0505`, Background `#333333`, Surface `#3d3d3d`, Border `#4a4a4a`, Text `#ffffff`, Muted `#bdbdbd`
   - Reusable theme components: `Button`, `Input`, `Card`, `Modal`, `Table`
   - Responsive sidebar layout with red active-item highlight
   - Complete operational pages: Login, Dashboard, Branches, Employees, Shifts & Rota, Attendance Grid, Patrol QRs & Logs, Alerts Queue, Live Map

3. [Guard Mobile Terminal (`/mobile`)](./mobile/README.md)
   - React Native, Expo, TypeScript
   - Bottom Tabs: Home, My Rota, Patrol, More (Digital ID & Offline Queue)
   - Biometric unlock with `expo-local-authentication` & `expo-secure-store`
   - Geofenced attendance with live on-duty timer & large red CLOCK IN / CLOCK OUT button
   - Offline queue with `expo-sqlite` and exponential backoff retry
   - Signed QR patrol scanning with `expo-camera`
   - Digital Employee ID badge with SIA license verification

## Quick Start

### 1. Start Backend API
```bash
cd backend
npm install
npm run dev
```

### 2. Start Management Web Portal
```bash
cd web-portal
npm install
npm run dev
```
Open `http://localhost:5173` in your browser. Log in with `manager@region.com` / `Manager123!`.

### 3. Start Guard Mobile Terminal
```bash
cd mobile
npm install
npm start
```
Scan the QR code with Expo Go or press `a` for Android Emulator / `i` for iOS Simulator.

---

### 4. Start all services on Windows

From the project root (`Z:\MM16_Ramana\RSG APP`), run:

```bash
powershell -ExecutionPolicy Bypass -File .\start-all.ps1
```

The launcher starts the main API, MySQL, the local Ollama model and three user-facing applications. The first run can take several minutes to build the images and pull the model. Local web and Expo logs are in `%LOCALAPPDATA%\RSG\logs`.

| Application | Address | Access |
| --- | --- | --- |
| Admin management | http://localhost:5173 | Staff management and a read-only AI assistant |
| Client management | http://localhost:5174 | Read-only AI and operational records for the client's assigned branches |
| Guard mobile app | `exp://192.168.1.21:8081` | Expo Go and guard workflows |

To check client isolation, sign in to the client portal and ask the AI for today's attendance at one of your branches. Repeat with another client's branch and with an employee creation request. Both requests should be rejected. Clients can submit their existing service requests from the Requests page. Employee and role management require authorized staff access. See the [AI guide](./docs/AI_IMPLEMENTATION_GUIDE.md) for the isolated regression tests.

Sign in to the management portal on `5173` to use the read-only **AI Chatbot**. The separate test portals keep their own database. [Chatbot guide](./docs/AI_IMPLEMENTATION_GUIDE.md)

## How to Add or Remove a Plugin

Each app has its own isolated plugin system located in `src/plugins/`. All plugins are registered in one single file per app: `src/plugins/plugin.list.ts`.

- **To Turn a Plugin ON/OFF**: In `plugin.list.ts`, change `enabled: true` or `enabled: false`.
- **To Remove a Plugin**: Delete its single import and line from `plugin.list.ts`, and delete the plugin directory.
- **To Add a Plugin**: Create your plugin folder inside `src/plugins/<name>` and add it to `plugin.list.ts`.

For the complete guide and code examples, see [PLUGINS.md](./PLUGINS.md).
