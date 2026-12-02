# Region Security Guarding - Client Portal Web Application

A dedicated, secure client-facing portal built with **React 18**, **Vite**, and **TypeScript** for client organizations to monitor security operations, guard deployments, patrol compliance, and download executive reports.

## Port & Network Architecture
- **Port:** `http://localhost:5174`
- **API Backend:** Connects exclusively to the `/client/...` endpoints of the RSG Backend (`http://localhost:4000`) via the Vite development proxy.
- **Data Scope:** Enforces strict multi-tenant branch isolation at the backend. No personal guard data (phone numbers, pay rates, national ID, SIA licence numbers) is accessible or rendered.

## Theme & Design System
Strict adherence to RSG Design Rules:
- **Primary:** `#eb0505`
- **Background:** `#333333` (with instant toggle to high-contrast Light Mode)
- **Surface:** `#3d3d3d`
- **Border:** `#4a4a4a`
- **Text:** `#ffffff` (Dark Mode) / `#1a1a1a` (Light Mode)
- **Muted Text:** `#bdbdbd` (Dark Mode) / `#555555` (Light Mode)

## Getting Started

### Prerequisites
- Node.js 18+
- RSG Backend running on `http://localhost:4000`

### Installation
```bash
cd client-portal
npm install
```

### Running in Development
```bash
npm run dev
```
The application will launch at `http://localhost:5174`.

### Building for Production
```bash
npm run build
```
Build output is generated in the `dist/` directory.

### Preview Production Build
```bash
npm run preview
```

## Features Overview

1. **Authentication & Password Recovery**
   - Secure login via client contact email and password.
   - Self-service password recovery flow.
   - Informative error banners if account is inactive, archived, or portal access is disabled.
   - Strictly zero default/demo credentials.

2. **Top Bar Header**
   - Client company name, code, and avatar/photo.
   - Welcome greeting for the primary contact.
   - Real-time ticking clock & calendar date (UTC/local format).
   - One-click Light / Dark Mode switch.
   - Secure Sign Out button.

3. **Dashboard**
   - KPI cards: Guards on duty now (with live indicator), Hours delivered today, Hours delivered this month, Patrol completion rate %, and Open exceptions.
   - Monthly hours delivered visual chart.
   - Live roster table of guards currently on site (Guard Name, Branch, Shift, Clock-In Time).

4. **Branches & Site Map**
   - Interactive OpenStreetMap (Leaflet) displaying all client branch coordinates and geofence boundary radii.
   - Site cards showing operational status, address, active guards count, and patrol status.

5. **Attendance Logs**
   - Delivered shift logs filtered by branch and date range.
   - Delivered hours summary calculation.
   - Attendance status pills (`present`, `completed`, `on duty`).

6. **Patrol Scans**
   - Checkpoint scan verification records.
   - Prominent mandated security notice: *"A QR scan confirms the scan, not all conditions."*

7. **Approved Incidents**
   - High-visibility incident logs (critical, high, medium, low).
   - Filtered exclusively to manager-approved incidents.
   - Attached photo gallery preview modal.
   - Instant PDF Incident Report download.

8. **Executive Reports**
   - Monthly consolidated report generator for the current or previous 12 months.
   - One-click downloads in PDF (`.pdf`) and Excel (`.xlsx`) formats.
   - Access and download audit log history table.

9. **Client Directives & Requests**
   - Direct communication channel to operations managers.
   - Submit Action Requests or Comments linked to branches or specific incidents.
   - Real-time status tracking (`Pending Review`, `In Progress`, `Resolved`).
   - Manager response box displaying manager name and timestamp.
