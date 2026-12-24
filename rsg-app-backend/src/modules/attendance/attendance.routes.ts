import { Router } from 'express';
import {
  checkInHandler,
  checkOutHandler,
  startBreakHandler,
  endBreakHandler,
  manualAttendanceHandler,
  forceCheckoutHandler,
  unlockCheckinHandler,
  deleteAttendanceHandler,
  getActiveEmployeesHandler,
  getCurrentAttendanceHandler,
  listAttendanceHandler,
  uploadCheckInPhotoHandler,
} from './attendance.controller';
import { authenticate, requireRole, branchScope } from '../../middleware/auth';
import { attendancePhotoUpload } from '../../middleware/upload';

const router = Router();

// All attendance routes require authentication
router.use(authenticate);

/**
 * @openapi
 * /attendance/check-in:
 *   post:
 *     tags:
 *       - Attendance
 *     summary: Employee shift check-in
 *     description: Checks in to an assigned shift. Enforces geofencing, single active shift, early start restrictions (evaluated in the branch IANA time zone), and 5-minute clock rounding. Idempotent via request_id. Response includes additive branchTimeZone.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - shift_id
 *               - lat
 *               - lng
 *               - accuracy_m
 *               - device_time
 *               - method
 *               - request_id
 *             properties:
 *               shift_id:
 *                 type: string
 *                 example: shift-day-001
 *               lat:
 *                 type: number
 *                 example: 51.50735
 *               lng:
 *                 type: number
 *                 example: -0.12775
 *               accuracy_m:
 *                 type: number
 *                 example: 12.5
 *               device_time:
 *                 type: string
 *                 format: date-time
 *                 example: "2026-11-01T07:58:00Z"
 *               method:
 *                 type: string
 *                 enum: [gps, qr, face, manual]
 *                 example: gps
 *               request_id:
 *                 type: string
 *                 example: "req-checkin-001"
 *               check_in_photo_url:
 *                 type: string
 *                 nullable: true
 *                 example: "/uploads/attendance/checkin-1730000000000.jpg"
 *               liveness_verified:
 *                 type: boolean
 *                 example: true
 *               tz_offset_minutes:
 *                 type: integer
 *                 description: Device UTC offset in minutes (e.g. 330 for UTC+05:30)
 *                 example: 330
 *     responses:
 *       201:
 *         description: Check-in successful (includes additive branchTimeZone and branch timeZone/timeZoneLabel)
 *       400:
 *         description: Validation or GPS accuracy error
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
 *         description: Outside geofence, unassigned shift, early start restricted, or max check-outs reached (marked absent)
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       404:
 *         description: Shift not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       409:
 *         description: Active shift already in progress or duplicate request_id
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 */
router.post('/check-in', checkInHandler);

/**
 * @openapi
 * /attendance/upload-checkin-photo:
 *   post:
 *     tags:
 *       - Attendance
 *     summary: Upload live check-in verification photo
 *     description: Uploads a live camera selfie captured during check-in liveness verification (JPG, PNG, WEBP up to 5 MB) and returns the public file URL.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required:
 *               - photo
 *             properties:
 *               photo:
 *                 type: string
 *                 format: binary
 *     responses:
 *       201:
 *         description: Check-in verification photo uploaded successfully
 *       400:
 *         description: Missing file or invalid image type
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
 */
router.post('/upload-checkin-photo', attendancePhotoUpload.single('photo'), uploadCheckInPhotoHandler);

/**
 * @openapi
 * /attendance/check-out:
 *   post:
 *     tags:
 *       - Attendance
 *     summary: Employee shift check-out
 *     description: Clocks out of active shift, calculates gross and net duration, deducts lunch, and credits overtime according to shift rules. On the 3rd check-out within the same shift occurrence, marks the attendance status as absent and blocks further check-ins for that shift. Idempotent via request_id.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - shift_id
 *               - lat
 *               - lng
 *               - accuracy_m
 *               - device_time
 *               - method
 *               - request_id
 *             properties:
 *               shift_id:
 *                 type: string
 *                 example: shift-day-001
 *               lat:
 *                 type: number
 *                 example: 51.50735
 *               lng:
 *                 type: number
 *                 example: -0.12775
 *               accuracy_m:
 *                 type: number
 *                 example: 15.0
 *               device_time:
 *                 type: string
 *                 format: date-time
 *                 example: "2026-11-01T16:03:00Z"
 *               method:
 *                 type: string
 *                 enum: [gps, qr, face, manual]
 *                 example: gps
 *               request_id:
 *                 type: string
 *                 example: "req-checkout-001"
 *     responses:
 *       200:
 *         description: Check-out successful with payroll calculations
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
 *         description: Forbidden or branch mismatch
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       404:
 *         description: No active shift found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 */
router.post('/check-out', checkOutHandler);

