import { Router, Request, Response } from 'express';
import { clientPortalService } from './client-portal.service';
import { clientPortalReportsService } from './client-portal.reports.service';
import {
  authenticateClient,
  authenticateClientOnly,
  authenticateClientReports,
} from './client-portal.middleware';
import { authenticate, requireRole } from '../../middleware/auth';
import { sendSuccess, sendError } from '../../utils/response';
import {
  clientLoginSchema,
  clientRefreshTokenSchema,
  clientForgotPasswordSchema,
  clientResetPasswordSchema,
  clientCreateRequestSchema,
  managerReplyRequestSchema,
  managerResetClientPasswordSchema,
  managerTogglePortalAccessSchema,
  clientDateFilterSchema,
  clientIncidentFilterSchema,
  clientMonthlyReportSchema,
  clientDailyReportQuerySchema,
  clientWeeklyReportQuerySchema,
  clientMonthlyReportQuerySchema,
  clientReportExportQuerySchema,
} from './client-portal.validation';

export const clientPortalRouter = Router();

// ============================================================================
// 1. CLIENT AUTHENTICATION ROUTES
// ============================================================================

/**
 * @openapi
 * /client/auth/login:
 *   post:
 *     tags:
 *       - Client Portal
 *     summary: Authenticate client contact person
 *     description: Authenticates a client contact using their email and password. Only active clients with portal access enabled can log in.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *               - password
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *                 example: contact@acme.com
 *               password:
 *                 type: string
 *                 example: SecretPass123!
 *     responses:
 *       200:
 *         description: Login successful. Returns JWT access & refresh tokens.
 *       401:
 *         description: Invalid credentials or unconfigured portal password
 *       403:
 *         description: Account inactive, archived, or portal access disabled
 */
clientPortalRouter.post('/auth/login', async (req: Request, res: Response) => {
  try {
    const input = clientLoginSchema.parse(req.body);
    const data = await clientPortalService.login(input, req);
    return sendSuccess(res, data);
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', error.errors[0]?.message || 'Invalid input', 400);
    }
    return sendError(res, error.code || 'UNAUTHORIZED', error.message || 'Authentication failed', error.statusCode || 401);
  }
});

/**
 * @openapi
 * /client/auth/refresh:
 *   post:
 *     tags:
 *       - Client Portal
 *     summary: Refresh client access token
 *     description: Rotates refresh token and generates a new 15-minute access token.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - refreshToken
 *             properties:
 *               refreshToken:
 *                 type: string
 *     responses:
 *       200:
 *         description: Token refreshed successfully
 *       401:
 *         description: Refresh token invalid or expired
 */
clientPortalRouter.post('/auth/refresh', async (req: Request, res: Response) => {
  try {
    const input = clientRefreshTokenSchema.parse(req.body);
    const data = await clientPortalService.refreshToken(input);
    return sendSuccess(res, data);
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', error.errors[0]?.message || 'Invalid input', 400);
    }
    return sendError(res, error.code || 'INVALID_TOKEN', error.message || 'Token refresh failed', error.statusCode || 401);
  }
});

/**
 * @openapi
 * /client/auth/logout:
 *   post:
 *     tags:
 *       - Client Portal
 *     summary: Client logout
 *     description: Revokes active client refresh token.
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               refreshToken:
 *                 type: string
 *     responses:
 *       200:
 *         description: Successfully logged out
 */
clientPortalRouter.post('/auth/logout', async (req: Request, res: Response) => {
  try {
    const { refreshToken } = req.body || {};
    const data = await clientPortalService.logout(refreshToken);
    return sendSuccess(res, data);
  } catch (error: any) {
    return sendError(res, error.code || 'INTERNAL_ERROR', error.message || 'Logout failed', 500);
  }
});

/**
 * @openapi
 * /client/auth/forgot-password:
 *   post:
 *     tags:
 *       - Client Portal
 *     summary: Initiate client password reset
 *     description: Sends password reset instructions to client contact email if found and active.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *     responses:
 *       200:
 *         description: Password reset request processed
 */
