import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '../../config/prisma';
import { authenticate, branchScope, requireRole } from '../../middleware/auth';
import { sendError, sendSuccess } from '../../utils/response';
import {
  triggerSosSchema,
  acknowledgeSosSchema,
  resolveSosSchema,
  guardUpdateSchema,
  addNoteSchema,
  listSosQuerySchema,
} from './sos.validation';
import { sosService } from './sos.service';

export const sosRouter = Router();

/**
 * @openapi
 * tags:
 *   name: SOS
 *   description: Guard Emergency Panic Alerts, Escalation Queue, and Resolution Workflow
 */

/**
 * @openapi
 * /sos:
 *   post:
 *     tags:
 *       - SOS
 *     summary: Trigger an SOS panic alert
 *     description: Guard presses SOS panic button. Saves guard, shift, branch, time (UTC), GPS location, and registers a critical alert in the Alerts queue.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - lat
 *               - lng
 *             properties:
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
 *                 example: "2026-11-20T12:00:00.000Z"
 *               shift_id:
 *                 type: string
 *                 format: uuid
 *               branch_id:
 *                 type: string
 *                 format: uuid
 *               note:
 *                 type: string
 *                 example: "Immediate emergency assistance required at north gate"
 *               request_id:
 *                 type: string
 *                 example: "req-sos-102938"
 *     responses:
 *       201:
 *         description: SOS Alert triggered successfully
 *       400:
 *         description: Validation error or invalid branch
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Account suspended
 */
