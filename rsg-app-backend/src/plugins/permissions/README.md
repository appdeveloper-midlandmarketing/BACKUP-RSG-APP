# Permissions & Shift Cover Plugin

Supports **hourly** (e.g. 2 hours) and **half-day** permission requests with same-branch peer cover and admin fallback assignment.

## Workflow
1. **Guard requests permission** (`POST /permissions/requests`):
   - Chooses `hourly` or `half_day`, date, time window (`start_time`–`end_time`), and reason.
   - Backend finds active same-branch guards whose shift does not overlap with the requested permission window (e.g., Morning Shift guards when a Night Shift guard requests 2 hours) and notifies them (`permission_responses` + `notifications`).
   - If no other eligible guard exists in the branch, status starts as `needs_admin` and branch managers/admins are notified.
2. **Notified guard responds** (`POST /permissions/requests/:id/respond`):
   - **Accept**: Atomically assigns the accepting guard (`status = 'assigned'`, `assignment_source = 'guard_accepted'`) and notifies the requester & managers.
   - **Decline**: Marks their response as `declined`. When all notified guards decline, status transitions to `needs_admin` and managers/admins are notified.
3. **Admin fallback assignment** (`POST /permissions/requests/:id/assign`):
   - In the Web Portal (`/permissions`), Admin/Manager views available branch guards and assigns another guard for the permission time (`status = 'assigned'`, `assignment_source = 'admin_assigned'`). Both the assigned guard and requester are notified.

## How to Run & Test
1. Start the backend (`cd rsg-app-backend && npm run dev`); `initPermissionsDb()` automatically creates `permission_requests` and `permission_responses` tables.
2. Start the web portal (`cd rsg-app-frontend-web && npm run dev`) and open **Permissions** in the sidebar.
3. Start the mobile app (`cd rsg-app-frontend-mobile && npx expo start`) and open **More -> Permissions & Cover**.
4. Swagger docs are available at `/api-docs` under the **Permissions** tag.