clientPortalRouter.post('/auth/forgot-password', async (req: Request, res: Response) => {
  try {
    const input = clientForgotPasswordSchema.parse(req.body);
    const data = await clientPortalService.forgotPassword(input);
    return sendSuccess(res, data);
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', error.errors[0]?.message || 'Invalid email', 400);
    }
    return sendError(res, error.code || 'INTERNAL_ERROR', error.message, 500);
  }
});

/**
 * @openapi
 * /client/auth/reset-password:
 *   post:
 *     tags:
 *       - Client Portal
 *     summary: Complete client password reset
 *     description: Resets contact password with a valid, unexpired reset token.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - token
 *               - password
 *             properties:
 *               token:
 *                 type: string
 *               password:
 *                 type: string
 *                 minLength: 6
 *     responses:
 *       200:
 *         description: Password reset complete
 *       400:
 *         description: Invalid or expired token
 */
clientPortalRouter.post('/auth/reset-password', async (req: Request, res: Response) => {
  try {
    const input = clientResetPasswordSchema.parse(req.body);
    const data = await clientPortalService.resetPassword(input);
    return sendSuccess(res, data);
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', error.errors[0]?.message || 'Invalid input', 400);
    }
    return sendError(res, error.code || 'BAD_REQUEST', error.message, error.statusCode || 400);
  }
});

// ============================================================================
// 2. PROTECTED CLIENT READ-ONLY APIS
// ============================================================================

/**
 * @openapi
 * /client/auth/me:
 *   get:
 *     tags:
 *       - Client Portal
 *     summary: Get authenticated client profile
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Returns client account details
 */
clientPortalRouter.get('/auth/me', authenticateClient, async (req: Request, res: Response) => {
  try {
    const data = await clientPortalService.getMe(req.client!.id);
    return sendSuccess(res, data);
  } catch (error: any) {
    return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
  }
});

/**
 * @openapi
 * /client/profile:
 *   get:
 *     tags:
 *       - Client Portal
 *     summary: Get read-only Client Profile & Billing Details (client token only)
 *     description: >
 *       Returns the complete read-only profile and billing details for the client identified
 *       by the Bearer token, along with non-sensitive account summary counts (active/total
 *       branches, active projects, and open requests). Admin, manager, and employee tokens
 *       receive 403 Forbidden; missing or invalid tokens receive 401 Unauthorized.
 *       Never exposes passwords, password hashes, reset tokens, portal_access, access logs,
 *       internal notes, rates, pay, billing rates, other clients' data, or admin-only fields.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Read-only client profile and billing details
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 company:
 *                   name: "Acme Security Ltd"
 *                   code: "ACME"
 *                   website: "https://acme.example.com"
 *                   industry: "Retail"
 *                   clientSince: "2024-03-15"
 *                   updatedAt: "2026-12-10T11:30:00.000Z"
 *                 contact:
 *                   name: "Jane Doe"
 *                   email: "contact@acme.example.com"
 *                   phone: "+44 20 7946 0199"
 *                   status: "ACTIVE"
 *                   photoUrl: "/uploads/clients/acme-contact.png"
 *                 billing:
 *                   address: "10 High Street"
 *                   city: "London"
 *                   state: "Greater London"
 *                   country: "United Kingdom"
 *                   zip: "EC1A 1BB"
 *                   phone: "+44 20 7946 0200"
 *                   email: "accounts@acme.example.com"
 *                 summary:
 *                   activeBranches: 3
 *                   totalBranches: 4
 *                   activeProjects: 2
 *                   openRequests: 1
 *                 generatedAt: "2026-12-19T09:40:00.000Z"
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
clientPortalRouter.get('/profile', authenticateClientOnly, async (req: Request, res: Response) => {
  try {
    const data = await clientPortalService.getProfile(req.client!.id);
    return sendSuccess(res, data);
  } catch (error: any) {
    return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
  }
});

/**
 * @openapi
 * /client/dashboard:
 *   get:
 *     tags:
 *       - Client Portal
 *     summary: Client executive dashboard
 *     description: >
 *       Returns operational overview including live guards on duty (from attendance),
 *       approved hours delivered (strictly from approved or locked timesheets),
 *       separate pending_approval_hours (unapproved shifts/timesheets),
 *       branch_totals, branch_daily_hours, patrol completion %, and open exceptions.
 *       Omits all pay rates, correction reasons, leave/sick details, phone numbers, IDs, and licence details.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Dashboard statistics
 */
