import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth';
import { sendError, sendSuccess } from '../../utils/response';
import { leaveUpload } from './leave.upload';
import { leaveService } from './leave.service';
import {
  createLeaveRequestSchema,
  createManagerLeaveRequestSchema,
  approveLeaveRequestSchema,
  rejectLeaveRequestSchema,
  updateLeaveBalanceSchema,
  createLeaveTypeSchema,
  updateLeaveTypeSchema,
  listLeaveRequestsQuerySchema,
  calendarQuerySchema,
  availableGuardsQuerySchema,
  clashCheckQuerySchema,
} from './leave.validation';

const cancelLeaveSchema = z.object({
  cancellation_reason: z.string().max(1000).optional().nullable(),
});

const listBalancesQuerySchema = z.object({
  branch_id: z.string().optional(),
  year: z.coerce.number().int().optional(),
  search: z.string().optional(),
});

export const leaveRouter = Router();

/**
 * @openapi
 * tags:
 *   name: Leave Management
 *   description: Guard leave requests, entitlement balances, rota clash detection, shift exclusion, manager approvals, and calendar views
 */

// ──────────────────────────────────────────────────────────────────────────
// GUARD & GENERAL ENDPOINTS
// ──────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /leave/types:
 *   get:
 *     tags:
 *       - Leave Management
 *     summary: List leave types with current user's entitlement balance
 *     description: Returns active leave types and the requesting user's balance details (entitlement, used, pending, remaining) for the current year.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of leave types with user balances
 *       401:
 *         description: Unauthorized
 */
leaveRouter.get('/types', authenticate, async (req: Request, res: Response) => {
  try {
    const year = req.query.year ? Number(req.query.year) : undefined;
    const types = await leaveService.getLeaveTypesWithUserBalance(req.user!.id, year);
    return sendSuccess(res, types);
  } catch (err: any) {
    return sendError(res, err.code || 'INTERNAL_ERROR', err.message || 'Failed to fetch leave types', err.statusCode || 500);
  }
});

/**
 * @openapi
 * /leave/requests:
 *   post:
 *     tags:
 *       - Leave Management
 *     summary: Apply for leave (Guard)
 *     description: Submit a new leave request. Checks balance, minimum notice, date bounds, and overlapping requests. Clashing shifts are flagged for manager review.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required:
 *               - leave_type_id
 *               - start_date
 *               - end_date
 *             properties:
 *               request_id:
 *                 type: string
 *               leave_type_id:
 *                 type: string
 *               start_date:
 *                 type: string
 *                 example: "2026-12-01"
 *               end_date:
 *                 type: string
 *                 example: "2026-12-05"
 *               is_half_day:
 *                 type: boolean
 *               half_day_period:
 *                 type: string
 *                 enum: [morning, afternoon]
 *               reason:
 *                 type: string
 *               file:
 *                 type: string
 *                 format: binary
 *     responses:
 *       201:
 *         description: Leave request submitted successfully
 *       400:
 *         description: Validation error, insufficient balance, invalid notice, or overlap
 */
leaveRouter.post(
  '/requests',
  authenticate,
  leaveUpload.single('file'),
  async (req: Request, res: Response) => {
    try {
      if (req.body.is_half_day !== undefined) {
        req.body.is_half_day = req.body.is_half_day === 'true' || req.body.is_half_day === true;
      }
      const validated = createLeaveRequestSchema.parse(req.body);
      const user = {
        id: req.user!.id,
        name: req.user!.name,
        role: req.user!.role,
        branch_id: req.user!.branch_id,
      };
      const result = await leaveService.createLeaveRequest(user, validated, req.file);
      return sendSuccess(res, result, 201);
    } catch (err: any) {
      if (err.name === 'ZodError') {
        return sendError(res, 'VALIDATION_ERROR', err.errors.map((e: any) => e.message).join(', '), 400);
      }
      return sendError(res, err.code || 'INTERNAL_ERROR', err.message || 'Failed to submit leave request', err.statusCode || 500);
    }
  }
);

/**
 * @openapi
 * /leave/my-requests:
 *   get:
 *     tags:
 *       - Leave Management
 *     summary: List current user's leave requests (Guard)
 *     description: Retrieve all leave requests submitted by or created for the authenticated guard.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of personal leave requests
 */
