import { Router, Request, Response, NextFunction } from 'express';
import { authenticate, branchScope, requireRole } from '../../middleware/auth';
import { sendError, sendSuccess } from '../../utils/response';
import { incidentUpload } from './incidents.upload';
import { incidentsService } from './incidents.service';
import {
  createCategorySchema,
  updateCategorySchema,
  createIncidentSchema,
  updateIncidentSchema,
  reviewIncidentSchema,
  approveIncidentSchema,
  closeIncidentSchema,
  listIncidentsQuerySchema,
} from './incidents.validation';

export const incidentsRouter = Router();

/**
 * @openapi
 * tags:
 *   name: Incidents
 *   description: Incident Reporting, Multi-Media Attachments, Status Workflow (draft -> submitted -> reviewed -> approved -> closed), and PDF Reports
 */

/**
 * @openapi
 * /incidents:
 *   get:
 *     tags:
 *       - Incidents
 *     summary: List incidents with filters and pagination
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: category_id
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: severity
 *         schema:
 *           type: string
 *           enum: [low, medium, high, critical]
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [draft, submitted, reviewed, approved, closed]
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
 *         name: search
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
 *         description: Paginated incident list
 */
incidentsRouter.get(
  '/',
  authenticate,
  branchScope(),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = listIncidentsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return sendError(res, 'VALIDATION_ERROR', 'Invalid query parameters', 400, parsed.error.flatten());
      }

      const branchScopeId = req.user?.role !== 'manager' ? (req.user?.branch_id ?? undefined) : undefined;
      const result = await incidentsService.listIncidents(parsed.data, branchScopeId);
      return sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /incidents/stats:
 *   get:
 *     tags:
 *       - Incidents
 *     summary: Get incident summary metrics
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Counts by status and severity
 */
