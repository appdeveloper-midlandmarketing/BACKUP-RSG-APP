import { Router, Request, Response, NextFunction } from 'express';
import { authenticate, requireRole } from '../../middleware/auth';
import { sendError, sendSuccess } from '../../utils/response';
import { occurrenceUpload } from './occurrence-book.upload';
import { occurrenceBookService } from './occurrence-book.service';
import {
  createEntrySchema,
  correctionEntrySchema,
  toggleReportVisibilitySchema,
  listEntriesQuerySchema,
  createHandoverSchema,
  acknowledgeHandoverSchema,
  listHandoversQuerySchema,
  createEntryTypeSchema,
  updateEntryTypeSchema,
  createHandoverTemplateSchema,
  updateHandoverTemplateSchema,
  updateOccurrenceSettingsSchema,
} from './occurrence-book.validation';

export const occurrenceBookRouter = Router();

/**
 * @openapi
 * tags:
 *   name: Occurrence Book
 *   description: Digital Daily Occurrence Book (DOB), Site Event Logs, Immutable Version History, Shift Handover Checklists, Manager Settings, and Daily PDF Reports
 */

// ──────────────────────────────────────────────────────────────────────────
// ENTRIES
// ──────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /occurrence-book/entries:
 *   get:
 *     tags:
 *       - Occurrence Book
 *     summary: List site occurrence log entries with filtering & search
 *     description: Retrieve chronological occurrence entries for a branch with optional filters by date, event type, guard, and keyword.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Branch ID filter
 *       - in: query
 *         name: date
 *         schema:
 *           type: string
 *           example: "2026-11-23"
 *         description: Exact coverage date (YYYY-MM-DD)
 *       - in: query
 *         name: type
 *         schema:
 *           type: string
 *           example: "visitor"
 *         description: Occurrence type key
 *       - in: query
 *         name: author_id
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Guard author ID
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *           example: "Delivery truck"
 *         description: Search keyword across narrative or entry number
 *       - in: query
 *         name: include_hidden
 *         schema:
 *           type: boolean
 *           default: true
 *         description: Whether to include entries hidden from daily PDF reports
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *     responses:
 *       200:
 *         description: Occurrence log entries retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 entries:
 *                   - id: "4b7f8cb1-80a2-4a0f-b258-062e7fbe7012"
 *                     entry_number: "OB-20261123-A1B2C3"
 *                     branch_id: "550e8400-e29b-41d4-a716-446655440000"
 *                     branch_name: "Birmingham Central Depot"
 *                     shift_id: "660e8400-e29b-41d4-a716-446655440001"
 *                     shift_name: "Day Shift (08:00 - 18:00)"
 *                     author_id: "770e8400-e29b-41d4-a716-446655440002"
 *                     author_name: "John Smith"
 *                     type: "visitor"
 *                     narrative: "Contractor arrived for HVAC maintenance in Unit 4. Badge issued."
 *                     time_of_event: "2026-11-23T10:15:00.000Z"
 *                     version: 1
 *                     is_hidden_from_report: false
 *                     created_at: "2026-11-23T10:16:30.000Z"
 *                     updated_at: "2026-11-23T10:16:30.000Z"
 *                     attachments: []
 *                 total: 1
 *                 page: 1
 *                 limit: 50
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
occurrenceBookRouter.get(
  '/entries',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsedQuery = listEntriesQuerySchema.parse(req.query);
      const result = await occurrenceBookService.listEntries(req.user as any, parsedQuery);
      return sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /occurrence-book/entries:
 *   post:
 *     tags:
 *       - Occurrence Book
 *     summary: Log a new site occurrence entry (with up to 5 attachments)
 *     description: Submit a new immutable occurrence log. Supports file uploads (JPG, PNG, PDF up to 5MB, up to 5 files).
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required:
 *               - branch_id
 *               - type
 *               - narrative
 *               - time_of_event
 *             properties:
 *               branch_id:
 *                 type: string
 *                 format: uuid
 *                 example: "550e8400-e29b-41d4-a716-446655440000"
 *               shift_id:
 *                 type: string
 *                 format: uuid
 *                 example: "660e8400-e29b-41d4-a716-446655440001"
 *               type:
 *                 type: string
 *                 example: "visitor"
 *               narrative:
 *                 type: string
 *                 example: "Contractor arrived for HVAC maintenance in Unit 4. Badge issued."
 *               time_of_event:
 *                 type: string
 *                 format: date-time
 *                 example: "2026-11-23T10:15:00.000Z"
 *               request_id:
 *                 type: string
 *                 example: "req-ob-101"
 *               files:
 *                 type: array
 *                 items:
 *                   type: string
 *                   format: binary
 *                 description: Up to 5 attachment files (JPG, PNG, PDF max 5MB each)
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - branch_id
 *               - type
 *               - narrative
 *               - time_of_event
 *             properties:
 *               branch_id:
 *                 type: string
 *                 format: uuid
 *                 example: "550e8400-e29b-41d4-a716-446655440000"
 *               shift_id:
 *                 type: string
 *                 format: uuid
 *                 example: "660e8400-e29b-41d4-a716-446655440001"
 *               type:
 *                 type: string
 *                 example: "visitor"
 *               narrative:
 *                 type: string
 *                 example: "Contractor arrived for HVAC maintenance in Unit 4. Badge issued."
 *               time_of_event:
 *                 type: string
 *                 format: date-time
 *                 example: "2026-11-23T10:15:00.000Z"
 *               request_id:
 *                 type: string
 *                 example: "req-ob-101"
 *     responses:
 *       201:
 *         description: Occurrence entry recorded successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 id: "4b7f8cb1-80a2-4a0f-b258-062e7fbe7012"
 *                 entry_number: "OB-20261123-A1B2C3"
 *                 branch_id: "550e8400-e29b-41d4-a716-446655440000"
 *                 author_id: "770e8400-e29b-41d4-a716-446655440002"
 *                 type: "visitor"
 *                 narrative: "Contractor arrived for HVAC maintenance in Unit 4. Badge issued."
 *                 time_of_event: "2026-11-23T10:15:00.000Z"
 *                 version: 1
 *                 is_hidden_from_report: false
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
occurrenceBookRouter.post(
  '/entries',
  authenticate,
  occurrenceUpload.array('files', 5),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsedBody = createEntrySchema.parse(req.body);
      const files = req.files as Express.Multer.File[] | undefined;
      const entry = await occurrenceBookService.createEntry(req.user as any, parsedBody, files);
      return sendSuccess(res, entry, 201);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /occurrence-book/entries/{id}:
 *   get:
 *     tags:
 *       - Occurrence Book
 *     summary: Get single occurrence entry details with version history & attachments
 *     description: Retrieve an entry by its ID, including all attached files and immutable version audit history.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Occurrence entry ID
 *     responses:
 *       200:
 *         description: Occurrence entry details retrieved
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 id: "4b7f8cb1-80a2-4a0f-b258-062e7fbe7012"
 *                 entry_number: "OB-20261123-A1B2C3"
 *                 branch_id: "550e8400-e29b-41d4-a716-446655440000"
 *                 branch_name: "Birmingham Central Depot"
 *                 author_id: "770e8400-e29b-41d4-a716-446655440002"
 *                 author_name: "John Smith"
 *                 type: "visitor"
 *                 narrative: "Contractor arrived for HVAC maintenance in Unit 4. Badge issued."
 *                 time_of_event: "2026-11-23T10:15:00.000Z"
 *                 version: 2
 *                 is_hidden_from_report: false
 *                 versions:
 *                   - id: "ver-1"
 *                     version_number: 1
 *                     type: "visitor"
 *                     narrative: "Contractor arrived for HVAC in Unit 3."
 *                     time_of_event: "2026-11-23T10:15:00.000Z"
 *                     correction_reason: "Initial entry"
 *                     author_name: "John Smith"
 *                     created_at: "2026-11-23T10:16:30.000Z"
 *                   - id: "ver-2"
 *                     version_number: 2
 *                     type: "visitor"
 *                     narrative: "Contractor arrived for HVAC maintenance in Unit 4. Badge issued."
 *                     time_of_event: "2026-11-23T10:15:00.000Z"
 *                     correction_reason: "Corrected unit number from Unit 3 to Unit 4"
 *                     author_name: "John Smith"
 *                     created_at: "2026-11-23T10:25:00.000Z"
 *                 attachments:
 *                   - id: "att-1"
 *                     version_number: 1
 *                     file_url: "/uploads/occurrence-book/ob-17000000-abcd.jpg"
 *                     file_name: "ob-17000000-abcd.jpg"
 *                     original_name: "visitor_badge_photo.jpg"
 *                     file_type: "image/jpeg"
 *                     file_size: 204800
 *                     created_at: "2026-11-23T10:16:30.000Z"
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
occurrenceBookRouter.get(
  '/entries/:id',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const entry = await occurrenceBookService.getEntryById(req.user as any, req.params.id);
      return sendSuccess(res, entry);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /occurrence-book/entries/{id}/corrections:
 *   post:
 *     tags:
 *       - Occurrence Book
 *     summary: Submit a correction for an occurrence entry (Creates new version)
 *     description: Entries can never be deleted. A correction creates an immutable new version preserving the old version in history with a mandatory correction reason and user attribution.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Occurrence entry ID to correct
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required:
 *               - correction_reason
 *             properties:
 *               correction_reason:
 *                 type: string
 *                 example: "Corrected unit number from Unit 3 to Unit 4 after inspecting contractor work permit."
 *               narrative:
 *                 type: string
 *                 example: "Contractor arrived for HVAC maintenance in Unit 4. Badge issued."
 *               type:
 *                 type: string
 *                 example: "visitor"
 *               time_of_event:
 *                 type: string
 *                 format: date-time
 *                 example: "2026-11-23T10:15:00.000Z"
 *               request_id:
 *                 type: string
 *                 example: "req-corr-102"
 *               files:
 *                 type: array
 *                 items:
 *                   type: string
 *                   format: binary
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - correction_reason
 *             properties:
 *               correction_reason:
 *                 type: string
 *                 example: "Corrected unit number from Unit 3 to Unit 4 after inspecting contractor work permit."
 *               narrative:
 *                 type: string
 *                 example: "Contractor arrived for HVAC maintenance in Unit 4. Badge issued."
 *               type:
 *                 type: string
 *                 example: "visitor"
 *               time_of_event:
 *                 type: string
 *                 format: date-time
 *                 example: "2026-11-23T10:15:00.000Z"
 *               request_id:
 *                 type: string
 *                 example: "req-corr-102"
 *     responses:
 *       200:
 *         description: Correction saved and new version created successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               message: "Correction recorded; version 2 created"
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
occurrenceBookRouter.post(
  '/entries/:id/corrections',
  authenticate,
  occurrenceUpload.array('files', 5),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsedBody = correctionEntrySchema.parse(req.body);
      const files = req.files as Express.Multer.File[] | undefined;
      const updated = await occurrenceBookService.createCorrection(
        req.user as any,
        req.params.id,
        parsedBody,
        files
      );
      return sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /occurrence-book/entries/{id}/visibility:
 *   patch:
 *     tags:
 *       - Occurrence Book
 *     summary: Hide or show an occurrence entry in Daily PDF Report (Manager only)
 *     description: A manager can hide chosen entries from the official daily occurrence report PDF while preserving them permanently in the system audit records.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Occurrence entry ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - is_hidden
 *             properties:
 *               is_hidden:
 *                 type: boolean
 *                 example: true
 *     responses:
 *       200:
 *         description: Report visibility setting updated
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
occurrenceBookRouter.patch(
  '/entries/:id/visibility',
  authenticate,
  requireRole(['admin', 'manager']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsedBody = toggleReportVisibilitySchema.parse(req.body);
      const updated = await occurrenceBookService.toggleReportVisibility(
        req.user as any,
        req.params.id,
        parsedBody.is_hidden
      );
      return sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

// ──────────────────────────────────────────────────────────────────────────
// SHIFT HANDOVERS
// ──────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /occurrence-book/handovers:
 *   get:
 *     tags:
 *       - Occurrence Book
 *     summary: List shift handovers
 *     description: Retrieve shift handover records for a branch with status and outstanding action details.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: date
 *         schema:
 *           type: string
 *           example: "2026-11-23"
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [pending, acknowledged, overdue, all]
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
 *         description: List of shift handovers
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
occurrenceBookRouter.get(
  '/handovers',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsedQuery = listHandoversQuerySchema.parse(req.query);
      const result = await occurrenceBookService.listHandovers(req.user as any, parsedQuery);
      return sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /occurrence-book/handovers:
 *   post:
 *     tags:
 *       - Occurrence Book
 *     summary: Initiate a shift handover with checklist & outstanding actions
 *     description: Offgoing guard logs shift handover with verified checklist items and outstanding tasks for the next guard.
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
 *             properties:
 *               branch_id:
 *                 type: string
 *                 format: uuid
 *                 example: "550e8400-e29b-41d4-a716-446655440000"
 *               shift_id:
 *                 type: string
 *                 format: uuid
 *                 example: "660e8400-e29b-41d4-a716-446655440001"
 *               incoming_guard_id:
 *                 type: string
 *                 format: uuid
 *                 example: "770e8400-e29b-41d4-a716-446655440003"
 *               notes:
 *                 type: string
 *                 example: "Unit 2 alarm test scheduled at 20:00 tonight. Key safe locked."
 *               checklist:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required:
 *                     - title
 *                     - completed
 *                   properties:
 *                     title:
 *                       type: string
 *                       example: "All perimeter gates checked and locked"
 *                     completed:
 *                       type: boolean
 *                       example: true
 *                     notes:
 *                       type: string
 *                       example: "North gate padlocked"
 *               outstanding_actions:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required:
 *                     - description
 *                   properties:
 *                     description:
 *                       type: string
 *                       example: "Monitor visitor pass #44 - contractor still on site in Zone C"
 *                     priority:
 *                       type: string
 *                       enum: [low, medium, high]
 *                       example: "high"
 *               ack_deadline_minutes:
 *                 type: integer
 *                 example: 60
 *               request_id:
 *                 type: string
 *                 example: "req-ho-201"
 *     responses:
 *       201:
 *         description: Shift handover created and pending next guard acknowledgment
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
occurrenceBookRouter.post(
  '/handovers',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsedBody = createHandoverSchema.parse(req.body);
      const handover = await occurrenceBookService.createHandover(req.user as any, parsedBody);
      return sendSuccess(res, handover, 201);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /occurrence-book/handovers/{id}:
 *   get:
 *     tags:
 *       - Occurrence Book
 *     summary: Get shift handover details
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
 *         description: Handover details
 *       404:
 *         $ref: '#/components/responses/NotFound'
 */
occurrenceBookRouter.get(
  '/handovers/:id',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const handover = await occurrenceBookService.getHandoverById(req.user as any, req.params.id);
      return sendSuccess(res, handover);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /occurrence-book/handovers/{id}/acknowledge:
 *   post:
 *     tags:
 *       - Occurrence Book
 *     summary: Acknowledge shift handover (Incoming guard)
 *     description: Next guard confirms receipt of shift handover, outstanding site actions, and safety briefing.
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
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               acknowledgment_notes:
 *                 type: string
 *                 example: "Handover received. All keys and radio equipment verified in good order."
 *               request_id:
 *                 type: string
 *                 example: "req-ack-301"
 *     responses:
 *       200:
 *         description: Handover acknowledged successfully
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
occurrenceBookRouter.post(
  '/handovers/:id/acknowledge',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsedBody = acknowledgeHandoverSchema.parse(req.body);
      const acknowledged = await occurrenceBookService.acknowledgeHandover(
        req.user as any,
        req.params.id,
        parsedBody
      );
      return sendSuccess(res, acknowledged);
    } catch (err) {
      next(err);
    }
  }
);

// ──────────────────────────────────────────────────────────────────────────
// DAILY REPORT (PDF)
// ──────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /occurrence-book/branches/{branchId}/daily-report:
 *   get:
 *     tags:
 *       - Occurrence Book
 *     summary: Download official Daily Occurrence Report PDF for a branch
 *     description: Generates and downloads an official daily occurrence report PDF containing all entries of the day (including overnight shifts), company branding, summary breakdown, chronological logs, handovers, and manager sign-off.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: branchId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Branch ID
 *       - in: query
 *         name: date
 *         schema:
 *           type: string
 *           example: "2026-11-23"
 *         description: Target date (YYYY-MM-DD, defaults to today UTC)
 *     responses:
 *       200:
 *         description: PDF file stream
 *         content:
 *           application/pdf:
 *             schema:
 *               type: string
 *               format: binary
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
occurrenceBookRouter.get(
  '/branches/:branchId/daily-report',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const dateStr = typeof req.query.date === 'string' ? req.query.date : undefined;
      const { pdfBuffer, filename } = await occurrenceBookService.generateDailyReport(
        req.user as any,
        req.params.branchId,
        dateStr
      );

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', pdfBuffer.length);
      return res.send(pdfBuffer);
    } catch (err) {
      next(err);
    }
  }
);

// ──────────────────────────────────────────────────────────────────────────
// SETTINGS
// ──────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /occurrence-book/settings/types:
 *   get:
 *     tags:
 *       - Occurrence Book
 *     summary: List configured occurrence entry types
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of occurrence entry types
 */
occurrenceBookRouter.get(
  '/settings/types',
  authenticate,
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const types = await occurrenceBookService.listEntryTypes();
      return sendSuccess(res, types);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /occurrence-book/settings/types:
 *   post:
 *     tags:
 *       - Occurrence Book
 *     summary: Add new occurrence entry type (Manager only)
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - key
 *               - label
 *             properties:
 *               key:
 *                 type: string
 *                 example: "drone_sighting"
 *               label:
 *                 type: string
 *                 example: "Drone / Airspace Sighting"
 *               description:
 *                 type: string
 *                 example: "Unidentified drone hovering near perimeter fence"
 *               sort_order:
 *                 type: integer
 *                 example: 11
 *     responses:
 *       201:
 *         description: Entry type added successfully
 */
occurrenceBookRouter.post(
  '/settings/types',
  authenticate,
  requireRole(['admin', 'manager']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsedBody = createEntryTypeSchema.parse(req.body);
      const created = await occurrenceBookService.createEntryType(req.user as any, parsedBody);
      return sendSuccess(res, created, 201);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /occurrence-book/settings/types/{id}:
 *   patch:
 *     tags:
 *       - Occurrence Book
 *     summary: Update occurrence entry type (Manager only)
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
 *               is_active:
 *                 type: boolean
 *               sort_order:
 *                 type: integer
 *     responses:
 *       200:
 *         description: Entry type updated successfully
 */
occurrenceBookRouter.patch(
  '/settings/types/:id',
  authenticate,
  requireRole(['admin', 'manager']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsedBody = updateEntryTypeSchema.parse(req.body);
      const updated = await occurrenceBookService.updateEntryType(
        req.user as any,
        req.params.id,
        parsedBody
      );
      return sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /occurrence-book/settings/handover-templates:
 *   get:
 *     tags:
 *       - Occurrence Book
 *     summary: List shift handover checklist templates
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of handover checklist templates
 */
occurrenceBookRouter.get(
  '/settings/handover-templates',
  authenticate,
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const templates = await occurrenceBookService.listHandoverTemplates();
      return sendSuccess(res, templates);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /occurrence-book/settings/handover-templates:
 *   post:
 *     tags:
 *       - Occurrence Book
 *     summary: Add new handover checklist template item (Manager only)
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
 *             properties:
 *               title:
 *                 type: string
 *                 example: "Check perimeter fence sensor status on security console"
 *               description:
 *                 type: string
 *                 example: "Ensure no fence tamper alerts are active"
 *               is_required:
 *                 type: boolean
 *                 example: true
 *               sort_order:
 *                 type: integer
 *                 example: 8
 *     responses:
 *       201:
 *         description: Checklist item added successfully
 */
occurrenceBookRouter.post(
  '/settings/handover-templates',
  authenticate,
  requireRole(['admin', 'manager']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsedBody = createHandoverTemplateSchema.parse(req.body);
      const created = await occurrenceBookService.createHandoverTemplate(req.user as any, parsedBody);
      return sendSuccess(res, created, 201);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /occurrence-book/settings/handover-templates/{id}:
 *   patch:
 *     tags:
 *       - Occurrence Book
 *     summary: Update handover checklist template item (Manager only)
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
 *               title:
 *                 type: string
 *               description:
 *                 type: string
 *               is_required:
 *                 type: boolean
 *               is_active:
 *                 type: boolean
 *               sort_order:
 *                 type: integer
 *     responses:
 *       200:
 *         description: Checklist template updated successfully
 */
occurrenceBookRouter.patch(
  '/settings/handover-templates/:id',
  authenticate,
  requireRole(['admin', 'manager']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsedBody = updateHandoverTemplateSchema.parse(req.body);
      const updated = await occurrenceBookService.updateHandoverTemplate(
        req.user as any,
        req.params.id,
        parsedBody
      );
      return sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /occurrence-book/settings/handover-templates/{id}:
 *   delete:
 *     tags:
 *       - Occurrence Book
 *     summary: Delete handover checklist template item (Manager only)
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
 *         description: Checklist template item deleted
 */
occurrenceBookRouter.delete(
  '/settings/handover-templates/:id',
  authenticate,
  requireRole(['admin', 'manager']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await occurrenceBookService.deleteHandoverTemplate(req.user as any, req.params.id);
      return sendSuccess(res, null);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /occurrence-book/settings/config:
 *   get:
 *     tags:
 *       - Occurrence Book
 *     summary: Get occurrence book configuration
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Occurrence book configuration
 */
occurrenceBookRouter.get(
  '/settings/config',
  authenticate,
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const config = await occurrenceBookService.getOccurrenceConfig();
      return sendSuccess(res, config);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /occurrence-book/settings/config:
 *   patch:
 *     tags:
 *       - Occurrence Book
 *     summary: Update occurrence book configuration (Manager only)
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - handover_ack_timeout_minutes
 *             properties:
 *               handover_ack_timeout_minutes:
 *                 type: integer
 *                 example: 45
 *     responses:
 *       200:
 *         description: Configuration updated
 */
occurrenceBookRouter.patch(
  '/settings/config',
  authenticate,
  requireRole(['admin', 'manager']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsedBody = updateOccurrenceSettingsSchema.parse(req.body);
      const config = await occurrenceBookService.updateOccurrenceConfig(req.user as any, parsedBody);
      return sendSuccess(res, config);
    } catch (err) {
      next(err);
    }
  }
);