leaveRouter.get('/my-requests', authenticate, async (req: Request, res: Response) => {
  try {
    const user = {
      id: req.user!.id,
      role: req.user!.role,
      branch_id: req.user!.branch_id,
    };
    const result = await leaveService.listLeaveRequests(user, { user_id: req.user!.id, page: 1, limit: 100 });
    return sendSuccess(res, result.requests);
  } catch (err: any) {
    return sendError(res, err.code || 'INTERNAL_ERROR', err.message || 'Failed to fetch personal leave requests', err.statusCode || 500);
  }
});

/**
 * @openapi
 * /leave/requests/{id}/cancel:
 *   post:
 *     tags:
 *       - Leave Management
 *     summary: Cancel a leave request (Guard or Manager)
 *     description: Guards can cancel their own pending requests, or approved requests before start date. Reverses balance deductions and restores excluded shift days.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               cancellation_reason:
 *                 type: string
 *     responses:
 *       200:
 *         description: Leave request cancelled successfully
 *       400:
 *         description: Request cannot be cancelled (e.g. past start date)
 */
leaveRouter.post('/requests/:id/cancel', authenticate, async (req: Request, res: Response) => {
  try {
    const validated = cancelLeaveSchema.parse(req.body || {});
    const user = {
      id: req.user!.id,
      name: req.user!.name,
      role: req.user!.role,
    };
    const result = await leaveService.cancelLeaveRequest(user, req.params.id, validated.cancellation_reason || undefined);
    return sendSuccess(res, result);
  } catch (err: any) {
    if (err.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', err.errors.map((e: any) => e.message).join(', '), 400);
    }
    return sendError(res, err.code || 'INTERNAL_ERROR', err.message || 'Failed to cancel leave request', err.statusCode || 500);
  }
});

// ──────────────────────────────────────────────────────────────────────────
// MANAGER & PORTAL ENDPOINTS
// ──────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /leave/calendar:
 *   get:
 *     tags:
 *       - Leave Management
 *     summary: Leave calendar view by branch
 *     description: View who is on approved or pending leave across a branch during a specific month or date range.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: month
 *         schema:
 *           type: integer
 *           example: 12
 *       - in: query
 *         name: year
 *         schema:
 *           type: integer
 *           example: 2026
 *       - in: query
 *         name: start_date
 *         schema:
 *           type: string
 *           example: "2026-12-01"
 *       - in: query
 *         name: end_date
 *         schema:
 *           type: string
 *           example: "2026-12-31"
 *     responses:
 *       200:
 *         description: Array of calendar leave entries
 */
leaveRouter.get('/calendar', authenticate, async (req: Request, res: Response) => {
  try {
    const validated = calendarQuerySchema.parse(req.query);
    const user = {
      role: req.user!.role,
      branch_id: req.user!.branch_id,
    };
    const calendar = await leaveService.getLeaveCalendar(user, validated);
    return sendSuccess(res, calendar);
  } catch (err: any) {
    if (err.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', err.errors.map((e: any) => e.message).join(', '), 400);
    }
    return sendError(res, err.code || 'INTERNAL_ERROR', err.message || 'Failed to fetch leave calendar', err.statusCode || 500);
  }
});

/**
 * @openapi
 * /leave/requests:
 *   get:
 *     tags:
 *       - Leave Management
 *     summary: List leave requests for management review
 *     description: Filter leave requests by status, branch, guard, date range, and leave type.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [pending, approved, rejected, cancelled, all]
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: user_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: type
 *         schema:
 *           type: string
 *       - in: query
 *         name: start_date
 *         schema:
 *           type: string
 *       - in: query
 *         name: end_date
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Filtered leave requests list
 */
leaveRouter.get('/requests', authenticate, requireRole('manager'), async (req: Request, res: Response) => {
  try {
    const validated = listLeaveRequestsQuerySchema.parse(req.query);
    const user = {
      id: req.user!.id,
      role: req.user!.role,
      branch_id: req.user!.branch_id,
    };
    const result = await leaveService.listLeaveRequests(user, validated);
    return sendSuccess(res, result);
  } catch (err: any) {
    if (err.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', err.errors.map((e: any) => e.message).join(', '), 400);
    }
    return sendError(res, err.code || 'INTERNAL_ERROR', err.message || 'Failed to fetch leave requests', err.statusCode || 500);
  }
});