incidentsRouter.get(
  '/stats',
  authenticate,
  branchScope(),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const branchId = req.user?.role === 'manager'
        ? ((req.query.branch_id as string) || undefined)
        : (req.user?.branch_id ?? undefined);

      const stats = await incidentsService.getStats(branchId);
      return sendSuccess(res, stats);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /incidents/categories:
 *   get:
 *     tags:
 *       - Incidents
 *     summary: List incident categories
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Incident categories list
 */
incidentsRouter.get(
  '/categories',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const categories = await incidentsService.listCategories();
      return sendSuccess(res, categories);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /incidents/categories:
 *   post:
 *     tags:
 *       - Incidents
 *     summary: Create incident category (Manager only)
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
 *             properties:
 *               name:
 *                 type: string
 *               description:
 *                 type: string
 *               default_severity:
 *                 type: string
 *                 enum: [low, medium, high, critical]
 *     responses:
 *       201:
 *         description: Category created
 */
incidentsRouter.post(
  '/categories',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = createCategorySchema.safeParse(req.body);
      if (!parsed.success) {
        return sendError(res, 'VALIDATION_ERROR', 'Invalid category input', 400, parsed.error.flatten());
      }
      const category = await incidentsService.createCategory(parsed.data, req.user!.id, req);
      return sendSuccess(res, category, 201);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /incidents/categories/{id}:
 *   put:
 *     tags:
 *       - Incidents
 *     summary: Update incident category (Manager only)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               description:
 *                 type: string
 *               default_severity:
 *                 type: string
 *                 enum: [low, medium, high, critical]
 *               is_active:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Category updated
 */
incidentsRouter.put(
  '/categories/:id',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = updateCategorySchema.safeParse(req.body);
      if (!parsed.success) {
        return sendError(res, 'VALIDATION_ERROR', 'Invalid category update', 400, parsed.error.flatten());
      }
      const category = await incidentsService.updateCategory(req.params.id, parsed.data, req.user!.id, req);
      return sendSuccess(res, category);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /incidents/{id}:
 *   get:
 *     tags:
 *       - Incidents
 *     summary: Get incident details with attachments and history
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Incident details with attachments and history
 *       404:
 *         description: Incident not found
 */
incidentsRouter.get(
  '/:id',
  authenticate,
  branchScope(),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const branchScopeId = req.user?.role !== 'manager' ? (req.user?.branch_id ?? undefined) : undefined;
      const incident = await incidentsService.getIncidentById(req.params.id, branchScopeId);
      if (!incident) {
        return sendError(res, 'NOT_FOUND', 'Incident not found', 404);
      }

      return sendSuccess(res, incident);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /incidents:
 *   post:
 *     tags:
 *       - Incidents
 *     summary: Create an incident report with optional attachments
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required:
 *               - category_id
 *               - severity
 *               - title
 *               - description
 *               - location_name
 *               - time_of_event
 *               - actions_taken
 *             properties:
 *               category_id:
 *                 type: string
 *                 format: uuid
 *               branch_id:
 *                 type: string
 *                 format: uuid
 *               shift_id:
 *                 type: string
 *                 format: uuid
 *               severity:
 *                 type: string
 *                 enum: [low, medium, high, critical]
 *               title:
 *                 type: string
 *               description:
 *                 type: string
 *               location_name:
 *                 type: string
 *               lat:
 *                 type: number
 *               lng:
 *                 type: number
 *               time_of_event:
 *                 type: string
 *                 format: date-time
 *               actions_taken:
 *                 type: string
 *               witnesses:
 *                 type: string
 *               status:
 *                 type: string
 *                 enum: [draft, submitted]
 *               request_id:
 *                 type: string
 *               files:
 *                 type: array
 *                 items:
 *                   type: string
 *                   format: binary
 *     responses:
 *       201:
 *         description: Incident created successfully
 */
incidentsRouter.post(
  '/',
  authenticate,
  branchScope(),
  incidentUpload.array('files', 10),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const bodyData = { ...req.body };
      if (bodyData.lat !== undefined && bodyData.lat !== '') bodyData.lat = Number(bodyData.lat);
      if (bodyData.lng !== undefined && bodyData.lng !== '') bodyData.lng = Number(bodyData.lng);

      const parsed = createIncidentSchema.safeParse(bodyData);
      if (!parsed.success) {
        return sendError(res, 'VALIDATION_ERROR', 'Invalid incident payload', 400, parsed.error.flatten());
      }

      const files = (req.files as Express.Multer.File[]) || [];
      const incident = await incidentsService.createIncident(
        parsed.data,
        files,
        {
          id: req.user!.id,
          role: req.user!.role,
          name: req.user!.name,
          branch_id: req.user!.branch_id,
        },
        req
      );

      return sendSuccess(res, incident, 201);
    } catch (err: any) {
      if (err.message && err.message.includes('DUPLICATE_REQUEST')) {
        return sendError(res, 'DUPLICATE_REQUEST', 'Duplicate request_id detected', 409);
      }
      next(err);
    }
  }
);

/**
 * @openapi
 * /incidents/{id}:
 *   put:
 *     tags:
 *       - Incidents
 *     summary: Update an incident report with optional attachments
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               category_id:
 *                 type: string
 *                 format: uuid
 *               severity:
 *                 type: string
 *                 enum: [low, medium, high, critical]
 *               title:
 *                 type: string
 *               description:
 *                 type: string
 *               location_name:
 *                 type: string
 *               lat:
 *                 type: number
 *               lng:
 *                 type: number
 *               time_of_event:
 *                 type: string
 *                 format: date-time
 *               actions_taken:
 *                 type: string
 *               witnesses:
 *                 type: string
 *               status:
 *                 type: string
 *                 enum: [draft, submitted]
 *               files:
 *                 type: array
 *                 items:
 *                   type: string
 *                   format: binary
 *     responses:
 *       200:
 *         description: Incident updated successfully
 */
incidentsRouter.put(
  '/:id',
  authenticate,
  branchScope(),
  incidentUpload.array('files', 10),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const bodyData = { ...req.body };
      if (bodyData.lat !== undefined && bodyData.lat !== '') bodyData.lat = Number(bodyData.lat);
      if (bodyData.lng !== undefined && bodyData.lng !== '') bodyData.lng = Number(bodyData.lng);

      const parsed = updateIncidentSchema.safeParse(bodyData);
      if (!parsed.success) {
        return sendError(res, 'VALIDATION_ERROR', 'Invalid update payload', 400, parsed.error.flatten());
      }

      const files = (req.files as Express.Multer.File[]) || [];
      const updated = await incidentsService.updateIncident(
        req.params.id,
        parsed.data,
        files,
        req.user!.id,
        req.user!.role,
        req
      );

      return sendSuccess(res, updated);
    } catch (err: any) {
      if (err.message && err.message.includes('NOT_FOUND')) {
        return sendError(res, 'NOT_FOUND', 'Incident not found', 404);
      }
      if (err.message && (err.message.includes('CANNOT_MODIFY') || err.message?.includes('CLOSED'))) {
        return sendError(res, 'FORBIDDEN', err.message, 403);
      }
      next(err);
    }
  }
);

/**
 * @openapi
 * /incidents/{id}/review:
 *   patch:
 *     tags:
 *       - Incidents
 *     summary: Manager review an incident report
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               notes:
 *                 type: string
 *     responses:
 *       200:
 *         description: Incident marked as reviewed
 */
incidentsRouter.patch(
  '/:id/review',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = reviewIncidentSchema.safeParse(req.body);
      if (!parsed.success) {
        return sendError(res, 'VALIDATION_ERROR', 'Invalid review payload', 400, parsed.error.flatten());
      }

      const updated = await incidentsService.reviewIncident(
        req.params.id,
        parsed.data,
        req.user!.id,
        req
      );

      return sendSuccess(res, updated);
    } catch (err: any) {
      if (err.message && err.message.includes('NOT_FOUND')) {
        return sendError(res, 'NOT_FOUND', 'Incident not found', 404);
      }
      if (err.message && err.message.includes('CLOSED')) {
        return sendError(res, 'BAD_REQUEST', err.message, 400);
      }
      next(err);
    }
  }
);

