import { Router } from 'express';
import { authenticate, branchScope, requireRole } from '../../middleware/auth';
import { sendError, sendSuccess } from '../../utils/response';
import {
  listChecksQuerySchema,
  resolveAlertSchema,
  respondCheckSchema,
  updateShiftSettingsSchema,
} from './welfare-check.validation';
import { welfareCheckService } from './welfare-check.service';

const router = Router();

/**
 * @openapi
 * tags:
 *   name: Welfare Check
 *   description: Operational welfare safety checks, timers, intervals, and emergency alert escalation.
 */

/**
 * @openapi
 * /welfare-check/shifts/{shiftId}/settings:
 *   get:
 *     tags:
 *       - Welfare Check
 *     summary: Get welfare check configuration for a shift
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: shiftId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Welfare settings for the specified shift
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Shift not found
 */
router.get(
  '/shifts/:shiftId/settings',
  authenticate,
  async (req, res, next) => {
    try {
      const { shiftId } = req.params;
      const settings = await welfareCheckService.getShiftSettings(shiftId);
      return sendSuccess(res, settings);
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @openapi
 * /welfare-check/shifts/{shiftId}/settings:
 *   put:
 *     tags:
 *       - Welfare Check
 *     summary: Configure welfare check toggle and interval for a shift
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: shiftId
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
 *               - enabled
 *               - interval_minutes
 *             properties:
 *               enabled:
 *                 type: boolean
 *                 example: true
 *               interval_minutes:
 *                 type: integer
 *                 example: 60
 *     responses:
 *       200:
 *         description: Shift welfare settings updated
 *       400:
 *         description: Validation error
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Manager role required
 */
router.put(
  '/shifts/:shiftId/settings',
  authenticate,
  requireRole('manager'),
  async (req, res, next) => {
    try {
      const { shiftId } = req.params;
      const parsed = updateShiftSettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        return sendError(
          res,
          'VALIDATION_ERROR',
          parsed.error.errors.map((e) => e.message).join(', '),
          400
        );
      }

      const updated = await welfareCheckService.updateShiftSettings(
        shiftId,
        parsed.data,
        req.user!.id,
        req
      );
      return sendSuccess(res, updated);
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @openapi
 * /welfare-check/active:
 *   get:
 *     tags:
 *       - Welfare Check
 *     summary: Get currently pending welfare check for the logged-in guard
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Active welfare check or null if none pending
 *       401:
 *         description: Unauthorized
 */
router.get('/active', authenticate, async (req, res, next) => {
  try {
    const active = await welfareCheckService.getActiveCheckForUser(req.user!.id);
    return sendSuccess(res, active);
  } catch (error) {
    next(error);
  }
});

/**
 * @openapi
 * /welfare-check/respond:
 *   post:
 *     tags:
 *       - Welfare Check
 *     summary: Security officer responds "I AM SAFE" to an active welfare check
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - status
 *               - request_id
 *             properties:
 *               check_id:
 *                 type: string
 *                 example: c3a42d9e-1234-4567-89ab-cdef01234567
 *               status:
 *                 type: string
 *                 example: "I AM SAFE"
 *               lat:
 *                 type: number
 *                 example: 51.5074
 *               lng:
 *                 type: number
 *                 example: -0.1278
 *               accuracy_m:
 *                 type: number
 *                 example: 12.5
 *               device_time:
 *                 type: string
 *                 format: date-time
 *               request_id:
 *                 type: string
 *                 example: req_welfare_123456
 *     responses:
 *       200:
 *         description: Safety response successfully confirmed
 *       400:
 *         description: Invalid status or response window expired
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Check does not belong to the user
 *       404:
 *         description: Check not found
 */
router.post('/respond', authenticate, async (req, res, next) => {
  try {
    const parsed = respondCheckSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(
        res,
        'VALIDATION_ERROR',
        parsed.error.errors.map((e) => e.message).join(', '),
        400
      );
    }

    const result = await welfareCheckService.respondToCheck(
      parsed.data.check_id,
      parsed.data,
      req.user!.id,
      req
    );

    return sendSuccess(res, result);
  } catch (error) {
    next(error);
  }
});

/**
 * @openapi
 * /welfare-check/records:
 *   get:
 *     tags:
 *       - Welfare Check
 *     summary: List all welfare checks with filtering and pagination
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: shift_id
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
 *           enum: [pending, answered, missed]
 *       - in: query
 *         name: start_date
 *         schema:
 *           type: string
 *       - in: query
 *         name: end_date
 *         schema:
 *           type: string
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *     responses:
 *       200:
 *         description: Paginated welfare check records
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Manager role required
 */
router.get(
  '/records',
  authenticate,
  requireRole('manager'),
  branchScope(),
  async (req, res, next) => {
    try {
      const parsed = listChecksQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return sendError(
          res,
          'VALIDATION_ERROR',
          parsed.error.errors.map((e) => e.message).join(', '),
          400
        );
      }

      // Enforce branch scope if manager is scoped to a branch
      const branchId = req.branchId || parsed.data.branch_id;

      const result = await welfareCheckService.listChecks({
        ...parsed.data,
        branch_id: branchId,
      });

      return sendSuccess(res, {
        items: result.items,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @openapi
 * /welfare-check/attendance/{attendanceId}:
 *   get:
 *     tags:
 *       - Welfare Check
 *     summary: Get welfare checks for a specific attendance record
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: attendanceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Array of welfare checks for the given attendance
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Manager role required
 */
router.get(
  '/attendance/:attendanceId',
  authenticate,
  requireRole('manager'),
  async (req, res, next) => {
    try {
      const { attendanceId } = req.params;
      const checks = await welfareCheckService.getChecksForAttendance(attendanceId);
      return sendSuccess(res, checks);
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @openapi
 * /welfare-check/alerts/{alertId}/resolve:
 *   patch:
 *     tags:
 *       - Welfare Check
 *     summary: Resolve a welfare alert with an audited manager verification note
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: alertId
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
 *               - resolution_note
 *             properties:
 *               resolution_note:
 *                 type: string
 *                 example: "Contacted guard via radio. Battery swap completed, officer is safe."
 *     responses:
 *       200:
 *         description: Alert marked resolved with note recorded
 *       400:
 *         description: Note missing or alert already resolved
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Manager role required
 *       404:
 *         description: Alert not found
 */
router.patch(
  '/alerts/:alertId/resolve',
  authenticate,
  requireRole('manager'),
  async (req, res, next) => {
    try {
      const { alertId } = req.params;
      const parsed = resolveAlertSchema.safeParse(req.body);
      if (!parsed.success) {
        return sendError(
          res,
          'VALIDATION_ERROR',
          parsed.error.errors.map((e) => e.message).join(', '),
          400
        );
      }

      const result = await welfareCheckService.resolveWelfareAlert(
        alertId,
        parsed.data.resolution_note,
        req.user!.id,
        req
      );

      return sendSuccess(res, result);
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @openapi
 * /welfare-check/stats:
 *   get:
 *     tags:
 *       - Welfare Check
 *     summary: Summary metrics and compliance statistics for welfare checks
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Summary metrics
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Manager role required
 */
router.get('/stats', authenticate, requireRole('manager'), async (req, res, next) => {
  try {
    const branchId = req.branchId || (req.query.branch_id as string | undefined);
    const stats = await welfareCheckService.getStats(branchId);
    return sendSuccess(res, stats);
  } catch (error) {
    next(error);
  }
});

export const welfareCheckRouter = router;