/**
 * @openapi
 * /leave/available-guards:
 *   get:
 *     tags:
 *       - Leave Management
 *     summary: List guards without shifts on a given date (Manager)
 *     description: Returns active guards who do not have any scheduled shift assignment and are not on approved leave on the specified date.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: date
 *         required: true
 *         schema:
 *           type: string
 *           example: "2026-11-26"
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: exclude_user_id
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: List of available guards without shifts
 */
leaveRouter.get('/available-guards', authenticate, requireRole('manager'), async (req: Request, res: Response) => {
  try {
    const validated = availableGuardsQuerySchema.parse(req.query);
    const guards = await leaveService.getAvailableGuardsForDate(validated);
    return sendSuccess(res, guards);
  } catch (err: any) {
    if (err.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', err.errors.map((e: any) => e.message).join(', '), 400);
    }
    return sendError(res, err.code || 'INTERNAL_ERROR', err.message || 'Failed to fetch available guards', err.statusCode || 500);
  }
});

/**
 * @openapi
 * /leave/clash-check:
 *   get:
 *     tags:
 *       - Leave Management
 *     summary: Check clashing shifts for a guard over a date range (Manager)
 *     description: Returns any shift assignments that clash with the specified date range for a guard.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: user_id
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: start_date
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: end_date
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: List of clashing shifts
 */
leaveRouter.get('/clash-check', authenticate, requireRole('manager'), async (req: Request, res: Response) => {
  try {
    const validated = clashCheckQuerySchema.parse(req.query);
    const clashes = await leaveService.findClashingShifts(validated.user_id, validated.start_date, validated.end_date);
    return sendSuccess(res, clashes);
  } catch (err: any) {
    if (err.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', err.errors.map((e: any) => e.message).join(', '), 400);
    }
    return sendError(res, err.code || 'INTERNAL_ERROR', err.message || 'Failed to check clashing shifts', err.statusCode || 500);
  }
});

/**
 * @openapi
 * /leave/requests/{id}:
 *   get:
 *     tags:
 *       - Leave Management
 *     summary: Get single leave request details
 *     description: Retrieve full details including clashing shifts and immutable audit history.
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
 *         description: Detailed leave request object
 *       404:
 *         description: Request not found
 */
leaveRouter.get('/requests/:id', authenticate, async (req: Request, res: Response) => {
  try {
    const user = {
      id: req.user!.id,
      role: req.user!.role,
      branch_id: req.user!.branch_id,
    };
    const request = await leaveService.getLeaveRequestById(user, req.params.id);
    return sendSuccess(res, request);
  } catch (err: any) {
    return sendError(res, err.code || 'INTERNAL_ERROR', err.message || 'Failed to fetch leave request', err.statusCode || 500);
  }
});

/**
 * @openapi
 * /leave/requests/{id}/approve:
 *   post:
 *     tags:
 *       - Leave Management
 *     summary: Approve leave request (Manager)
 *     description: Approves request, excludes shift dates from rota, deducts balance, and triggers uncovered shift alerts.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               manager_note:
 *                 type: string
 *               replacements:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     assignment_id:
 *                       type: string
 *                     shift_id:
 *                       type: string
 *                     date:
 *                       type: string
 *                     replacement_user_id:
 *                       type: string
 *     responses:
 *       200:
 *         description: Leave request approved
 */
leaveRouter.post('/requests/:id/approve', authenticate, requireRole('manager'), async (req: Request, res: Response) => {
  try {
    const validated = approveLeaveRequestSchema.parse(req.body || {});
    const manager = {
      id: req.user!.id,
      name: req.user!.name,
      role: req.user!.role,
    };
    const result = await leaveService.approveLeaveRequest(manager, req.params.id, validated);
    return sendSuccess(res, result);
  } catch (err: any) {
    if (err.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', err.errors.map((e: any) => e.message).join(', '), 400);
    }
    return sendError(res, err.code || 'INTERNAL_ERROR', err.message || 'Failed to approve leave request', err.statusCode || 500);
  }
});