/**
 * @openapi
 * /incidents/{id}/approve:
 *   patch:
 *     tags:
 *       - Incidents
 *     summary: Manager approve an incident report
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               notes:
 *                 type: string
 *     responses:
 *       200:
 *         description: Incident marked as approved
 */
incidentsRouter.patch(
  '/:id/approve',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = approveIncidentSchema.safeParse(req.body);
      if (!parsed.success) {
        return sendError(res, 'VALIDATION_ERROR', 'Invalid approval payload', 400, parsed.error.flatten());
      }

      const updated = await incidentsService.approveIncident(
        req.params.id,
        parsed.data,
        req.user!.id,
        req
      );

      return sendSuccess(res, updated);
    } catch (err: any) {
      if (err.message && err.message.includes('NOT_FOUND')) {
        return sendError(res, 'NOT_FOUND', 'Incident not found', 404);
      }
      if (err.message && err.message.includes('CLOSED')) {
        return sendError(res, 'BAD_REQUEST', err.message, 400);
      }
      next(err);
    }
  }
);

/**
 * @openapi
 * /incidents/{id}/close:
 *   patch:
 *     tags:
 *       - Incidents
 *     summary: Manager close an incident report with mandatory closing note
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - notes
 *             properties:
 *               notes:
 *                 type: string
 *                 example: "Police report filed. Site secured and client notified."
 *     responses:
 *       200:
 *         description: Incident marked as closed
 */
incidentsRouter.patch(
  '/:id/close',
  authenticate,
  requireRole('manager'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = closeIncidentSchema.safeParse(req.body);
      if (!parsed.success) {
        return sendError(res, 'VALIDATION_ERROR', 'Invalid close payload: notes is required', 400, parsed.error.flatten());
      }

      const updated = await incidentsService.closeIncident(
        req.params.id,
        parsed.data,
        req.user!.id,
        req
      );

      return sendSuccess(res, updated);
    } catch (err: any) {
      if (err.message && err.message.includes('NOT_FOUND')) {
        return sendError(res, 'NOT_FOUND', 'Incident not found', 404);
      }
      if (err.message && err.message.includes('ALREADY_CLOSED')) {
        return sendError(res, 'BAD_REQUEST', err.message, 400);
      }
      next(err);
    }
  }
);

/**
 * @openapi
 * /incidents/{id}/pdf:
 *   get:
 *     tags:
 *       - Incidents
 *     summary: Generate and download official PDF Incident Report (Must be approved or closed)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: PDF file buffer
 *         content:
 *           application/pdf:
 *             schema:
 *               type: string
 *               format: binary
 *       400:
 *         description: Incident must be approved before PDF export
 *       404:
 *         description: Incident not found
 */
incidentsRouter.get(
  '/:id/pdf',
  authenticate,
  branchScope(),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const branchScopeId = req.user?.role !== 'manager' ? (req.user?.branch_id ?? undefined) : undefined;
      const { buffer, filename } = await incidentsService.generatePdf(req.params.id, branchScopeId);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', buffer.length);

      return res.send(buffer);
    } catch (err: any) {
      if (err.message && err.message.includes('NOT_FOUND')) {
        return sendError(res, 'NOT_FOUND', 'Incident not found', 404);
      }
      if (err.message && err.message.includes('NOT_APPROVED')) {
        return sendError(
          res,
          'BAD_REQUEST',
          'Official PDF reports can only be generated for Approved or Closed incidents',
          400
        );
      }
      next(err);
    }
  }
);
