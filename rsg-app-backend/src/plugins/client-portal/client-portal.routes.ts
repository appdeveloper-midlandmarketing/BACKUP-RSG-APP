import { Router, Request, Response } from 'express';
import { clientPortalService } from './client-portal.service';
import { authenticateClient } from './client-portal.middleware';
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
 * /client/reports/monthly:
 *   get:
 *     tags:
 *       - Client Portal
 *     summary: Download executive monthly report (PDF or Excel)
 *     description: >
 *       Generates executive monthly report for client branches using approved or locked
 *       timesheet hours only (labeled "Approved hours only"). Saves access log.
 *       Omits all pay rates, correction reasons, leave/sick details, phone numbers, IDs, and licence details.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: month
 *         schema:
 *           type: string
 *           example: "2026-11"
 *       - in: query
 *         name: format
 *         schema:
 *           type: string
 *           enum: [pdf, excel]
 *           default: pdf
 *     responses:
 *       200:
 *         description: Report file stream (PDF or XLSX, Approved hours only)
 */
clientPortalRouter.get('/reports/monthly', authenticateClient, async (req: Request, res: Response) => {
  try {
    const input = clientMonthlyReportSchema.parse(req.query);
    const { buffer, filename, contentType } = await clientPortalService.getMonthlyReport(
      req.client!.id,
      input,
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