clientPortalRouter.get('/dashboard', authenticateClient, async (req: Request, res: Response) => {
  try {
    const data = await clientPortalService.getDashboard(req.client!.id);
    return sendSuccess(res, data);
  } catch (error: any) {
    return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
  }
});

/**
 * @openapi
 * /client/branches:
 *   get:
 *     tags:
 *       - Client Portal
 *     summary: List client branches and on-duty guards
 *     description: Strictly returns only client's branches and currently clocked-in guards (guard name, shift, and clock-in time only). Sensitive employee information like pay rate, phone, and licence details are strictly omitted.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of branches with on-duty guards
 */
clientPortalRouter.get('/branches', authenticateClient, async (req: Request, res: Response) => {
  try {
    const data = await clientPortalService.getBranchesAndGuards(req.client!.id);
    return sendSuccess(res, data);
  } catch (error: any) {
    return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
  }
});

/**
 * @openapi
 * /client/attendance:
 *   get:
 *     tags:
 *       - Client Portal
 *     summary: Attendance summary for client's branches
 *     description: >
 *       Returns approved shift delivery items (strictly from approved or locked timesheets),
 *       approved_hours, separate pending_approval_hours, branch_totals, and branch_daily_summary.
 *       Scoped strictly to client's branches (403 for another client's branch).
 *       Omits all pay rates, correction reasons, leave/sick details, phone numbers, IDs, and licence details.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: start_date
 *         schema:
 *           type: string
 *           format: date
 *       - in: query
 *         name: end_date
 *         schema:
 *           type: string
 *           format: date
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Approved attendance summary, pending approval hours, and branch/day breakdown
 *       403:
 *         description: Access denied if querying another client's branch
 */
clientPortalRouter.get('/attendance', authenticateClient, async (req: Request, res: Response) => {
  try {
    const filters = clientDateFilterSchema.parse(req.query);
    const data = await clientPortalService.getAttendanceSummary(req.client!.id, filters);
    return sendSuccess(res, data);
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', error.errors[0]?.message || 'Invalid parameters', 400);
    }
    return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
  }
});

/**
 * @openapi
 * /client/patrol:
 *   get:
 *     tags:
 *       - Client Portal
 *     summary: Checkpoint patrol logs for client branches
 *     description: Returns verified patrol checkpoint scans. Includes operational disclaimer that a QR scan confirms the physical scan event at that checkpoint, not all site conditions.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: start_date
 *         schema:
 *           type: string
 *       - in: query
 *         name: end_date
 *         schema:
 *           type: string
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Patrol checkpoint logs
 */
clientPortalRouter.get('/patrol', authenticateClient, async (req: Request, res: Response) => {
  try {
    const filters = clientDateFilterSchema.parse(req.query);
    const data = await clientPortalService.getPatrolLogs(req.client!.id, filters);
    return sendSuccess(res, data);
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', error.errors[0]?.message || 'Invalid parameters', 400);
    }
    return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
  }
});

/**
 * @openapi
 * /client/incidents:
 *   get:
 *     tags:
 *       - Client Portal
 *     summary: List approved security incidents
 *     description: Returns only management-approved incidents for client branches with attached photos.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: start_date
 *         schema:
 *           type: string
 *       - in: query
 *         name: end_date
 *         schema:
 *           type: string
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: severity
 *         schema:
 *           type: string
 *           enum: [low, medium, high, critical]
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Approved incidents list
 */
