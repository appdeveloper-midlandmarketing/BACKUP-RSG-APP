import { Router } from 'express';
import {
  createBranchHandler,
  listBranchesHandler,
  getBranchHandler,
  updateBranchHandler,
  disableBranchHandler,
  enableBranchHandler,
  deleteBranchHandler,
  restoreBranchHandler,
  getBranchHistoryHandler,
  detectTimezoneHandler,
} from './branch.controller';
import { authenticate, requireRole } from '../../middleware/auth';

const router = Router();

// All branch management routes require authentication and manager role
router.use(authenticate, requireRole('manager'));

/**
 * @openapi
 * /branches:
 *   post:
 *     tags:
 *       - Branches
 *     summary: Create a new operational branch (Manager only)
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
 *               - lat
 *               - lng
 *             properties:
 *               name:
 *                 type: string
 *                 example: North District Office
 *               address:
 *                 type: string
 *                 example: 45 High Street, Manchester
 *               lat:
 *                 type: number
 *                 format: double
 *                 example: 53.480759
 *               lng:
 *                 type: number
 *                 format: double
 *                 example: -2.242631
 *               radius_m:
 *                 type: number
 *                 default: 100
 *                 example: 120
 *               timeZone:
 *                 type: string
 *                 description: Optional IANA time zone override (auto-detected offline from lat/lng when omitted)
 *                 example: Asia/Kolkata
 *               timezone:
 *                 type: string
 *                 description: Alias for timeZone (IANA identifier)
 *                 example: Asia/Kolkata
 *               is_active:
 *                 type: boolean
 *                 default: true
 *                 example: true
 *     responses:
 *       201:
 *         description: Branch successfully created (includes timezone, timeZone, and timeZoneLabel)
 *       400:
 *         description: Validation error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       403:
 *         description: Forbidden - Manager role required
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       409:
 *         description: Branch with this name already exists
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 */
router.post('/', createBranchHandler);

/**
 * @openapi
 * /branches:
 *   get:
 *     tags:
 *       - Branches
 *     summary: List branches with pagination and search (Manager only)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 10
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *         description: Search by name or address
 *       - in: query
 *         name: is_active
 *         schema:
 *           type: string
 *           enum: [true, false, all]
 *     responses:
 *       200:
 *         description: Paginated list of branches
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 */
router.get('/', listBranchesHandler);

/**
 * @openapi
 * /branches/history:
 *   get:
 *     tags:
 *       - Branches
 *     summary: Get branch audit and change history (Manager only)
 *     description: Returns paginated historical audit log and soft-deleted branches with deletion reasons.
 *     security:
 *       - bearerAuth: []
 *     parameters:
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
 *       - in: query
 *         name: client_id
 *         schema:
 *           type: string
 *         description: Filter by client ID
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *         description: Search by name, address, or reason
 *     responses:
 *       200:
 *         description: Branch history log
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     items:
 *                       type: array
 *                       items:
 *                         type: object
 *                     total:
 *                       type: integer
 *                       example: 12
 *                     page:
 *                       type: integer
 *                       example: 1
 *                     limit:
 *                       type: integer
 *                       example: 50
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       403:
 *         description: Forbidden - Manager role required
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
/**
 * @openapi
 * /branches/detect-timezone:
 *   get:
 *     tags:
 *       - Branches
 *     summary: Detect IANA time zone offline from branch map coordinates (Manager only)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: lat
 *         required: true
 *         schema:
 *           type: number
 *           format: double
 *         example: 12.9716
 *       - in: query
 *         name: lng
 *         required: true
 *         schema:
 *           type: number
 *           format: double
 *         example: 77.5946
 *     responses:
 *       200:
 *         description: Detected IANA time zone and short label
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     timeZone:
 *                       type: string
 *                       example: Asia/Kolkata
 *                     timezone:
 *                       type: string
 *                       example: Asia/Kolkata
 *                     timeZoneLabel:
 *                       type: string
 *                       example: IST
 *                     source:
 *                       type: string
 *                       example: map_pin
 *       400:
 *         description: Invalid coordinates or unable to detect time zone
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 */
router.get('/detect-timezone', detectTimezoneHandler);

router.get('/history', getBranchHistoryHandler);

/**
 * @openapi
 * /branches/{id}:
 *   get:
 *     tags:
 *       - Branches
 *     summary: Get branch details by ID (Manager only)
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
 *         description: Branch details
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       404:
 *         description: Branch not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 */
router.get('/:id', getBranchHandler);

/**
 * @openapi
 * /branches/{id}:
 *   put:
 *     tags:
 *       - Branches
 *     summary: Update branch details (Manager only)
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
 *               name:
 *                 type: string
 *                 example: North District Office HQ
 *               address:
 *                 type: string
 *                 example: 50 High Street, Manchester
 *               lat:
 *                 type: number
 *                 example: 53.480759
 *               lng:
 *                 type: number
 *                 example: -2.242631
 *               radius_m:
 *                 type: number
 *                 example: 150
 *               timeZone:
 *                 type: string
 *                 description: Optional IANA time zone override (re-detected from lat/lng if coordinates move and no override is passed)
 *                 example: Asia/Kolkata
 *               timezone:
 *                 type: string
 *                 description: Alias for timeZone
 *               confirm_timezone_change:
 *                 type: boolean
 *                 description: Required to be true when changing the time zone of a branch that already has shifts
 *                 example: true
 *               is_active:
 *                 type: boolean
 *                 example: true
 *     responses:
 *       200:
 *         description: Branch successfully updated (includes timezone, timeZone, and timeZoneLabel)
 *       409:
 *         description: Confirmation required when changing time zone of a branch that has shifts
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       400:
 *         description: Validation error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       404:
 *         description: Branch not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 */
router.put('/:id', updateBranchHandler);
router.patch('/:id', updateBranchHandler);

/**
 * @openapi
 * /branches/{id}/disable:
 *   patch:
 *     tags:
 *       - Branches
 *     summary: Disable a branch (Manager only)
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
 *         description: Branch disabled
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       404:
 *         description: Branch not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 */
router.patch('/:id/disable', disableBranchHandler);

/**
 * @openapi
 * /branches/{id}/enable:
 *   patch:
 *     tags:
 *       - Branches
 *     summary: Re-enable a disabled branch (Manager only)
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
 *         description: Branch re-enabled
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       404:
 *         description: Branch not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 */
router.patch('/:id/enable', enableBranchHandler);

router.delete('/:id', deleteBranchHandler);
router.post('/:id/delete', deleteBranchHandler);
router.post('/:id/restore', restoreBranchHandler);

export const branchRoutes = router;