/**
 * @openapi
 * /attendance/break/start:
 *   post:
 *     tags:
 *       - Attendance
 *     summary: Start an employee shift break
 *     description: Starts a break for the employee's active checked-in shift and records the break start timestamp in UTC. Idempotent via request_id.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - device_time
 *               - request_id
 *             properties:
 *               shift_id:
 *                 type: string
 *                 example: shift-day-001
 *               device_time:
 *                 type: string
 *                 format: date-time
 *                 example: "2026-11-01T12:00:00Z"
 *               request_id:
 *                 type: string
 *                 example: "req-break-start-001"
 *     responses:
 *       200:
 *         description: Break started successfully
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
 *       404:
 *         description: No active shift found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       409:
 *         description: Break already in progress
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 */
router.post('/break/start', startBreakHandler);

/**
 * @openapi
 * /attendance/break/end:
 *   post:
 *     tags:
 *       - Attendance
 *     summary: End an employee shift break
 *     description: Ends the active break, calculates elapsed break seconds and minutes, and stores totals in the database. Idempotent via request_id.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - device_time
 *               - request_id
 *             properties:
 *               shift_id:
 *                 type: string
 *                 example: shift-day-001
 *               device_time:
 *                 type: string
 *                 format: date-time
 *                 example: "2026-11-01T12:30:00Z"
 *               request_id:
 *                 type: string
 *                 example: "req-break-end-001"
 *     responses:
 *       200:
 *         description: Break ended and duration calculated
 *       400:
 *         description: Validation error or no active break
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
 *       404:
 *         description: No active shift found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 */
router.post('/break/end', endBreakHandler);

/**
 * @openapi
 * /attendance/active:
 *   get:
 *     tags:
 *       - Attendance
 *     summary: List currently active checked-in employees
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: List of active checked-in employees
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
router.get('/active', branchScope(), getActiveEmployeesHandler);

/**
 * @openapi
 * /attendance/current:
 *   get:
 *     tags:
 *       - Attendance
 *     summary: Get currently active checked-in attendance record for the logged-in employee
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Active attendance record or null if not currently checked in
 *       401:
 *         description: Unauthorized
 */
router.get('/current', getCurrentAttendanceHandler);

/**
 * @openapi
 * /attendance:
 *   get:
 *     tags:
 *       - Attendance
 *     summary: List attendance records with filters and pagination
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
 *         name: branch_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: user_id
 *         schema:
 *           type: string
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
 *         name: status
 *         schema:
 *           type: string
 *       - in: query
 *         name: group_by_day
 *         schema:
 *           type: boolean
 *         description: When true, aggregates multiple check-ins/outs per employee per UTC day into a single daily record
 *     responses:
 *       200:
 *         description: Paginated attendance records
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
router.get('/', branchScope(), listAttendanceHandler);

/**
 * @openapi
 * /attendance/manual:
 *   post:
 *     tags:
 *       - Attendance
 *     summary: Manual attendance entry (Manager only)
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - user_id
 *               - shift_id
 *               - check_in_at
 *               - request_id
 *             properties:
 *               user_id:
 *                 type: string
 *                 example: usr-emp-001
 *               shift_id:
 *                 type: string
 *                 example: shift-day-001
 *               check_in_at:
 *                 type: string
 *                 format: date-time
 *                 example: "2026-11-01T08:00:00Z"
 *               check_out_at:
 *                 type: string
 *                 format: date-time
 *                 example: "2026-11-01T16:00:00Z"
 *               status:
 *                 type: string
 *                 enum: [present, late, absent, half_day]
 *                 default: present
 *               notes:
 *                 type: string
 *                 example: Approved manual entry due to device outage
 *               request_id:
 *                 type: string
 *                 example: "req-manual-att-001"
 *     responses:
 *       201:
 *         description: Manual attendance entry recorded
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
 *       404:
 *         description: User or shift not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 */
router.post('/manual', requireRole('manager'), manualAttendanceHandler);

/**
 * @openapi
 * /attendance/{id}/force-checkout:
 *   post:
 *     tags:
 *       - Attendance
 *     summary: Force check-out an active employee (Manager only)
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
 *         description: Employee successfully checked out by manager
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
 *       404:
 *         description: Record not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 */
router.post('/:id/force-checkout', requireRole('manager'), forceCheckoutHandler);

/**
 * @openapi
 * /attendance/{id}/unlock-checkin:
 *   post:
 *     tags:
 *       - Attendance
 *     summary: Unlock a guard's check-in after reaching max check-outs (Manager only)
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
 *         description: Check-in unlocked successfully for this shift
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden - Manager role required
 *       404:
 *         description: Attendance record not found
 */
router.post('/:id/unlock-checkin', requireRole('manager'), unlockCheckinHandler);

/**
 * @openapi
 * /attendance/{id}:
 *   delete:
 *     tags:
 *       - Attendance
 *     summary: Delete attendance record (Manager only)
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
 *         description: Record deleted and logged to audit_logs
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
 *       404:
 *         description: Record not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 */
router.delete('/:id', requireRole('manager'), deleteAttendanceHandler);

export const attendanceRoutes = router;
