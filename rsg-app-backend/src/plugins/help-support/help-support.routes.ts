import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth';
import { authLimiter } from '../../middleware/rateLimiter';
import { sendSuccess } from '../../utils/response';
import { helpSupportService } from './help-support.service';

const router = Router();

const publicLoginUnlockSchema = z.object({
  email: z.string().min(2, 'Email or username is required').max(255),
  reason: z.string().min(3, 'Please provide a reason for the unlock request').max(2000),
  request_id: z.string().max(100).optional(),
});

const createRequestSchema = z.object({
  request_type: z.enum(['login_unlock', 'checkin_unlock', 'general']),
  reason: z.string().min(3, 'Please provide a reason').max(2000),
  attendance_id: z.string().uuid().optional(),
  shift_id: z.string().uuid().optional(),
  request_id: z.string().max(100).optional(),
});

const listRequestsQuerySchema = z.object({
  status: z.enum(['pending', 'in_progress', 'resolved', 'rejected']).optional(),
  request_type: z.enum(['login_unlock', 'checkin_unlock', 'general']).optional(),
  search: z.string().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const resolveRequestSchema = z.object({
  status: z.enum(['in_progress', 'resolved', 'rejected']),
  admin_notes: z.string().max(2000).optional(),
});

/**
 * @openapi
 * /help-support/public/login-unlock:
 *   post:
 *     tags:
 *       - Help & Support
 *     summary: Submit a login unlock request from the login page (no auth required)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *               - reason
 *             properties:
 *               email:
 *                 type: string
 *               reason:
 *                 type: string
 *               request_id:
 *                 type: string
 *     responses:
 *       201:
 *         description: Login unlock request submitted
 *       400:
 *         description: Validation error
 */
router.post(
  '/public/login-unlock',
  authLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const input = publicLoginUnlockSchema.parse(req.body);
      const result = await helpSupportService.createPublicLoginUnlockRequest(input, req);
      return sendSuccess(res, result, 201);
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @openapi
 * /help-support/requests:
 *   post:
 *     tags:
 *       - Help & Support
 *     summary: Submit a support request (check-in unlock or general) as an authenticated user
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - request_type
 *               - reason
 *             properties:
 *               request_type:
 *                 type: string
 *                 enum: [login_unlock, checkin_unlock, general]
 *               reason:
 *                 type: string
 *               attendance_id:
 *                 type: string
 *               shift_id:
 *                 type: string
 *               request_id:
 *                 type: string
 *     responses:
 *       201:
 *         description: Support request created
 */
router.post(
  '/requests',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const input = createRequestSchema.parse(req.body);
      const result = await helpSupportService.createAuthenticatedRequest(
        req.user!.id,
        input,
        req
      );
      return sendSuccess(res, result, 201);
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @openapi
 * /help-support/my-requests:
 *   get:
 *     tags:
 *       - Help & Support
 *     summary: Get support requests submitted by the current user
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of user support requests
 */
router.get(
  '/my-requests',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const requests = await helpSupportService.getMyRequests(req.user!.id);
      return sendSuccess(res, { requests }, 200);
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @openapi
 * /help-support/requests:
 *   get:
 *     tags:
 *       - Help & Support
 *     summary: List all Help & Support requests (Manager/Admin only)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [pending, in_progress, resolved, rejected]
 *       - in: query
 *         name: request_type
 *         schema:
 *           type: string
 *           enum: [login_unlock, checkin_unlock, general]
 *       - in: query
 *         name: search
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
 *         description: Paginated list of support requests
 */
router.get(
  '/requests',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const query = listRequestsQuerySchema.parse(req.query);
      const branchFilter =
        req.user!.role === 'manager' && req.user!.branch_id ? req.user!.branch_id : undefined;
      const result = await helpSupportService.listRequests({
        ...query,
        branch_id: branchFilter,
      });
      return sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @openapi
 * /help-support/requests/{id}/resolve:
 *   patch:
 *     tags:
 *       - Help & Support
 *     summary: Update status of a Help & Support request (Manager/Admin only)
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
 *               - status
 *             properties:
 *               status:
 *                 type: string
 *                 enum: [in_progress, resolved, rejected]
 *               admin_notes:
 *                 type: string
 *     responses:
 *       200:
 *         description: Request updated
 */
router.patch(
  '/requests/:id/resolve',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const input = resolveRequestSchema.parse(req.body);
      const branchFilter =
        req.user!.role === 'manager' && req.user!.branch_id ? req.user!.branch_id : undefined;
      const updated = await helpSupportService.resolveRequest(
        req.params.id,
        req.user!.id,
        input,
        branchFilter,
        req
      );
      return sendSuccess(res, { request: updated }, 200);
    } catch (error) {
      next(error);
    }
  }
);

export const helpSupportRouter = router;
