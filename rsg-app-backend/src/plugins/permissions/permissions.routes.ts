import { Router, Request, Response } from 'express';
import { authenticate, requireRole } from '../../middleware/auth';
import { sendError, sendSuccess } from '../../utils/response';
import { permissionsService } from './permissions.service';
import {
  adminAssignGuardSchema,
  adminRejectPermissionSchema,
  adminResolvePermissionSchema,
  createPermissionRequestSchema,
  listPermissionsQuerySchema,
  respondPermissionSchema,
} from './permissions.validation';

export const permissionsRouter = Router();

/**
 * @openapi
 * tags:
 *   name: Permissions
 *   description: Guard hourly & half-day permission workflow with same-branch peer cover and admin fallback assignment
 */

/**
 * @openapi
 * /permissions/requests:
 *   post:
 *     tags:
 *       - Permissions
 *     summary: Submit an hourly or half-day permission request (Guard)
 *     description: Creates a permission request and notifies eligible same-branch guards on other shifts to cover the requested time.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - duration_type
 *               - permission_date
 *               - start_time
 *               - end_time
 *               - reason
 *             properties:
 *               duration_type:
 *                 type: string
 *                 enum: [hourly, half_day]
 *               permission_date:
 *                 type: string
 *                 example: "2026-12-05"
 *               shift_id:
 *                 type: string
 *                 format: uuid
 *               start_time:
 *                 type: string
 *                 example: "22:00"
 *               end_time:
 *                 type: string
 *                 example: "00:00"
 *               hours:
 *                 type: number
 *                 example: 2
 *               half_day_period:
 *                 type: string
 *                 enum: [first_half, second_half]
 *               reason:
 *                 type: string
 *               request_id:
 *                 type: string
 *     responses:
 *       201:
 *         description: Permission request created
 *       400:
 *         description: Validation error
 *       401:
 *         description: Unauthorized
 */
permissionsRouter.post('/requests', authenticate, async (req: Request, res: Response) => {
  try {
    const parsed = createPermissionRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(
        res,
        'VALIDATION_ERROR',
        parsed.error.issues.map((i) => i.message).join(', '),
        400,
        parsed.error.issues
      );
    }
    const created = await permissionsService.createPermissionRequest(req.user!.id, parsed.data);
    return sendSuccess(res, created, 201);
  } catch (err: any) {
    return sendError(
      res,
      err.code || 'INTERNAL_ERROR',
      err.message || 'Failed to create permission request',
      err.statusCode || 500
    );
  }
});

/**
 * @openapi
 * /permissions/my-requests:
 *   get:
 *     tags:
 *       - Permissions
 *     summary: List current guard's own permission requests
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of guard's permission requests
 */
permissionsRouter.get('/my-requests', authenticate, async (req: Request, res: Response) => {
  try {
    const items = await permissionsService.getMyRequests(req.user!.id);
    return sendSuccess(res, items);
  } catch (err: any) {
    return sendError(
      res,
      err.code || 'INTERNAL_ERROR',
      err.message || 'Failed to load permission requests',
      err.statusCode || 500
    );
  }
});

/**
 * @openapi
 * /permissions/incoming:
 *   get:
 *     tags:
 *       - Permissions
 *     summary: List incoming permission cover requests for the current guard
 *     description: Returns permission cover requests from same-branch guards that were sent to this guard.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of incoming cover requests
 */
permissionsRouter.get('/incoming', authenticate, async (req: Request, res: Response) => {
  try {
    const items = await permissionsService.getIncomingRequestsForGuard(req.user!.id);
    return sendSuccess(res, items);
  } catch (err: any) {
    return sendError(
      res,
      err.code || 'INTERNAL_ERROR',
      err.message || 'Failed to load incoming permission requests',
      err.statusCode || 500
    );
  }
});

/**
 * @openapi
 * /permissions/requests/{id}/respond:
 *   post:
 *     tags:
 *       - Permissions
 *     summary: Accept or decline a same-branch permission cover request (Guard)
 *     description: If accepted, the guard is assigned to cover the permission time. If all notified guards decline, the request escalates to admin assignment.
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
 *               - action
 *             properties:
 *               action:
 *                 type: string
 *                 enum: [accept, decline]
 *               note:
 *                 type: string
 *     responses:
 *       200:
 *         description: Response recorded
 *       409:
 *         description: Already assigned or closed
 */
permissionsRouter.post('/requests/:id/respond', authenticate, async (req: Request, res: Response) => {
  try {
    const parsed = respondPermissionSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(
        res,
        'VALIDATION_ERROR',
        parsed.error.issues.map((i) => i.message).join(', '),
        400,
        parsed.error.issues
      );
    }
    const updated = await permissionsService.respondToPermission(
      req.params.id,
      req.user!.id,
      parsed.data.action,
      parsed.data.note
    );
    return sendSuccess(res, updated);
  } catch (err: any) {
    return sendError(
      res,
      err.code || 'INTERNAL_ERROR',
      err.message || 'Failed to respond to permission request',
      err.statusCode || 500
    );
  }
});

/**
 * @openapi
 * /permissions/requests/{id}/cancel:
 *   post:
 *     tags:
 *       - Permissions
 *     summary: Cancel own pending permission request (Guard)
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
 *         description: Permission request cancelled
 */
permissionsRouter.post('/requests/:id/cancel', authenticate, async (req: Request, res: Response) => {
  try {
    const updated = await permissionsService.cancelRequest(req.params.id, req.user!.id);
    return sendSuccess(res, updated);
  } catch (err: any) {
    return sendError(
      res,
      err.code || 'INTERNAL_ERROR',
      err.message || 'Failed to cancel permission request',
      err.statusCode || 500
    );
  }
});