clientPortalRouter.get('/incidents', authenticateClient, async (req: Request, res: Response) => {
  try {
    const filters = clientIncidentFilterSchema.parse(req.query);
    const data = await clientPortalService.getApprovedIncidents(req.client!.id, filters);
    return sendSuccess(res, data);
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', error.errors[0]?.message || 'Invalid parameters', 400);
    }
    return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
  }
});

/**
 * @openapi
 * /client/incidents/{id}:
 *   get:
 *     tags:
 *       - Client Portal
 *     summary: Get approved incident details
 *     description: Returns details and attached photos for an approved incident. Returns 403 if incident belongs to another client.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Incident details
 *       403:
 *         description: Access denied
 *       404:
 *         description: Not found
 */
clientPortalRouter.get('/incidents/:id', authenticateClient, async (req: Request, res: Response) => {
  try {
    const data = await clientPortalService.getApprovedIncidentById(req.client!.id, req.params.id);
    return sendSuccess(res, data);
  } catch (error: any) {
    return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
  }
});

/**
 * @openapi
 * /client/incidents/{id}/pdf:
 *   get:
 *     tags:
 *       - Client Portal
 *     summary: Download approved incident PDF report
 *     description: Generates and downloads official branded incident report PDF. Saves access log.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: PDF file stream
 *       403:
 *         description: Access denied
 */
clientPortalRouter.get('/incidents/:id/pdf', authenticateClient, async (req: Request, res: Response) => {
  try {
    const { buffer, filename } = await clientPortalService.downloadIncidentPdf(
      req.client!.id,
      req.params.id,
      req
    );

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(buffer);
  } catch (error: any) {
    return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
  }
});