sosRouter.post(
  '/',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = triggerSosSchema.safeParse(req.body);
      if (!parsed.success) {
        return sendError(
          res,
          'VALIDATION_ERROR',
          'Invalid SOS alert input',
          400,
          parsed.error.flatten()
        );
      }

      const alert = await sosService.triggerSos(
        parsed.data,
        {
          id: req.user!.id,
          role: req.user!.role,
          branch_id: req.user!.branch_id,
          name: req.user!.name,
        },
        req
      );

      return sendSuccess(res, { alert, message: 'Critical SOS Alert triggered successfully' }, 201);
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @openapi
 * /sos:
 *   get:
 *     tags:
 *       - SOS
 *     summary: List SOS alerts with filters and pagination
 *     description: Retrieve list of SOS alerts filtered by branch, status (active, acknowledged, resolved), and date range.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [active, acknowledged, resolved, all]
 *       - in: query
 *         name: start_date
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: end_date
 *         schema:
 *           type: string
 *           format: date-time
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
 *         description: Paginated SOS alerts list
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden - Managerial role required
 */
sosRouter.get(
  '/',
  authenticate,
  requireRole('manager'),
  branchScope(),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = listSosQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return sendError(
          res,
          'VALIDATION_ERROR',
          'Invalid query parameters',
          400,
          parsed.error.flatten()
        );
      }

      const result = await sosService.listSos(parsed.data, req.branchId || undefined);
      return sendSuccess(res, result);
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @openapi
 * /sos/config:
 *   get:
 *     tags:
 *       - SOS
 *     summary: Get emergency control room contact info
 *     description: Returns control room phone number for direct dialer fallback and emergency contact numbers.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Emergency contact configuration
 */
sosRouter.get(
  '/config',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      let controlRoomPhone = '+44 800 002 9494';
      let branchName = 'Main Operational Hub';

      const resolved = await sosService.resolveGuardShiftAndBranch(req.user!.id, {
        userBranchId: req.user?.branch_id,
        allowAnyBranchFallback: false,
      });

      if (resolved.branchId) {
        const branch = await prisma.branch.findUnique({
          where: { id: resolved.branchId },
          include: { client: true },
        });
        if (branch) {
          branchName = branch.name;
          controlRoomPhone =
            branch.client?.contact_phone || branch.client?.billing_phone || controlRoomPhone;
        }
      }

      return sendSuccess(res, {
        control_room_phone: controlRoomPhone,
        emergency_services_number: '999',
        branch_name: branchName,
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @openapi
 * /sos/active:
 *   get:
 *     tags:
 *       - SOS
 *     summary: Live active SOS count and summary
 *     description: Fast endpoint for portal real-time top banner and Dashboard live count. Returns active (unacknowledged) alerts.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Active SOS summary
 *       401:
 *         description: Unauthorized
 */
sosRouter.get(
  '/active',
  authenticate,
  branchScope(),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const summary = await sosService.getActiveSummary(req.branchId || undefined);
      return sendSuccess(res, summary);
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @openapi
 * /sos/{id}:
 *   get:
 *     tags:
 *       - SOS
 *     summary: Get single SOS alert details with complete history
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
 *         description: Full SOS alert details including guard info, map coordinates, and step-by-step history
 *       404:
 *         description: SOS alert not found
 */
sosRouter.get(
  '/:id',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const alert = await sosService.getSosById(id);
      if (!alert) {
        return sendError(res, 'SOS_NOT_FOUND', `SOS Alert '${id}' was not found`, 404);
      }

      // Employees can only view their own SOS alerts
      const isManager = req.user!.role === 'manager' || req.user!.managerial_access === true || req.user!.role === 'admin';
      if (!isManager && alert.user_id !== req.user!.id) {
        return sendError(res, 'FORBIDDEN', 'Access forbidden', 403);
      }

      return sendSuccess(res, { alert });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @openapi
 * /sos/{id}/acknowledge:
 *   patch:
 *     tags:
 *       - SOS
 *     summary: Acknowledge an SOS alert
 *     description: Manager acknowledges the SOS emergency. Stops siren and records manager identity and timestamp in history.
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
 *               note:
 *                 type: string
 *                 example: "Operations room acknowledges, contacting response unit"
 *     responses:
 *       200:
 *         description: SOS Alert acknowledged
 *       400:
 *         description: Alert already resolved
 *       403:
 *         description: Forbidden - Managerial role required
 *       404:
 *         description: SOS alert not found
 */
sosRouter.patch(
  '/:id/acknowledge',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const parsed = acknowledgeSosSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return sendError(res, 'VALIDATION_ERROR', 'Invalid input', 400, parsed.error.flatten());
      }

      const alert = await sosService.acknowledgeSos(id, parsed.data, req.user!.id, req);
      return sendSuccess(res, { alert, message: 'SOS alert acknowledged successfully' });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @openapi
 * /sos/{id}/resolve:
 *   patch:
 *     tags:
 *       - SOS
 *     summary: Resolve an SOS alert with mandatory action note
 *     description: Only a manager can resolve an SOS alert, providing a mandatory note explaining what action was taken.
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
 *               - note
 *             properties:
 *               note:
 *                 type: string
 *                 example: "Patrol supervisor arrived at scene. Confirmed site secure and guard safe. No emergency services required."
 *     responses:
 *       200:
 *         description: SOS Alert resolved
 *       400:
 *         description: Missing note or alert already resolved
 *       403:
 *         description: Forbidden - Managerial role required
 *       404:
 *         description: SOS alert not found
 */
sosRouter.patch(
  '/:id/resolve',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const parsed = resolveSosSchema.safeParse(req.body);
      if (!parsed.success) {
        return sendError(
          res,
          'VALIDATION_ERROR',
          'Resolution note is required to resolve an SOS alert',
          400,
          parsed.error.flatten()
        );
      }

      const alert = await sosService.resolveSos(id, parsed.data, req.user!.id, req);
      return sendSuccess(res, { alert, message: 'SOS alert marked as resolved' });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @openapi
 * /sos/{id}/guard-update:
 *   post:
 *     tags:
 *       - SOS
 *     summary: Guard safety update ("I'm safe now / False alarm")
 *     description: Guard adds safety confirmation or notes a false alarm. A manager must still close the alert.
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
 *               - status_type
 *             properties:
 *               status_type:
 *                 type: string
 *                 enum: [safe, false_alarm]
 *                 example: "safe"
 *               note:
 *                 type: string
 *                 example: "Situation de-escalated, suspect left premises. All clear."
 *     responses:
 *       200:
 *         description: Guard safety status recorded
 *       400:
 *         description: Validation error or alert already resolved
 *       404:
 *         description: SOS alert not found
 */
sosRouter.post(
  '/:id/guard-update',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const parsed = guardUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        return sendError(res, 'VALIDATION_ERROR', 'Invalid input', 400, parsed.error.flatten());
      }

      const alert = await sosService.guardUpdate(id, parsed.data, req.user!.id, req);
      return sendSuccess(res, {
        alert,
        message: 'Guard safety status recorded. Alert remains open until closed by manager.',
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @openapi
 * /sos/{id}/notes:
 *   post:
 *     tags:
 *       - SOS
 *     summary: Add an operational timeline note
 *     description: Logs an operational note or action step in the SOS history without closing the alert.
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
 *               - note
 *             properties:
 *               note:
 *                 type: string
 *                 example: "Called mobile supervisor Unit 4 to dispatch to site."
 *     responses:
 *       200:
 *         description: Note added to SOS history
 *       404:
 *         description: SOS alert not found
 */
sosRouter.post(
  '/:id/notes',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const parsed = addNoteSchema.safeParse(req.body);
      if (!parsed.success) {
        return sendError(res, 'VALIDATION_ERROR', 'Note is required', 400, parsed.error.flatten());
      }

      const alert = await sosService.addNote(id, parsed.data, req.user!.id, req.user!.role, req);
      return sendSuccess(res, { alert, message: 'Operational note added to SOS history' });
    } catch (error) {
      next(error);
    }
  }
);