/**
 * @openapi
 * /leave/requests/{id}/reject:
 *   post:
 *     tags:
 *       - Leave Management
 *     summary: Reject leave request (Manager)
 *     description: Rejects request with a mandatory reason note and releases pending days back to balance.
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
 *                 example: "Insufficient staffing on critical client site"
 *     responses:
 *       200:
 *         description: Leave request rejected
 */
leaveRouter.post('/requests/:id/reject', authenticate, requireRole('manager'), async (req: Request, res: Response) => {
  try {
    const validated = rejectLeaveRequestSchema.parse(req.body || {});
    const manager = {
      id: req.user!.id,
      name: req.user!.name,
      role: req.user!.role,
    };
    const result = await leaveService.rejectLeaveRequest(manager, req.params.id, validated);
    return sendSuccess(res, result);
  } catch (err: any) {
    if (err.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', err.errors.map((e: any) => e.message).join(', '), 400);
    }
    return sendError(res, err.code || 'INTERNAL_ERROR', err.message || 'Failed to reject leave request', err.statusCode || 500);
  }
});

/**
 * @openapi
 * /leave/manager-requests:
 *   post:
 *     tags:
 *       - Leave Management
 *     summary: Add leave for a guard (Manager)
 *     description: Allows managers to directly record leave for an employee (e.g. sick call or emergency leave), marked "added by manager".
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required:
 *               - user_id
 *               - leave_type_id
 *               - start_date
 *               - end_date
 *             properties:
 *               request_id:
 *                 type: string
 *               user_id:
 *                 type: string
 *               leave_type_id:
 *                 type: string
 *               start_date:
 *                 type: string
 *               end_date:
 *                 type: string
 *               is_half_day:
 *                 type: boolean
 *               half_day_period:
 *                 type: string
 *               reason:
 *                 type: string
 *               manager_note:
 *                 type: string
 *               pre_approved:
 *                 type: boolean
 *                 default: true
 *               file:
 *                 type: string
 *                 format: binary
 *     responses:
 *       201:
 *         description: Manager leave created
 */
leaveRouter.post(
  '/manager-requests',
  authenticate,
  requireRole('manager'),
  leaveUpload.single('file'),
  async (req: Request, res: Response) => {
    try {
      if (req.body.is_half_day !== undefined) {
        req.body.is_half_day = req.body.is_half_day === 'true' || req.body.is_half_day === true;
      }
      if (req.body.pre_approved !== undefined) {
        req.body.pre_approved = req.body.pre_approved === 'true' || req.body.pre_approved === true;
      }
      if (typeof req.body.replacements === 'string') {
        try {
          req.body.replacements = JSON.parse(req.body.replacements);
        } catch {
          return sendError(res, 'VALIDATION_ERROR', 'Invalid replacements JSON format', 400);
        }
      }
      const validated = createManagerLeaveRequestSchema.parse(req.body);
      const manager = {
        id: req.user!.id,
        name: req.user!.name,
        role: req.user!.role,
      };
      const result = await leaveService.createManagerLeaveRequest(manager, validated, req.file);
      return sendSuccess(res, result, 201);
    } catch (err: any) {
      if (err.name === 'ZodError') {
        return sendError(res, 'VALIDATION_ERROR', err.errors.map((e: any) => e.message).join(', '), 400);
      }
      return sendError(res, err.code || 'INTERNAL_ERROR', err.message || 'Failed to create manager leave', err.statusCode || 500);
    }
  }
);

/**
 * @openapi
 * /leave/balances:
 *   get:
 *     tags:
 *       - Leave Management
 *     summary: List employee leave entitlement balances (Manager)
 *     description: Retrieve yearly leave entitlements, used, pending, and remaining days for all employees in a branch.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: year
 *         schema:
 *           type: integer
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: List of employee balances grouped by user and leave type
 */
leaveRouter.get('/balances', authenticate, requireRole('manager'), async (req: Request, res: Response) => {
  try {
    const validated = listBalancesQuerySchema.parse(req.query);
    const manager = {
      role: req.user!.role,
      branch_id: req.user!.branch_id,
    };
    const balances = await leaveService.listEmployeeBalances(manager, validated);
    return sendSuccess(res, balances);
  } catch (err: any) {
    if (err.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', err.errors.map((e: any) => e.message).join(', '), 400);
    }
    return sendError(res, err.code || 'INTERNAL_ERROR', err.message || 'Failed to fetch balances', err.statusCode || 500);
  }
});