/**
 * @openapi
 * /client/reports/daily:
 *   get:
 *     tags:
 *       - Client Portal
 *     summary: Get Daily Operational Report (client token only)
 *     description: >
 *       Returns daily operational metrics per branch in the branch's timezone (Europe/London default;
 *       overnight shifts belong to the day they start). Includes summary, working time rows,
 *       24-hour coverage ranges, security log (marked unavailable if Occurrence Book plugin is off),
 *       approved/closed incidents, and late/not-worked exceptions. Never returns pay, rates, PII,
 *       leave/sickness reasons, SOS, welfare, or patrol data. Today is allowed and marked isPartial: true.
 *       Future dates and dates older than 24 months are rejected. Admin/manager/employee tokens receive 403.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: date
 *         schema:
 *           type: string
 *           format: date
 *           example: "2026-12-18"
 *         description: Calendar date in YYYY-MM-DD format (defaults to today in branch timezone).
 *       - in: query
 *         name: branchId
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Optional branch ID (omit for all branches belonging to this client).
 *     responses:
 *       200:
 *         description: Daily operational report
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 report_type: "daily"
 *                 date: "2026-12-18"
 *                 branch_id: null
 *                 branch_name: "All Branches"
 *                 isPartial: true
 *                 generatedAt: "2026-12-18T12:00:00.000Z"
 *                 summary:
 *                   shifts_planned: 4
 *                   shifts_delivered: 3
 *                   hours_on_site: 24.5
 *                   guards_on_duty: 1
 *                   late_count: 1
 *                   absent_count: 1
 *                   log_entries: 5
 *                   incidents: 1
 *                 security_log_available: true
 *       400:
 *         description: Invalid date, future date, or date older than 24 months
 *         content:
 *           application/json:
 *             example:
 *               error:
 *                 code: "FUTURE_DATE_NOT_ALLOWED"
 *                 message: "Reports cannot be generated for future dates (2027-01-01)."
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         description: Forbidden - Non-client token or branch belongs to another client
 *         content:
 *           application/json:
 *             example:
 *               error:
 *                 code: "FORBIDDEN"
 *                 message: "Access denied: this branch does not belong to your organisation."
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
clientPortalRouter.get('/reports/daily', authenticateClientReports, async (req: Request, res: Response) => {
  try {
    const query = clientDailyReportQuerySchema.parse(req.query);
    const branchId = query.branchId || query.branch_id;
    const data = await clientPortalReportsService.getDailyReport(req.client!.id, {
      date: query.date,
      branchId,
    });
    return sendSuccess(res, data);
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', error.errors[0]?.message || 'Invalid parameters', 400);
    }
    return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
  }
});

/**
 * @openapi
 * /client/reports/weekly:
 *   get:
 *     tags:
 *       - Client Portal
 *     summary: Get Weekly Operational Report (Monday to Sunday, client token only)
 *     description: >
 *       Aggregates the 7 daily reports (Monday to Sunday) with exact reconciliation.
 *       Includes summary, day-by-day list, hours per guard, security log counts by type,
 *       approved/closed incidents, and late/not-worked exceptions. weekStart must be a Monday.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: weekStart
 *         schema:
 *           type: string
 *           format: date
 *           example: "2026-12-14"
 *         description: Monday start date in YYYY-MM-DD format.
 *       - in: query
 *         name: branchId
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Optional branch ID (omit for all client branches).
 *     responses:
 *       200:
 *         description: Weekly operational report
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 report_type: "weekly"
 *                 week_start: "2026-12-14"
 *                 week_end: "2026-12-20"
 *                 branch_id: null
 *                 branch_name: "All Branches"
 *                 isPartial: true
 *                 generatedAt: "2026-12-18T12:00:00.000Z"
 *                 summary:
 *                   shifts_planned: 28
 *                   shifts_delivered: 26
 *                   hours_on_site: 208
 *                   guards_on_duty: 2
 *                   late_count: 2
 *                   absent_count: 2
 *                   log_entries: 18
 *                   incidents: 1
 *                 hours_per_guard:
 *                   - guard_name: "John Smith"
 *                     hours_on_site: 40
 *       400:
 *         description: weekStart is not a Monday, future week, or older than 24 months
 *         content:
 *           application/json:
 *             example:
 *               error:
 *                 code: "INVALID_WEEK_START"
 *                 message: "weekStart must be a Monday (YYYY-MM-DD)."
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
clientPortalRouter.get('/reports/weekly', authenticateClientReports, async (req: Request, res: Response) => {
  try {
    const query = clientWeeklyReportQuerySchema.parse(req.query);
    const branchId = query.branchId || query.branch_id;
    const { report } = await clientPortalReportsService.getWeeklyReport(req.client!.id, {
      weekStart: query.weekStart,
      branchId,
    });
    return sendSuccess(res, report);
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', error.errors[0]?.message || 'Invalid parameters', 400);
    }
    return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
  }
});

/**
 * @openapi
 * /client/reports/monthly:
 *   get:
 *     tags:
 *       - Client Portal
 *     summary: Get Monthly Operational Report (JSON) or download legacy Monthly Report (when format=pdf|excel)
 *     description: >
 *       When `format` is omitted, returns the JSON Monthly Operational Report: summary, weeks clipped
 *       to the month (marking partial weeks), day-by-day list for calendar rendering, hours per guard,
 *       log counts by type, approved/closed incidents, exceptions, and previous month comparison.
 *       When `format=pdf` or `format=excel` is supplied, streams the legacy monthly report (Approved hours only,
 *       patrol content removed) for backwards compatibility.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: month
 *         schema:
 *           type: string
 *           example: "2026-12"
 *         description: Month in YYYY-MM format (defaults to current month).
 *       - in: query
 *         name: branchId
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Optional branch ID (omit for all client branches).
 *       - in: query
 *         name: format
 *         schema:
 *           type: string
 *           enum: [pdf, excel, xlsx]
 *         description: Optional legacy export format; omit to receive JSON report.
 *     responses:
 *       200:
 *         description: Monthly operational JSON report, or PDF/XLSX stream when legacy format parameter is specified
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 report_type: "monthly"
 *                 month: "2026-12"
 *                 start_date: "2026-12-01"
 *                 end_date: "2026-12-31"
 *                 isPartial: true
 *                 generatedAt: "2026-12-18T12:00:00.000Z"
 *                 summary:
 *                   shifts_planned: 90
 *                   shifts_delivered: 86
 *                   hours_on_site: 688
 *                   guards_on_duty: 2
 *                   late_count: 3
 *                   absent_count: 4
 *                   log_entries: 62
 *                   incidents: 2
 *                 previous_month_comparison:
 *                   previous_month: "2026-11"
 *                   hours_on_site:
 *                     current: 688
 *                     previous: 640
 *                     delta: 48
 *                     percent_change: 7.5
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
clientPortalRouter.get('/reports/monthly', authenticateClientReports, async (req: Request, res: Response) => {
  try {
    if (req.query.format !== undefined) {
      const input = clientMonthlyReportSchema.parse(req.query);
      const { buffer, filename, contentType } = await clientPortalService.getMonthlyReport(
        req.client!.id,
        input,
        req
      );
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send(buffer);
    }

    const query = clientMonthlyReportQuerySchema.parse(req.query);
    const branchId = query.branchId || query.branch_id;
    const { report } = await clientPortalReportsService.getMonthlyReportJson(req.client!.id, {
      month: query.month,
      branchId,
    });
    return sendSuccess(res, report);
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', error.errors[0]?.message || 'Invalid parameters', 400);
    }
    return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
  }
});

/**
 * @openapi
 * /client/reports/{period}/export:
 *   get:
 *     tags:
 *       - Client Portal
 *     summary: Export Daily, Weekly, or Monthly Operational Report as PDF or Excel (.xlsx)
 *     description: >
 *       Generates and streams a PDF or Excel (.xlsx) operational report matching the JSON report numbers
 *       exactly. Every download is recorded in client_access_logs. Excel exports contain real numbers
 *       and dates, frozen header rows, sensible column widths, and formula-injection protection.
 *       PDF exports carry the RSG logo, company name, client, branch, period, Generated at, and footer
 *       "Operational report, not an invoice".
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: period
 *         required: true
 *         schema:
 *           type: string
 *           enum: [daily, weekly, monthly]
 *           example: daily
 *       - in: query
 *         name: date
 *         schema:
 *           type: string
 *           format: date
 *           example: "2026-12-18"
 *         description: Used when period is daily.
 *       - in: query
 *         name: weekStart
 *         schema:
 *           type: string
 *           format: date
 *           example: "2026-12-14"
 *         description: Monday start date used when period is weekly.
 *       - in: query
 *         name: month
 *         schema:
 *           type: string
 *           example: "2026-12"
 *         description: YYYY-MM used when period is monthly.
 *       - in: query
 *         name: branchId
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Optional branch ID (omit for all client branches).
 *       - in: query
 *         name: format
 *         required: true
 *         schema:
 *           type: string
 *           enum: [pdf, xlsx]
 *           example: pdf
 *     responses:
 *       200:
 *         description: Binary PDF or XLSX report stream
 *         content:
 *           application/pdf:
 *             schema:
 *               type: string
 *               format: binary
 *           application/vnd.openxmlformats-officedocument.spreadsheetml.sheet:
 *             schema:
 *               type: string
 *               format: binary
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
clientPortalRouter.get('/reports/:period/export', authenticateClientReports, async (req: Request, res: Response) => {
  try {
    const period = req.params.period;
    if (period !== 'daily' && period !== 'weekly' && period !== 'monthly') {
      return sendError(
        res,
        'VALIDATION_ERROR',
        'Report period must be one of: daily, weekly, monthly',
        400
      );
    }

    const query = clientReportExportQuerySchema.parse(req.query);
    const branchId = query.branchId || query.branch_id;
    const { buffer, filename, contentType } = await clientPortalService.exportOperationalReport(
      req.client!.id,
      period,
      {
        date: query.date,
        weekStart: query.weekStart,
        month: query.month,
        branchId,
        format: query.format,
      },
      req
    );

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(buffer);
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', error.errors[0]?.message || 'Invalid parameters', 400);
    }
    return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
  }
});

/**
 * @openapi
 * /client/reports/attachments/{kind}/{attachmentId}:
 *   get:
 *     tags:
 *       - Client Portal
 *     summary: Download signed, time-limited report attachment (JPG, PNG, or PDF)
 *     description: >
 *       Serves an occurrence book attachment or approved/closed incident photo using a signed,
 *       time-limited HMAC URL restricted strictly to the owning client. If an Authorization Bearer
 *       header is supplied, it must belong to that exact client (403 otherwise). Hidden occurrence
 *       entries and non-approved/non-closed incidents are denied.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: kind
 *         required: true
 *         schema:
 *           type: string
 *           enum: [ob, incident]
 *       - in: path
 *         name: attachmentId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: clientId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: exp
 *         required: true
 *         schema:
 *           type: integer
 *       - in: query
 *         name: sig
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Binary attachment stream (JPG, PNG, or PDF)
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
clientPortalRouter.get('/reports/attachments/:kind/:attachmentId', async (req: Request, res: Response) => {
  try {
    const { absPath, fileName, mimeType } =
      await clientPortalReportsService.resolveSignedAttachmentDownload({
        kind: req.params.kind,
        attachmentId: req.params.attachmentId,
        clientId: String(req.query.clientId || ''),
        exp: String(req.query.exp || ''),
        sig: String(req.query.sig || ''),
        authHeader: req.headers.authorization,
      });

    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${fileName.replace(/"/g, '')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.sendFile(absPath);
  } catch (error: any) {
    return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
  }
});

// ============================================================================
// 3. CLIENT REQUESTS & ACCESS LOGS
// ============================================================================

/**
 * @openapi
 * /client/requests:
 *   post:
 *     tags:
 *       - Client Portal
 *     summary: Submit a comment or action request
 *     description: Client submits a comment or action request for a branch or incident.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - title
 *               - message
 *             properties:
 *               branch_id:
 *                 type: string
 *                 format: uuid
 *               incident_id:
 *                 type: string
 *               type:
 *                 type: string
 *                 enum: [comment, action_request]
 *                 default: comment
 *               title:
 *                 type: string
 *               message:
 *                 type: string
 *     responses:
 *       201:
 *         description: Request submitted
 *       403:
 *         description: Branch or incident belongs to another client
 */