/**
 * @openapi
 * /permissions/requests:
 *   get:
 *     tags:
 *       - Permissions
 *     summary: List all permission requests (Manager / Admin)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [all, pending_guard, needs_admin, assigned, rejected, cancelled]
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: permission_date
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
 *         description: Paginated list of permission requests
 */
permissionsRouter.get(
  '/requests',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response) => {
    try {
      const parsed = listPermissionsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return sendError(
          res,
          'VALIDATION_ERROR',
          parsed.error.issues.map((i) => i.message).join(', '),
          400
        );
      }
      const data = await permissionsService.listRequestsForManager(
        { role: req.user!.role, branch_id: req.user!.branch_id },
        parsed.data
      );
      return sendSuccess(res, data);
    } catch (err: any) {
      return sendError(
        res,
        err.code || 'INTERNAL_ERROR',
        err.message || 'Failed to list permission requests',
        err.statusCode || 500
      );
    }
  }
);

/**
 * @openapi
 * /permissions/requests/{id}/available-guards:
 *   get:
 *     tags:
 *       - Permissions
 *     summary: List available guards for admin assignment (Manager / Admin)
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
 *         description: List of branch guards with shift & response status
 */
permissionsRouter.get(
  '/requests/:id/available-guards',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response) => {
    try {
      const guards = await permissionsService.getAvailableGuardsForAdmin(req.params.id, {
        role: req.user!.role,
        branch_id: req.user!.branch_id,
      });
      return sendSuccess(res, guards);
    } catch (err: any) {
      return sendError(
        res,
        err.code || 'INTERNAL_ERROR',
        err.message || 'Failed to fetch available guards',
        err.statusCode || 500
      );
    }
  }
);

/**
 * @openapi
 * /permissions/requests/{id}/assign:
 *   post:
 *     tags:
 *       - Permissions
 *     summary: Admin assigns another guard for the permission time (Manager / Admin)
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
 *               - guard_id
 *             properties:
 *               guard_id:
 *                 type: string
 *                 format: uuid
 *               admin_note:
 *                 type: string
 *               request_id:
 *                 type: string
 *     responses:
 *       200:
 *         description: Guard assigned to permission
 */
permissionsRouter.post(
  '/requests/:id/assign',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response) => {
    try {
      const parsed = adminAssignGuardSchema.safeParse(req.body);
      if (!parsed.success) {
        return sendError(
          res,
          'VALIDATION_ERROR',
          parsed.error.issues.map((i) => i.message).join(', '),
          400
        );
      }
      const updated = await permissionsService.adminAssignGuard(
        req.params.id,
        {
          id: req.user!.id,
          name: req.user!.name,
          role: req.user!.role,
          branch_id: req.user!.branch_id,
        },
        parsed.data
      );
      return sendSuccess(res, updated);
    } catch (err: any) {
      return sendError(
        res,
        err.code || 'INTERNAL_ERROR',
        err.message || 'Failed to assign guard',
        err.statusCode || 500
      );
    }
  }
);

/**
 * @openapi
 * /permissions/requests/{id}/resolve:
 *   post:
 *     tags:
 *       - Permissions
 *     summary: Resolve/approve a permission request for the requested hour(s) without assigning a replacement (Manager / Admin)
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
 *               admin_note:
 *                 type: string
 *     responses:
 *       200:
 *         description: Permission request resolved
 */
permissionsRouter.post(
  '/requests/:id/resolve',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response) => {
    try {
      const parsed = adminResolvePermissionSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return sendError(
          res,
          'VALIDATION_ERROR',
          parsed.error.issues.map((i) => i.message).join(', '),
          400
        );
      }
      const updated = await permissionsService.adminResolvePermission(
        req.params.id,
        {
          id: req.user!.id,
          name: req.user!.name,
          role: req.user!.role,
          branch_id: req.user!.branch_id,
        },
        parsed.data.admin_note
      );
      return sendSuccess(res, updated);
    } catch (err: any) {
      return sendError(
        res,
        err.code || 'INTERNAL_ERROR',
        err.message || 'Failed to resolve permission request',
        err.statusCode || 500
      );
    }
  }
);

/**
 * @openapi
 * /permissions/requests/{id}/reject:
 *   post:
 *     tags:
 *       - Permissions
 *     summary: Reject a permission request (Manager / Admin)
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
 *               - admin_note
 *             properties:
 *               admin_note:
 *                 type: string
 *     responses:
 *       200:
 *         description: Permission request rejected
 */
permissionsRouter.post(
  '/requests/:id/reject',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response) => {
    try {
      const parsed = adminRejectPermissionSchema.safeParse(req.body);
      if (!parsed.success) {
        return sendError(
          res,
          'VALIDATION_ERROR',
          parsed.error.issues.map((i) => i.message).join(', '),
          400
        );
      }
      const updated = await permissionsService.adminRejectPermission(
        req.params.id,
        {
          id: req.user!.id,
          name: req.user!.name,
          role: req.user!.role,
          branch_id: req.user!.branch_id,
        },
        parsed.data.admin_note
      );
      return sendSuccess(res, updated);
    } catch (err: any) {
      return sendError(
        res,
        err.code || 'INTERNAL_ERROR',
        err.message || 'Failed to reject permission request',
        err.statusCode || 500
      );
    }
  }
);