/**
 * @openapi
 * /leave/balances/{id}:
 *   put:
 *     tags:
 *       - Leave Management
 *     summary: Update employee leave entitlement days (Manager)
 *     description: Modify the assigned entitlement days for an employee's leave balance record.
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
 *               - entitlement_days
 *             properties:
 *               entitlement_days:
 *                 type: number
 *                 example: 28
 *     responses:
 *       200:
 *         description: Entitlement balance updated
 */
leaveRouter.put('/balances/:id', authenticate, requireRole('manager'), async (req: Request, res: Response) => {
  try {
    const validated = updateLeaveBalanceSchema.parse(req.body);
    const manager = {
      id: req.user!.id,
      name: req.user!.name,
      role: req.user!.role,
    };
    const result = await leaveService.updateEmployeeBalance(manager, req.params.id, validated);
    return sendSuccess(res, result);
  } catch (err: any) {
    if (err.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', err.errors.map((e: any) => e.message).join(', '), 400);
    }
    return sendError(res, err.code || 'INTERNAL_ERROR', err.message || 'Failed to update balance', err.statusCode || 500);
  }
});

/**
 * @openapi
 * /leave/settings/types:
 *   get:
 *     tags:
 *       - Leave Management
 *     summary: List all leave types for configuration (Manager)
 *     description: Returns complete leave types list with metadata for management settings.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: All leave types
 */
leaveRouter.get('/settings/types', authenticate, requireRole('manager'), async (req: Request, res: Response) => {
  try {
    const types = await leaveService.listLeaveTypes();
    return sendSuccess(res, types);
  } catch (err: any) {
    return sendError(res, err.code || 'INTERNAL_ERROR', err.message || 'Failed to fetch settings leave types', err.statusCode || 500);
  }
});

/**
 * @openapi
 * /leave/settings/types:
 *   post:
 *     tags:
 *       - Leave Management
 *     summary: Create new leave type (Manager)
 *     description: Define a new leave type category with notice requirements and balance rules.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *               - label
 *             properties:
 *               name:
 *                 type: string
 *                 example: study
 *               label:
 *                 type: string
 *                 example: Study Leave
 *               description:
 *                 type: string
 *               needs_balance:
 *                 type: boolean
 *                 default: true
 *               attachment_allowed:
 *                 type: boolean
 *                 default: false
 *               minimum_notice_days:
 *                 type: integer
 *                 default: 7
 *     responses:
 *       201:
 *         description: Leave type created
 */
leaveRouter.post('/settings/types', authenticate, requireRole('manager'), async (req: Request, res: Response) => {
  try {
    const validated = createLeaveTypeSchema.parse(req.body);
    const manager = { role: req.user!.role };
    const result = await leaveService.createLeaveType(manager, validated);
    return sendSuccess(res, result, 201);
  } catch (err: any) {
    if (err.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', err.errors.map((e: any) => e.message).join(', '), 400);
    }
    return sendError(res, err.code || 'INTERNAL_ERROR', err.message || 'Failed to create leave type', err.statusCode || 500);
  }
});

/**
 * @openapi
 * /leave/settings/types/{id}:
 *   put:
 *     tags:
 *       - Leave Management
 *     summary: Update existing leave type (Manager)
 *     description: Update label, description, notice days, or active state of a leave type.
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
 *             properties:
 *               label:
 *                 type: string
 *               description:
 *                 type: string
 *               needs_balance:
 *                 type: boolean
 *               attachment_allowed:
 *                 type: boolean
 *               minimum_notice_days:
 *                 type: integer
 *               is_active:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Leave type updated
 */
leaveRouter.put('/settings/types/:id', authenticate, requireRole('manager'), async (req: Request, res: Response) => {
  try {
    const validated = updateLeaveTypeSchema.parse(req.body);
    const manager = { role: req.user!.role };
    const result = await leaveService.updateLeaveType(manager, req.params.id, validated);
    return sendSuccess(res, result);
  } catch (err: any) {
    if (err.name === 'ZodError') {
      return sendError(res, 'VALIDATION_ERROR', err.errors.map((e: any) => e.message).join(', '), 400);
    }
    return sendError(res, err.code || 'INTERNAL_ERROR', err.message || 'Failed to update leave type', err.statusCode || 500);
  }
});
