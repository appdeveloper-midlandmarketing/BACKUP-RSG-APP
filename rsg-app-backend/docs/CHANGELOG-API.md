# Region Security Guarding - Mobile & Client API Changelog

This document tracks all additions, enhancements, deprecations, and breaking changes for the Region Security Guarding Platform APIs.

> **API Stability Policy**:
> 1. Never rename an existing API path, URL parameter, or request/response property without recording it here first.
> 2. Every new or changed API must update **Swagger**, `openapi.json`, `MOBILE_API_GUIDE.md`, and this `CHANGELOG-API.md`.
> 3. Mobile releases depend on stable JSON field names and consistent error structures (`{ error: { code, message, details? } }`).

---

## [1.0.0] - 2026-11-23

### Baseline Release - Complete Mobile & Management API Specification

#### Added
- **Complete Swagger 3.0 / OpenAPI Documentation**:
  - Exported canonical `docs/openapi.json` containing 108 paths and 125 operations.
  - Every single route now defines operational tags, concise summary, request body examples, 2xx success examples, and standardized error responses (`400 BadRequest`, `401 Unauthorized`, `403 Forbidden`, `404 NotFound`, `409 Conflict`, `500 InternalServerError`).
  - Strict Bearer token security definitions (`bearerAuth`) attached to all protected routes.
- **Export Automation**:
  - Added npm scripts: `npm run export:swagger` and `npm run docs:openapi` in `rsg-app-backend/package.json` to automatically export Swagger specs directly to `docs/openapi.json`.
- **Mobile API Guide**:
  - Published comprehensive developer manual at `docs/MOBILE_API_GUIDE.md` documenting Docker setup, connection addresses, auth flows, offline queue, geofencing, file uploads, test credentials, and complete mobile endpoints.
- **Documented Missing Manager Routes**:
  - Documented `GET /branches/history` for audit and deleted branch retrieval.
  - Documented `GET /shifts/history` for shift deletions and assignment changes.
  - Documented `POST /shifts/{id}/assignments/{assignmentId}/remove` for single-day and future-day guard unassignment.
  - Documented `DELETE /shifts/{id}` and `POST /shifts/{id}/delete` for shift soft-deletion.
  - Documented `POST /shifts/{id}/restore` for shift recovery.

#### Core Mobile Features Documented
- **Authentication & Identity (`/auth`)**:
  - `POST /auth/login` - Email and password credentials, returns access & refresh tokens.
  - `POST /auth/refresh` - 7-day refresh token rotation.
  - `POST /auth/logout` - Revokes refresh token sessions.
  - `POST /auth/forgot-password` - Sends password reset email.
  - `POST /auth/reset-password` - Resets password using 30-minute token.
  - `GET /auth/me` - Current officer profile.
  - `POST /auth/change-password` - Changes password while authenticated.
  - `POST /auth/face-enroll` - Enrolls biometric face authentication key.
  - `POST /auth/face-login` - Fast biometric login using enrolled face key.
- **Attendance & Geofencing (`/attendance`)**:
  - `POST /attendance/check-in` - Guard clock-in with GPS verification, branch geofencing, and selfie photo.
  - `POST /attendance/upload-checkin-photo` - Multipart selfie upload for clock-in.
  - `POST /attendance/check-out` - Guard clock-out with GPS verification and notes.
  - `GET /attendance/active` - Returns guard's current active shift/attendance record.
  - `GET /attendance/current` - Real-time branch-level attendance overview.
- **Rota & Shifts (`/me`, `/shifts`)**:
  - `GET /me/rota` - Guard's upcoming assigned shifts with branch details and geofence coordinates.
- **QR Patrol (`/patrol`)**:
  - `POST /patrol/scan` - Checkpoint QR verification using signed HMAC-SHA256 tokens and GPS.
  - `GET /patrol/logs` - Recent patrol scan history.
- **Welfare Check Plugin (`/welfare-check`)**:
  - `GET /welfare-check/active` - Active safety check timers for the officer's shift.
  - `POST /welfare-check/respond` - Officer confirms safety (`ok`, `need_assistance`, `emergency`).
  - `GET /welfare-check/attendance/{attendanceId}` - Welfare history for a shift session.
- **SOS Panic Plugin (`/sos`)**:
  - `POST /sos` - Instant emergency panic button triggering manager alerts and GPS tracking.
  - `GET /sos/active` - Current unresolved SOS alerts.
  - `GET /sos/{id}` - Details of a specific SOS emergency.
  - `POST /sos/{id}/guard-update` - Live location & battery level beacon updates while SOS is active.
- **Incidents Plugin (`/incidents`)**:
  - `GET /incidents` - List officer's submitted incidents with status and filters.
  - `GET /incidents/categories` - List active incident categories.
  - `POST /incidents` - Multi-part incident report submission with up to 10 photos/videos.
  - `GET /incidents/{id}` - Incident report details and review status.
  - `GET /incidents/{id}/pdf` - Download official incident summary report PDF.

---

## Change Entry Template (For Future Updates)

When modifying or adding any API endpoint, append a section following this format:

```markdown
## [Version / Date] - YYYY-MM-DD

### Added / Modified / Deprecated / Fixed
- **[Method] [Endpoint Path]**: Short description of change.
  - **Reason**: Why the change was made.
  - **Request Body Changes**: Added/modified fields, validation rules.
  - **Response Changes**: Added/modified fields.
  - **Backwards Compatibility**: Notes for mobile app compatibility.
```
