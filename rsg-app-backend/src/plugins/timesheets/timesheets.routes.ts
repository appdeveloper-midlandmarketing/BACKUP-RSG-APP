import { Router, Request, Response } from 'express';
import { authenticate, branchScope, requireRole } from '../../middleware/auth';
import { sendError, sendSuccess } from '../../utils/response';
import { timesheetsService, type ActorContext } from './timesheets.service';
import {
  approveCorrectionSchema,
  approveTimesheetSchema,
  bulkApproveTimesheetsSchema,
  createCorrectionSchema,
  exportTimesheetsQuerySchema,
  listCorrectionsQuerySchema,
  listTimesheetsQuerySchema,
  lockTimesheetSchema,
  myTimesheetQuerySchema,
  rejectCorrectionSchema,
  submitMyTimesheetSchema,
  submitTimesheetSchema,
  unlockTimesheetSchema,
} from './timesheets.validation';

export const timesheetsRouter = Router();

const toActor = (req: Request): ActorContext => ({
  id: req.user!.id,
  name: req.user!.name,
  role: req.user!.role,
  branch_id: req.user!.branch_id,
  managerial_access: req.user!.managerial_access,
});

const handleRouteError = (res: Response, err: any, fallbackMessage: string) => {
  if (err?.name === 'ZodError') {
    const msg = (err.issues || err.errors || []).map((e: any) => e.message).join(', ');
    return sendError(res, 'VALIDATION_ERROR', msg || 'Invalid input parameters', 400);
  }
  return sendError(
    res,
    err?.code || 'INTERNAL_ERROR',
    err?.message || fallbackMessage,
    err?.statusCode || 500
  );
};

/**
 * @openapi
 * tags:
 *   name: Timesheets
 *   description: Weekly guard timesheets built from attendance, DST-safe branch timezones, corrections, approvals, locking, history, and CSV/Excel exports
 */

// ──────────────────────────────────────────────────────────────────────────
// GUARD ENDPOINTS
// ──────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /timesheets/my:
 *   get:
 *     tags:
 *       - Timesheets
 *     summary: Get my weekly timesheet (Guard)
 *     description: Automatically builds or refreshes (if open) the authenticated guard's weekly timesheet from attendance, shift assignments, and approved leave records. Dates are plain YYYY-MM-DD and shift/check times are in the branch timezone.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: week_start
 *         schema:
 *           type: string
 *           example: "2026-11-23"
 *         description: Any plain YYYY-MM-DD date within the target Monday-Sunday week (defaults to current week).
 *     responses:
 *       200:
 *         description: Guard's weekly timesheet with daily rows, corrections, and history
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 id: "ts-uuid-001"
 *                 user_id: "user-guard-001"
 *                 branch_timezone: "Europe/London"
 *                 week_start: "2026-11-23"
 *                 week_end: "2026-11-29"
 *                 status: "open"
 *                 total_planned_hours: 40
 *                 total_actual_hours: 39.5
 *                 total_overtime_hours: 1.5
 *                 total_leave_days: 0
 *                 missing_checkout_count: 0
 *                 system_checkout_count: 1
 *                 days: []
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
timesheetsRouter.get('/my', authenticate, async (req: Request, res: Response) => {
  try {
    const query = myTimesheetQuerySchema.parse(req.query);
    const timesheet = await timesheetsService.getMyTimesheet(toActor(req), query.week_start);
    return sendSuccess(res, timesheet);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to load weekly timesheet');
  }
});