clientPortalRouter.post('/requests', authenticateClient, async (req: Request, res: Response) => {
  try {
    const input = clientCreateRequestSchema.parse(req.body);
    const data = await clientPortalService.createRequest(req.client!.id, input);
    return sendSuccess(res, data, 201);
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', error.errors[0]?.message || 'Invalid input', 400);
    }
    return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
  }
});

/**
 * @openapi
 * /client/requests:
 *   get:
 *     tags:
 *       - Client Portal
 *     summary: List client requests and responses
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of submitted requests and management replies
 */
clientPortalRouter.get('/requests', authenticateClient, async (req: Request, res: Response) => {
  try {
    const data = await clientPortalService.getClientRequests(req.client!.id);
    return sendSuccess(res, data);
  } catch (error: any) {
    return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
  }
});

/**
 * @openapi
 * /client/access-logs:
 *   get:
 *     tags:
 *       - Client Portal
 *     summary: View client portal access logs
 *     description: Lists logins and report downloads recorded for this client.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Client access logs
 */
clientPortalRouter.get('/access-logs', authenticateClient, async (req: Request, res: Response) => {
  try {
    const data = await clientPortalService.getClientAccessLogs(req.client!.id);
    return sendSuccess(res, data);
  } catch (error: any) {
    return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
  }
});

// ============================================================================
// 4. MANAGER PORTAL CLIENT MANAGEMENT ENDPOINTS (Web Portal Client Detail Page)
// ============================================================================

/**
 * @openapi
 * /client/management/{clientId}/access:
 *   get:
 *     tags:
 *       - Client Portal Management
 *     summary: Get client portal status and stats (Manager Only)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: clientId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Client portal details
 */
clientPortalRouter.get(
  '/management/:clientId/access',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response) => {
    try {
      const data = await clientPortalService.getManagerClientPortalInfo(req.params.clientId);
      return sendSuccess(res, data);
    } catch (error: any) {
      return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
    }
  }
);

/**
 * @openapi
 * /client/management/{clientId}/access:
 *   patch:
 *     tags:
 *       - Client Portal Management
 *     summary: Enable or disable client portal access (Manager Only)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: clientId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - portal_access
 *             properties:
 *               portal_access:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Portal access status updated
 */
clientPortalRouter.patch(
  '/management/:clientId/access',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response) => {
    try {
      const input = managerTogglePortalAccessSchema.parse(req.body);
      const data = await clientPortalService.togglePortalAccess(
        req.params.clientId,
        input.portal_access,
        req.user!.id,
        req
      );
      return sendSuccess(res, data);
    } catch (error: any) {
      if (error.name === 'ZodError') {
        return sendError(res, 'VALIDATION_ERROR', error.errors[0]?.message || 'Invalid input', 400);
      }
      return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
    }
  }
);