/**
 * @openapi
 * /timesheets/my/submit:
 *   post:
 *     tags:
 *       - Timesheets
 *     summary: Submit my weekly timesheet for approval (Guard)
 *     description: Submits an open weekly timesheet for managerial review. Idempotent via request_id.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               week_start:
 *                 type: string
 *                 example: "2026-11-23"
 *               note:
 *                 type: string
 *                 example: "All shifts verified for week"
 *               request_id:
 *                 type: string
 *                 example: "req-ts-submit-001"
 *           example:
 *             week_start: "2026-11-23"
 *             note: "All shifts verified for week"
 *             request_id: "req-ts-submit-001"
 *     responses:
 *       200:
 *         description: Timesheet submitted successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 id: "ts-uuid-001"
 *                 status: "submitted"
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       409:
 *         $ref: '#/components/responses/Conflict'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
timesheetsRouter.post('/my/submit', authenticate, async (req: Request, res: Response) => {
  try {
    const body = submitMyTimesheetSchema.parse(req.body || {});
    const timesheet = await timesheetsService.submitMyTimesheet(toActor(req), body.week_start, {
      note: body.note,
      request_id: body.request_id,
    });
    return sendSuccess(res, timesheet);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to submit timesheet');
  }
});

/**
 * @openapi
 * /timesheets/my/corrections:
 *   get:
 *     tags:
 *       - Timesheets
 *     summary: List my timesheet correction requests (Guard)
 *     description: Retrieves all correction requests submitted by the authenticated guard.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [all, pending, approved, rejected]
 *       - in: query
 *         name: week_start
 *         schema:
 *           type: string
 *           example: "2026-11-23"
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           example: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           example: 50
 *     responses:
 *       200:
 *         description: List of the guard's correction requests
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 corrections:
 *                   - id: "corr-uuid-001"
 *                     work_date: "2026-11-24"
 *                     requested_check_in: "08:00"
 *                     requested_check_out: "16:30"
 *                     reason: "Forgot to tap check-out at gate"
 *                     status: "pending"
 *                 total: 1
 *                 page: 1
 *                 limit: 50
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
timesheetsRouter.get('/my/corrections', authenticate, async (req: Request, res: Response) => {
  try {
    const query = listCorrectionsQuerySchema.parse(req.query);
    const result = await timesheetsService.getMyCorrections(toActor(req), query);
    return sendSuccess(res, result);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to fetch personal corrections');
  }
});

/**
 * @openapi
 * /timesheets/corrections:
 *   post:
 *     tags:
 *       - Timesheets
 *     summary: Request a timesheet correction for a day (Guard)
 *     description: Guard submits requested check-in/out times (HH:mm in branch timezone) and a mandatory reason. Never edits the original attendance record; approved corrections update only the timesheet. Blocked if timesheet is approved or locked.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - date
 *               - requested_check_in
 *               - requested_check_out
 *               - reason
 *             properties:
 *               timesheet_id:
 *                 type: string
 *               timesheet_day_id:
 *                 type: string
 *               date:
 *                 type: string
 *                 example: "2026-11-24"
 *               requested_check_in:
 *                 type: string
 *                 example: "08:00"
 *               requested_check_out:
 *                 type: string
 *                 example: "16:30"
 *               requested_break_minutes:
 *                 type: integer
 *                 example: 0
 *               requested_lunch_deduction_minutes:
 *                 type: integer
 *                 nullable: true
 *               reason:
 *                 type: string
 *                 example: "Phone battery died before clock-out at 16:30"
 *               request_id:
 *                 type: string
 *                 example: "req-corr-20261124-01"
 *           example:
 *             date: "2026-11-24"
 *             requested_check_in: "08:00"
 *             requested_check_out: "16:30"
 *             requested_break_minutes: 0
 *             reason: "Phone battery died before clock-out at 16:30"
 *             request_id: "req-corr-20261124-01"
 *     responses:
 *       201:
 *         description: Correction request submitted
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 id: "corr-uuid-001"
 *                 work_date: "2026-11-24"
 *                 requested_check_in: "08:00"
 *                 requested_check_out: "16:30"
 *                 status: "pending"
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       409:
 *         $ref: '#/components/responses/Conflict'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
timesheetsRouter.post('/corrections', authenticate, async (req: Request, res: Response) => {
  try {
    const body = createCorrectionSchema.parse(req.body);
    const correction = await timesheetsService.requestCorrection(toActor(req), body);
    return sendSuccess(res, correction, 201);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to submit timesheet correction');
  }
});

// ──────────────────────────────────────────────────────────────────────────
// MANAGER ENDPOINTS (Role + Branch Scope Checked)
// ──────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /timesheets:
 *   get:
 *     tags:
 *       - Timesheets
 *     summary: List weekly timesheets (Manager)
 *     description: Automatically builds/syncs open timesheets from attendance, rota, and leave for the chosen week, branch, and employee. Branch-scoped for branch managers.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: week_start
 *         schema:
 *           type: string
 *           example: "2026-11-23"
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: user_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [all, open, submitted, approved, locked]
 *     responses:
 *       200:
 *         description: Weekly timesheets list with branch summary totals
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 week_start: "2026-11-23"
 *                 week_end: "2026-11-29"
 *                 timesheets: []
 *                 summary:
 *                   total_count: 5
 *                   open_count: 2
 *                   submitted_count: 1
 *                   approved_count: 1
 *                   locked_count: 1
 *                   total_planned_hours: 200
 *                   total_actual_hours: 196.5
 *                   total_overtime_hours: 4.5
 *                   total_leave_days: 1
 *                   total_missing_checkouts: 1
 *                   total_system_checkouts: 2
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
timesheetsRouter.get(
  '/',
  authenticate,
  requireRole('manager'),
  branchScope(),
  async (req: Request, res: Response) => {
    try {
      const query = listTimesheetsQuerySchema.parse(req.query);
      const data = await timesheetsService.listTimesheets(toActor(req), query);
      return sendSuccess(res, data);
    } catch (err: any) {
      return handleRouteError(res, err, 'Failed to list timesheets');
    }
  }
);

/**
 * @openapi
 * /timesheets/export:
 *   get:
 *     tags:
 *       - Timesheets
 *     summary: Export approved timesheets to CSV or Excel (Manager)
 *     description: Exports only approved and locked timesheets (hours only, never calculates pay) labelled "Approved hours only, not final payroll".
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: format
 *         schema:
 *           type: string
 *           enum: [csv, xlsx]
 *           default: xlsx
 *       - in: query
 *         name: week_start
 *         schema:
 *           type: string
 *           example: "2026-11-23"
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: user_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: timesheet_id
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: CSV or Excel binary download containing approved hours only
 *         content:
 *           text/csv:
 *             schema:
 *               type: string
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
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
timesheetsRouter.get(
  '/export',
  authenticate,
  requireRole('manager'),
  branchScope(),
  async (req: Request, res: Response) => {
    try {
      const query = exportTimesheetsQuerySchema.parse(req.query);
      const { buffer, contentType, filename } = await timesheetsService.exportApprovedTimesheets(
        toActor(req),
        query
      );
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.status(200).send(buffer);
    } catch (err: any) {
      return handleRouteError(res, err, 'Failed to export approved timesheets');
    }
  }
);

/**
 * @openapi
 * /timesheets/bulk-approve:
 *   post:
 *     tags:
 *       - Timesheets
 *     summary: Bulk approve all eligible timesheets for a branch week (Manager)
 *     description: Syncs and approves all open/submitted timesheets without pending corrections for the given branch and week. Idempotent via request_id.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - branch_id
 *               - week_start
 *             properties:
 *               branch_id:
 *                 type: string
 *                 example: "branch-hq-001"
 *               week_start:
 *                 type: string
 *                 example: "2026-11-23"
 *               note:
 *                 type: string
 *                 example: "Branch week verified and approved"
 *               request_id:
 *                 type: string
 *                 example: "req-bulk-approve-001"
 *           example:
 *             branch_id: "branch-hq-001"
 *             week_start: "2026-11-23"
 *             note: "Branch week verified and approved"
 *             request_id: "req-bulk-approve-001"
 *     responses:
 *       200:
 *         description: Bulk approval summary
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 branch_id: "branch-hq-001"
 *                 week_start: "2026-11-23"
 *                 week_end: "2026-11-29"
 *                 approved_count: 4
 *                 skipped_count: 1
 *                 approved_ids: ["ts-1", "ts-2", "ts-3", "ts-4"]
 *                 skipped: []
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
timesheetsRouter.post(
  '/bulk-approve',
  authenticate,
  requireRole('manager'),
  branchScope(),
  async (req: Request, res: Response) => {
    try {
      const body = bulkApproveTimesheetsSchema.parse(req.body);
      const result = await timesheetsService.bulkApproveBranchWeek(toActor(req), body);
      return sendSuccess(res, result);
    } catch (err: any) {
      return handleRouteError(res, err, 'Failed to bulk approve timesheets');
    }
  }
);

/**
 * @openapi
 * /timesheets/corrections:
 *   get:
 *     tags:
 *       - Timesheets
 *     summary: List correction requests for management review (Manager)
 *     description: Lists guard correction requests filtered by status, branch, employee, or week.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [all, pending, approved, rejected]
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: user_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: week_start
 *         schema:
 *           type: string
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: List of correction requests
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 corrections: []
 *                 total: 0
 *                 page: 1
 *                 limit: 50
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
timesheetsRouter.get(
  '/corrections',
  authenticate,
  requireRole('manager'),
  branchScope(),
  async (req: Request, res: Response) => {
    try {
      const query = listCorrectionsQuerySchema.parse(req.query);
      const result = await timesheetsService.listCorrections(toActor(req), query);
      return sendSuccess(res, result);
    } catch (err: any) {
      return handleRouteError(res, err, 'Failed to list correction requests');
    }
  }
);

/**
 * @openapi
 * /timesheets/corrections/{id}/approve:
 *   post:
 *     tags:
 *       - Timesheets
 *     summary: Approve a timesheet correction request (Manager)
 *     description: Updates ONLY the timesheet day and weekly totals; never edits the original attendance record. Blocked if the parent timesheet is locked.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               manager_note:
 *                 type: string
 *                 example: "Verified with site supervisor sign-off log"
 *               request_id:
 *                 type: string
 *                 example: "req-corr-approve-001"
 *           example:
 *             manager_note: "Verified with site supervisor sign-off log"
 *             request_id: "req-corr-approve-001"
 *     responses:
 *       200:
 *         description: Correction approved and timesheet totals recalculated
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 id: "corr-uuid-001"
 *                 status: "approved"
 *                 manager_note: "Verified with site supervisor sign-off log"
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       409:
 *         $ref: '#/components/responses/Conflict'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
timesheetsRouter.post(
  '/corrections/:id/approve',
  authenticate,
  requireRole('manager'),
  branchScope(),
  async (req: Request, res: Response) => {
    try {
      const body = approveCorrectionSchema.parse(req.body || {});
      const result = await timesheetsService.approveCorrection(toActor(req), req.params.id, body);
      return sendSuccess(res, result);
    } catch (err: any) {
      return handleRouteError(res, err, 'Failed to approve correction');
    }
  }
);

/**
 * @openapi
 * /timesheets/corrections/{id}/reject:
 *   post:
 *     tags:
 *       - Timesheets
 *     summary: Reject a timesheet correction request (Manager)
 *     description: Rejects a pending correction request with a mandatory manager note. Blocked if the parent timesheet is locked.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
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
 *               - manager_note
 *             properties:
 *               manager_note:
 *                 type: string
 *                 example: "Patrol logs show guard departed at 15:45"
 *               request_id:
 *                 type: string
 *                 example: "req-corr-reject-001"
 *           example:
 *             manager_note: "Patrol logs show guard departed at 15:45"
 *             request_id: "req-corr-reject-001"
 *     responses:
 *       200:
 *         description: Correction rejected
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 id: "corr-uuid-001"
 *                 status: "rejected"
 *                 manager_note: "Patrol logs show guard departed at 15:45"
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       409:
 *         $ref: '#/components/responses/Conflict'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
timesheetsRouter.post(
  '/corrections/:id/reject',
  authenticate,
  requireRole('manager'),
  branchScope(),
  async (req: Request, res: Response) => {
    try {
      const body = rejectCorrectionSchema.parse(req.body || {});
      const result = await timesheetsService.rejectCorrection(toActor(req), req.params.id, body);
      return sendSuccess(res, result);
    } catch (err: any) {
      return handleRouteError(res, err, 'Failed to reject correction');
    }
  }
);

/**
 * @openapi
 * /timesheets/{id}:
 *   get:
 *     tags:
 *       - Timesheets
 *     summary: Get single timesheet with days, corrections, and history
 *     description: Returns full timesheet details. Guards may view their own timesheet; managers may view timesheets within their branch scope.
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
 *         description: Detailed timesheet object
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 id: "ts-uuid-001"
 *                 status: "approved"
 *                 week_start: "2026-11-23"
 *                 week_end: "2026-11-29"
 *                 days: []
 *                 corrections: []
 *                 history: []
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
timesheetsRouter.get('/:id', authenticate, branchScope(), async (req: Request, res: Response) => {
  try {
    const timesheet = await timesheetsService.getTimesheetById(toActor(req), req.params.id);
    return sendSuccess(res, timesheet);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to fetch timesheet');
  }
});

/**
 * @openapi
 * /timesheets/{id}/history:
 *   get:
 *     tags:
 *       - Timesheets
 *     summary: Get immutable audit history for a timesheet
 *     description: Returns chronological history of every change (who, when, what, why).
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
 *         description: Immutable history entries
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 - id: "hist-001"
 *                   action: "LOCKED"
 *                   actor_name: "RSG Operations Manager"
 *                   actor_role: "manager"
 *                   previous_status: "approved"
 *                   new_status: "locked"
 *                   summary: "Timesheet locked by RSG Operations Manager"
 *                   reason: "Finalized for weekly export"
 *                   created_at: "2026-11-30T10:00:00.000Z"
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
timesheetsRouter.get('/:id/history', authenticate, branchScope(), async (req: Request, res: Response) => {
  try {
    const history = await timesheetsService.getTimesheetHistory(toActor(req), req.params.id);
    return sendSuccess(res, history);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to fetch timesheet history');
  }
});

/**
 * @openapi
 * /timesheets/{id}/submit:
 *   post:
 *     tags:
 *       - Timesheets
 *     summary: Submit an open timesheet
 *     description: Transitions an open timesheet to submitted status.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               note:
 *                 type: string
 *                 example: "Submitting week hours"
 *               request_id:
 *                 type: string
 *                 example: "req-submit-001"
 *           example:
 *             note: "Submitting week hours"
 *             request_id: "req-submit-001"
 *     responses:
 *       200:
 *         description: Timesheet submitted
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 id: "ts-uuid-001"
 *                 status: "submitted"
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       409:
 *         $ref: '#/components/responses/Conflict'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
timesheetsRouter.post('/:id/submit', authenticate, branchScope(), async (req: Request, res: Response) => {
  try {
    const body = submitTimesheetSchema.parse(req.body || {});
    const updated = await timesheetsService.submitTimesheet(toActor(req), req.params.id, body);
    return sendSuccess(res, updated);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to submit timesheet');
  }
});

/**
 * @openapi
 * /timesheets/{id}/approve:
 *   post:
 *     tags:
 *       - Timesheets
 *     summary: Approve a timesheet (Manager)
 *     description: Approves an open or submitted timesheet once no pending corrections remain.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               note:
 *                 type: string
 *                 example: "Hours verified against patrol logs"
 *               request_id:
 *                 type: string
 *                 example: "req-approve-001"
 *           example:
 *             note: "Hours verified against patrol logs"
 *             request_id: "req-approve-001"
 *     responses:
 *       200:
 *         description: Timesheet approved
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 id: "ts-uuid-001"
 *                 status: "approved"
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       409:
 *         $ref: '#/components/responses/Conflict'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
timesheetsRouter.post(
  '/:id/approve',
  authenticate,
  requireRole('manager'),
  branchScope(),
  async (req: Request, res: Response) => {
    try {
      const body = approveTimesheetSchema.parse(req.body || {});
      const updated = await timesheetsService.approveTimesheet(toActor(req), req.params.id, body);
      return sendSuccess(res, updated);
    } catch (err: any) {
      return handleRouteError(res, err, 'Failed to approve timesheet');
    }
  }
);

/**
 * @openapi
 * /timesheets/{id}/lock:
 *   post:
 *     tags:
 *       - Timesheets
 *     summary: Lock an approved timesheet (Manager)
 *     description: Locks an approved timesheet. Once locked, no edits or corrections can be applied unless unlocked with a reason.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               note:
 *                 type: string
 *                 example: "Locked for weekly export"
 *               request_id:
 *                 type: string
 *                 example: "req-lock-001"
 *           example:
 *             note: "Locked for weekly export"
 *             request_id: "req-lock-001"
 *     responses:
 *       200:
 *         description: Timesheet locked
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 id: "ts-uuid-001"
 *                 status: "locked"
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       409:
 *         $ref: '#/components/responses/Conflict'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
timesheetsRouter.post(
  '/:id/lock',
  authenticate,
  requireRole('manager'),
  branchScope(),
  async (req: Request, res: Response) => {
    try {
      const body = lockTimesheetSchema.parse(req.body || {});
      const updated = await timesheetsService.lockTimesheet(toActor(req), req.params.id, body);
      return sendSuccess(res, updated);
    } catch (err: any) {
      return handleRouteError(res, err, 'Failed to lock timesheet');
    }
  }
);

/**
 * @openapi
 * /timesheets/{id}/unlock:
 *   post:
 *     tags:
 *       - Timesheets
 *     summary: Unlock a locked timesheet with reason (Manager)
 *     description: Unlocks a locked timesheet with a mandatory reason (recorded in immutable history), returning it to open status for review or corrections.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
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
 *               - reason
 *             properties:
 *               reason:
 *                 type: string
 *                 example: "Guard provided late medical note for missed check-out"
 *               request_id:
 *                 type: string
 *                 example: "req-unlock-001"
 *           example:
 *             reason: "Guard provided late medical note for missed check-out"
 *             request_id: "req-unlock-001"
 *     responses:
 *       200:
 *         description: Timesheet unlocked and returned to open status
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 id: "ts-uuid-001"
 *                 status: "open"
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
timesheetsRouter.post(
  '/:id/unlock',
  authenticate,
  requireRole('manager'),
  branchScope(),
  async (req: Request, res: Response) => {
    try {
      const body = unlockTimesheetSchema.parse(req.body || {});
      const updated = await timesheetsService.unlockTimesheet(toActor(req), req.params.id, body);
      return sendSuccess(res, updated);
    } catch (err: any) {
      return handleRouteError(res, err, 'Failed to unlock timesheet');
    }
  }
);