/**
 * @openapi
 * /client/management/{clientId}/reset-password:
 *   post:
 *     tags:
 *       - Client Portal Management
 *     summary: Reset client portal password (Manager Only)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: clientId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - new_password
 *             properties:
 *               new_password:
 *                 type: string
 *                 minLength: 6
 *     responses:
 *       200:
 *         description: Client password updated
 */
clientPortalRouter.post(
  '/management/:clientId/reset-password',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response) => {
    try {
      const input = managerResetClientPasswordSchema.parse(req.body);
      const data = await clientPortalService.managerResetPassword(
        req.params.clientId,
        input.new_password,
        req.user!.id,
        req
      );
      return sendSuccess(res, data);
    } catch (error: any) {
      if (error.name === 'ZodError') {
        return sendError(res, 'VALIDATION_ERROR', error.errors[0]?.message || 'Invalid input', 400);
      }
      return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
    }
  }
);

/**
 * @openapi
 * /client/management/{clientId}/requests:
 *   get:
 *     tags:
 *       - Client Portal Management
 *     summary: View client requests (Manager Only)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: clientId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: List of client requests
 */
clientPortalRouter.get(
  '/management/:clientId/requests',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response) => {
    try {
      const data = await clientPortalService.getManagerClientRequests(req.params.clientId);
      return sendSuccess(res, data);
    } catch (error: any) {
      return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
    }
  }
);

/**
 * @openapi
 * /client/management/requests/{requestId}/reply:
 *   post:
 *     tags:
 *       - Client Portal Management
 *     summary: Reply to a client request and mark Done (Manager Only)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: requestId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - reply
 *             properties:
 *               reply:
 *                 type: string
 *               mark_done:
 *                 type: boolean
 *                 default: false
 *               status:
 *                 type: string
 *                 enum: [open, in_progress, done]
 *     responses:
 *       200:
 *         description: Reply submitted
 */
clientPortalRouter.post(
  '/management/requests/:requestId/reply',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response) => {
    try {
      const input = managerReplyRequestSchema.parse(req.body);
      const data = await clientPortalService.replyToClientRequest(
        req.params.requestId,
        input,
        req.user!.id
      );
      return sendSuccess(res, data);
    } catch (error: any) {
      if (error.name === 'ZodError') {
        return sendError(res, 'VALIDATION_ERROR', error.errors[0]?.message || 'Invalid input', 400);
      }
      return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
    }
  }
);

/**
 * @openapi
 * /client/management/{clientId}/access-logs:
 *   get:
 *     tags:
 *       - Client Portal Management
 *     summary: View client access logs (Manager Only)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: clientId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Client access logs
 */
clientPortalRouter.get(
  '/management/:clientId/access-logs',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response) => {
    try {
      const data = await clientPortalService.getManagerClientAccessLogs(req.params.clientId);
      return sendSuccess(res, data);
    } catch (error: any) {
      return sendError(res, error.code || 'INTERNAL_ERROR', error.message, error.statusCode || 500);
    }
  }
);
