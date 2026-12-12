import { Router, Request, Response } from 'express';
import { authenticate, requireRole } from '../../middleware/auth';
import { sendError, sendSuccess } from '../../utils/response';
import { payrollService, getTodayInTimeZone, type PayrollActor } from './payroll.service';
import { payrollPhaseCService } from './payroll.phase-c.service';
import { payrollPhaseDService } from './payroll.phase-d.service';
import { payrollPhaseFService } from './payroll.phase-f.service';
import { payrollPhaseGService } from './payroll.phase-g.service';
import { payrollLiveService } from './payroll.live.service';
import { subscribePayrollEvents } from './payroll.events';
import { handleTicketUpload } from './payroll.upload';
import { payrollDataLoader } from './payroll.loader';
import { calculatePayroll } from './payroll.engine';
import { addDaysPlainDate } from './payroll.timezone';
import {
  addTicketMessageSchema,
  adminListTicketsQuerySchema,
  adminResolveTicketSchema,
  adminUpdateTicketSchema,
  approvePeriodSchema,
  billingExplanationSchema,
  billingExportQuerySchema,
  billingExtraHoursSchema,
  billingSummaryQuerySchema,
  calculatePeriodSchema,
  createAdjustmentSchema,
  createBillingContractSchema,
  createBranchRateSchema,
  createEmployeeRateSchema,
  createTicketSchema,
  dryRunCalculateSchema,
  exportPeriodQuerySchema,
  generateDailyPaySchema,
  guardDaysQuerySchema,
  guardListTicketsQuerySchema,
  guardPeriodsQuerySchema,
  listAdjustmentsQuerySchema,
  listBillingContractsQuerySchema,
  listBillingExportsQuerySchema,
  listBranchRatesQuerySchema,
  listDailyPayQuerySchema,
  listExceptionsQuerySchema,
  listPeriodsQuerySchema,
  listRatesQuerySchema,
  livePayrollQuerySchema,
  lockPeriodSchema,
  rateHistoryQuerySchema,
  reopenTicketSchema,
  resolveExceptionSchema,
  reverseAdjustmentSchema,
  unlockPeriodSchema,
  updateLeavePayRulesSchema,
  updatePayrollSettingsSchema,
} from './payroll.validation';

export const payrollRouter = Router();
export const guardPayrollRouter = Router();

const toActor = (req: Request): PayrollActor => ({
  id: req.user!.id,
  name: req.user!.name,
  role: req.user!.role,
});

const handleRouteError = (res: Response, err: any, fallbackMessage: string) => {
  if (err?.name === 'ZodError') {
    const details = (err.issues || err.errors || []).map((e: any) => ({
      path: Array.isArray(e.path) ? e.path.join('.') : '',
      message: e.message,
    }));
    const msg = details.map((d: any) => d.message).join('; ');
    return sendError(res, 'VALIDATION_ERROR', msg || 'Invalid input parameters', 400, details);
  }
  return sendError(
    res,
    err?.code || 'INTERNAL_ERROR',
    err?.message || fallbackMessage,
    err?.statusCode || 500,
    err?.details
  );
};

// All payroll routes require authentication; /me is guard self-service (own data only),
// and all other /payroll/* routes strictly require the admin role (403 for others).
payrollRouter.use(authenticate);
payrollRouter.use('/me', guardPayrollRouter);
payrollRouter.use(requireRole('admin'));

/**
 * @openapi
 * tags:
 *   - name: Payroll
 *     description: Payroll settings, overtime & premium rules, leave pay rules, and immutable employee/branch rate cards (Admin only)
 */

/**
 * @openapi
 * /payroll/settings:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: Get payroll settings and leave pay rules (Admin only)
 *     description: Returns the current payroll configuration (pay period, time zone, currency, overtime default, night/weekend/bank holiday premiums, daily pay generation time, query reopen window, blocking exceptions, and leave pay rules).
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Current payroll settings retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 id: "ps-uuid-001"
 *                 version: 1
 *                 pay_frequency: "weekly"
 *                 week_start_day: "monday"
 *                 month_start_day: 1
 *                 timezone: "Europe/London"
 *                 currency: "GBP"
 *                 daily_pay_generation_time: "06:00"
 *                 live_update_mode: "HOURLY"
 *                 query_reopen_days: 7
 *                 block_approval_with_open_queries: false
 *                 overtime_mode: "after_scheduled_end"
 *                 default_overtime:
 *                   type: "multiplier"
 *                   rate_pence: null
 *                   multiplier: 1.5
 *                 night_premium:
 *                   enabled: true
 *                   type: "multiplier"
 *                   rate_pence: null
 *                   multiplier: 1.25
 *                   window_start: "22:00"
 *                   window_end: "06:00"
 *                 weekend_premium:
 *                   enabled: true
 *                   type: "fixed"
 *                   rate_pence: 1500
 *                   multiplier: null
 *                   days: ["saturday", "sunday"]
 *                 bank_holiday_premium:
 *                   enabled: true
 *                   type: "multiplier"
 *                   rate_pence: null
 *                   multiplier: 2.0
 *                   dates: ["2026-12-25", "2026-12-26"]
 *                 blocking_exception_types: ["missing_clock_out", "no_pay_rate"]
 *                 leave_pay_rules:
 *                   - id: "rule-1"
 *                     leave_type_id: "lt-annual"
 *                     leave_type_key: "annual"
 *                     leave_type_name: "Annual Leave"
 *                     is_paid: true
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/settings', async (_req: Request, res: Response) => {
  try {
    const settings = await payrollService.getSettings();
    return sendSuccess(res, settings);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to fetch payroll settings');
  }
});

/**
 * @openapi
 * /payroll/settings:
 *   put:
 *     tags:
 *       - Payroll
 *     summary: Update payroll settings (Admin only)
 *     description: Creates a new versioned payroll settings snapshot, optionally updates leave pay rules, enforces request_id idempotency, and writes an audit log entry. All money fields are integer pence.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - request_id
 *               - default_overtime
 *               - night_premium
 *               - weekend_premium
 *               - bank_holiday_premium
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-payroll-settings-20261203-001"
 *               pay_frequency:
 *                 type: string
 *                 enum: [weekly, fortnightly, monthly]
 *                 example: "weekly"
 *               week_start_day:
 *                 type: string
 *                 enum: [monday, tuesday, wednesday, thursday, friday, saturday, sunday]
 *                 example: "monday"
 *               month_start_day:
 *                 type: integer
 *                 example: 1
 *               timezone:
 *                 type: string
 *                 example: "Europe/London"
 *               currency:
 *                 type: string
 *                 example: "GBP"
 *               daily_pay_generation_time:
 *                 type: string
 *                 example: "06:00"
 *               live_update_mode:
 *                 type: string
 *                 enum: [HOURLY, EVERY_MINUTE]
 *                 default: "HOURLY"
 *                 description: Controls how often live shift earnings step up on screen (HOURLY = once per completed hour on duty, EVERY_MINUTE = minute by minute).
 *                 example: "HOURLY"
 *               query_reopen_days:
 *                 type: integer
 *                 example: 7
 *               block_approval_with_open_queries:
 *                 type: boolean
 *                 example: false
 *               overtime_mode:
 *                 type: string
 *                 enum: [after_scheduled_end]
 *                 example: "after_scheduled_end"
 *               default_overtime:
 *                 type: object
 *                 example:
 *                   type: "multiplier"
 *                   rate_pence: null
 *                   multiplier: 1.5
 *               night_premium:
 *                 type: object
 *                 example:
 *                   enabled: true
 *                   type: "multiplier"
 *                   rate_pence: null
 *                   multiplier: 1.25
 *                   window_start: "22:00"
 *                   window_end: "06:00"
 *               weekend_premium:
 *                 type: object
 *                 example:
 *                   enabled: true
 *                   type: "fixed"
 *                   rate_pence: 1500
 *                   multiplier: null
 *                   days: ["saturday", "sunday"]
 *               bank_holiday_premium:
 *                 type: object
 *                 example:
 *                   enabled: true
 *                   type: "multiplier"
 *                   rate_pence: null
 *                   multiplier: 2.0
 *                   dates: ["2026-12-25", "2026-12-26"]
 *               blocking_exception_types:
 *                 type: array
 *                 items:
 *                   type: string
 *                 example: ["missing_clock_out", "system_generated_clock_out", "no_pay_rate"]
 *               leave_pay_rules:
 *                 type: array
 *                 items:
 *                   type: object
 *                 example:
 *                   - leave_type_id: "lt-annual"
 *                     is_paid: true
 *               reason:
 *                 type: string
 *                 example: "Updated winter bank holidays and night premium"
 *           example:
 *             request_id: "req-payroll-settings-20261203-001"
 *             pay_frequency: "weekly"
 *             week_start_day: "monday"
 *             month_start_day: 1
 *             timezone: "Europe/London"
 *             currency: "GBP"
 *             daily_pay_generation_time: "06:00"
 *             live_update_mode: "HOURLY"
 *             query_reopen_days: 7
 *             block_approval_with_open_queries: false
 *             overtime_mode: "after_scheduled_end"
 *             default_overtime:
 *               type: "multiplier"
 *               rate_pence: null
 *               multiplier: 1.5
 *             night_premium:
 *               enabled: true
 *               type: "multiplier"
 *               rate_pence: null
 *               multiplier: 1.25
 *               window_start: "22:00"
 *               window_end: "06:00"
 *             weekend_premium:
 *               enabled: true
 *               type: "fixed"
 *               rate_pence: 1500
 *               multiplier: null
 *               days: ["saturday", "sunday"]
 *             bank_holiday_premium:
 *               enabled: true
 *               type: "multiplier"
 *               rate_pence: null
 *               multiplier: 2.0
 *               dates: ["2026-12-25", "2026-12-26"]
 *             blocking_exception_types: ["missing_clock_out", "system_generated_clock_out", "no_pay_rate"]
 *             reason: "Configured Q4 premiums"
 *     responses:
 *       200:
 *         description: Payroll settings updated successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 id: "ps-uuid-002"
 *                 version: 2
 *                 pay_frequency: "weekly"
 *                 week_start_day: "monday"
 *                 timezone: "Europe/London"
 *                 currency: "GBP"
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
payrollRouter.put('/settings', async (req: Request, res: Response) => {
  try {
    const parsed = updatePayrollSettingsSchema.parse(req.body);
    const updated = await payrollService.updateSettings(toActor(req), parsed, req);
    return sendSuccess(res, updated);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to update payroll settings');
  }
});

/**
 * @openapi
 * /payroll/leave-pay-rules:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: List leave pay rules (Admin only)
 *     description: Lists paid/unpaid configuration flags for each leave type.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Leave pay rules list
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 - id: "rule-uuid-1"
 *                   leave_type_id: "lt-annual"
 *                   leave_type_key: "annual"
 *                   leave_type_name: "Annual Leave"
 *                   is_paid: true
 *                 - id: "rule-uuid-2"
 *                   leave_type_id: "lt-unpaid"
 *                   leave_type_key: "unpaid"
 *                   leave_type_name: "Unpaid Leave"
 *                   is_paid: false
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/leave-pay-rules', async (_req: Request, res: Response) => {
  try {
    const rules = await payrollService.getLeavePayRules();
    return sendSuccess(res, rules);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to fetch leave pay rules');
  }
});

/**
 * @openapi
 * /payroll/leave-pay-rules:
 *   put:
 *     tags:
 *       - Payroll
 *     summary: Update leave pay rules (Admin only)
 *     description: Sets the paid or unpaid flag for leave types. Requires request_id for idempotency and creates an audit log entry.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - request_id
 *               - rules
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-leave-rules-001"
 *               rules:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     leave_type_id:
 *                       type: string
 *                     is_paid:
 *                       type: boolean
 *                 example:
 *                   - leave_type_id: "lt-annual"
 *                     is_paid: true
 *                   - leave_type_id: "lt-unpaid"
 *                     is_paid: false
 *           example:
 *             request_id: "req-leave-rules-001"
 *             rules:
 *               - leave_type_id: "lt-annual"
 *                 is_paid: true
 *               - leave_type_id: "lt-unpaid"
 *                 is_paid: false
 *     responses:
 *       200:
 *         description: Leave pay rules updated
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 - id: "rule-uuid-1"
 *                   leave_type_id: "lt-annual"
 *                   leave_type_key: "annual"
 *                   leave_type_name: "Annual Leave"
 *                   is_paid: true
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
payrollRouter.put('/leave-pay-rules', async (req: Request, res: Response) => {
  try {
    const parsed = updateLeavePayRulesSchema.parse(req.body);
    const rules = await payrollService.updateLeavePayRules(toActor(req), parsed, req);
    return sendSuccess(res, rules);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to update leave pay rules');
  }
});

/**
 * @openapi
 * /payroll/rates:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: List employees with active rate cards and missing-rate flags (Admin only)
 *     description: Lists employees with their current active hourly rate (in pence), optional overtime override, active branch overrides, upcoming scheduled rate, and has_rate boolean.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *         description: Filter by employee name, email, or position
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *         description: Filter to employees assigned to shifts at this branch (currently or in the last 30 days)
 *       - in: query
 *         name: missing_rate_only
 *         schema:
 *           type: string
 *           enum: ["true", "false"]
 *         description: Return only employees who currently have no rate card
 *       - in: query
 *         name: as_of
 *         schema:
 *           type: string
 *           example: "2026-12-03"
 *         description: Plain YYYY-MM-DD date used to evaluate active rate cards (defaults to today in company timezone)
 *     responses:
 *       200:
 *         description: Employee rate cards list retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 as_of: "2026-12-03"
 *                 missing_rate_count: 1
 *                 employees:
 *                   - user_id: "user-guard-001"
 *                     name: "Ravi Patel"
 *                     email: "ravi@region.com"
 *                     role: "employee"
 *                     status: "active"
 *                     branch_id: "branch-1"
 *                     branch_name: "London HQ"
 *                     has_rate: true
 *                     current_rate:
 *                       id: "rate-uuid-001"
 *                       hourly_rate_pence: 1200
 *                       overtime_type: "fixed"
 *                       overtime_rate_pence: 1800
 *                       overtime_multiplier: null
 *                       effective_from: "2026-12-01"
 *                       effective_to: null
 *                       reason: "Annual pay review"
 *                     active_branch_overrides: []
 *                     upcoming_rate: null
 *                     history_count: 1
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/rates', async (req: Request, res: Response) => {
  try {
    const query = listRatesQuerySchema.parse(req.query);
    const result = await payrollService.listEmployeeRates(query);
    return sendSuccess(res, result);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to fetch employee rate cards');
  }
});

/**
 * @openapi
 * /payroll/rates:
 *   post:
 *     tags:
 *       - Payroll
 *     summary: Create a new employee rate card row (Admin only)
 *     description: Appends a new employee hourly rate (and optional overtime override) effective from a YYYY-MM-DD date with a mandatory reason. Never overwrites existing rate history. Money is stored in integer pence.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - request_id
 *               - user_id
 *               - hourly_rate_pence
 *               - effective_from
 *               - reason
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-rate-ravi-001"
 *               user_id:
 *                 type: string
 *                 example: "user-guard-001"
 *               hourly_rate_pence:
 *                 type: integer
 *                 example: 1200
 *               overtime_type:
 *                 type: string
 *                 nullable: true
 *                 enum: [fixed, multiplier]
 *                 example: "fixed"
 *               overtime_rate_pence:
 *                 type: integer
 *                 nullable: true
 *                 example: 1800
 *               overtime_multiplier:
 *                 type: number
 *                 nullable: true
 *                 example: null
 *               effective_from:
 *                 type: string
 *                 example: "2026-12-01"
 *               effective_from_time:
 *                 type: string
 *                 nullable: true
 *                 description: Optional local start time (HH:mm) on effective_from when the new rate takes effect.
 *                 example: null
 *               effective_to:
 *                 type: string
 *                 nullable: true
 *                 example: null
 *               reason:
 *                 type: string
 *                 example: "Initial SIA Door Supervisor pay rate"
 *           example:
 *             request_id: "req-rate-ravi-001"
 *             user_id: "user-guard-001"
 *             hourly_rate_pence: 1200
 *             overtime_type: "fixed"
 *             overtime_rate_pence: 1800
 *             overtime_multiplier: null
 *             effective_from: "2026-12-01"
 *             effective_to: null
 *             reason: "Initial SIA Door Supervisor pay rate"
 *     responses:
 *       201:
 *         description: Employee rate card row created (history preserved)
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 id: "rate-uuid-001"
 *                 user_id: "user-guard-001"
 *                 hourly_rate_pence: 1200
 *                 overtime_type: "fixed"
 *                 overtime_rate_pence: 1800
 *                 overtime_multiplier: null
 *                 effective_from: "2026-12-01"
 *                 effective_to: null
 *                 reason: "Initial SIA Door Supervisor pay rate"
 *                 request_id: "req-rate-ravi-001"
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
payrollRouter.post('/rates', async (req: Request, res: Response) => {
  try {
    const parsed = createEmployeeRateSchema.parse(req.body);
    const created = await payrollService.createEmployeeRate(toActor(req), parsed, req);
    return sendSuccess(res, created, 201);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to create employee rate card');
  }
});

/**
 * @openapi
 * /payroll/rates/{userId}/history:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: Get full immutable rate card history for an employee (Admin only)
 *     description: Returns all historical, active, and upcoming rate cards and employee+branch overrides for the specified employee.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *         description: Employee user ID
 *       - in: query
 *         name: as_of
 *         schema:
 *           type: string
 *           example: "2026-12-03"
 *     responses:
 *       200:
 *         description: Employee rate history retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 user:
 *                   id: "user-guard-001"
 *                   name: "Ravi Patel"
 *                   email: "ravi@region.com"
 *                 as_of: "2026-12-03"
 *                 current_rate:
 *                   id: "rate-uuid-002"
 *                   hourly_rate_pence: 1350
 *                   effective_from: "2026-12-01"
 *                   status: "active"
 *                   reason: "Annual review"
 *                 employee_rates:
 *                   - id: "rate-uuid-002"
 *                     hourly_rate_pence: 1350
 *                     effective_from: "2026-12-01"
 *                     computed_effective_to: null
 *                     status: "active"
 *                     reason: "Annual review"
 *                   - id: "rate-uuid-001"
 *                     hourly_rate_pence: 1200
 *                     effective_from: "2026-10-01"
 *                     computed_effective_to: "2026-11-30"
 *                     status: "superseded"
 *                     reason: "Initial rate"
 *                 branch_overrides: []
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/rates/:userId/history', async (req: Request, res: Response) => {
  try {
    const query = rateHistoryQuerySchema.parse(req.query);
    const history = await payrollService.getEmployeeRateHistory(
      String(req.params.userId),
      query.as_of
    );
    return sendSuccess(res, history);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to fetch employee rate history');
  }
});

/**
 * @openapi
 * /payroll/branch-rates:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: List branch rate overrides (Admin only)
 *     description: Lists branch-wide and employee+branch rate overrides with effective dates and history status.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: user_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: as_of
 *         schema:
 *           type: string
 *           example: "2026-12-03"
 *     responses:
 *       200:
 *         description: Branch rate overrides retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 as_of: "2026-12-03"
 *                 branch_rates:
 *                   - id: "br-uuid-001"
 *                     branch_id: "branch-1"
 *                     branch_name: "London HQ"
 *                     user_id: null
 *                     hourly_rate_pence: null
 *                     overtime_type: "multiplier"
 *                     overtime_rate_pence: null
 *                     overtime_multiplier: 1.75
 *                     effective_from: "2026-12-01"
 *                     status: "active"
 *                     reason: "Central London site overtime enhancement"
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/branch-rates', async (req: Request, res: Response) => {
  try {
    const query = listBranchRatesQuerySchema.parse(req.query);
    const result = await payrollService.listBranchRates(query);
    return sendSuccess(res, result);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to fetch branch rate overrides');
  }
});

/**
 * @openapi
 * /payroll/branch-rates:
 *   post:
 *     tags:
 *       - Payroll
 *     summary: Create a branch or employee+branch rate override (Admin only)
 *     description: Appends an immutable branch rate override (branch-wide overtime override when user_id is null, or employee+branch hourly/overtime override when user_id is set).
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - request_id
 *               - branch_id
 *               - effective_from
 *               - reason
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-branch-rate-001"
 *               branch_id:
 *                 type: string
 *                 example: "branch-1"
 *               user_id:
 *                 type: string
 *                 nullable: true
 *                 example: "user-guard-001"
 *               hourly_rate_pence:
 *                 type: integer
 *                 nullable: true
 *                 example: 1400
 *               overtime_type:
 *                 type: string
 *                 nullable: true
 *                 enum: [fixed, multiplier]
 *                 example: "multiplier"
 *               overtime_rate_pence:
 *                 type: integer
 *                 nullable: true
 *                 example: null
 *               overtime_multiplier:
 *                 type: number
 *                 nullable: true
 *                 example: 1.75
 *               effective_from:
 *                 type: string
 *                 example: "2026-12-01"
 *               effective_from_time:
 *                 type: string
 *                 nullable: true
 *                 description: Optional local start time (HH:mm) on effective_from when the new rate takes effect.
 *                 example: null
 *               effective_to:
 *                 type: string
 *                 nullable: true
 *                 example: null
 *               reason:
 *                 type: string
 *                 example: "High-security site uplift"
 *           example:
 *             request_id: "req-branch-rate-001"
 *             branch_id: "branch-1"
 *             user_id: "user-guard-001"
 *             hourly_rate_pence: 1400
 *             overtime_type: "multiplier"
 *             overtime_rate_pence: null
 *             overtime_multiplier: 1.75
 *             effective_from: "2026-12-01"
 *             effective_to: null
 *             reason: "High-security site uplift"
 *     responses:
 *       201:
 *         description: Branch rate override created successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 id: "br-uuid-001"
 *                 branch_id: "branch-1"
 *                 user_id: "user-guard-001"
 *                 hourly_rate_pence: 1400
 *                 overtime_type: "multiplier"
 *                 overtime_multiplier: 1.75
 *                 effective_from: "2026-12-01"
 *                 reason: "High-security site uplift"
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
payrollRouter.post('/branch-rates', async (req: Request, res: Response) => {
  try {
    const parsed = createBranchRateSchema.parse(req.body);
    const created = await payrollService.createBranchRate(toActor(req), parsed, req);
    return sendSuccess(res, created, 201);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to create branch rate override');
  }
});

/**
 * @openapi
 * /payroll/calculate/dry-run:
 *   post:
 *     tags:
 *       - Payroll
 *     summary: Run a read-only dry-run payroll calculation (Admin only)
 *     description: Collects attendance, shift, assignment, rate, settings, and approved leave inputs via the read-only data loader and runs the pure payroll calculation engine. Saves nothing to the database.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - from_date
 *               - to_date
 *             properties:
 *               from_date:
 *                 type: string
 *                 example: "2026-11-30"
 *               to_date:
 *                 type: string
 *                 example: "2026-12-06"
 *               user_id:
 *                 type: string
 *                 example: "user-guard-001"
 *               branch_id:
 *                 type: string
 *                 example: "branch-1"
 *           example:
 *             from_date: "2026-11-30"
 *             to_date: "2026-12-06"
 *             branch_id: "branch-1"
 *     responses:
 *       200:
 *         description: Dry-run payroll calculation result (nothing persisted)
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 dry_run: true
 *                 from_date: "2026-11-30"
 *                 to_date: "2026-12-06"
 *                 currency: "GBP"
 *                 input_hash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
 *                 warnings: []
 *                 guards: []
 *                 totals:
 *                   guard_count: 1
 *                   day_count: 7
 *                   total_paid_minutes: 2170
 *                   total_gross_pence: 42900
 *                   exception_count: 0
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       422:
 *         description: Unprocessable Entity - Missing required source data (for example Leave planned_minutes)
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *             example:
 *               error:
 *                 code: "LEAVE_PLANNED_MINUTES_MISSING"
 *                 message: "Approved leave request does not contain planned_minutes from the Leave plugin."
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.post('/calculate/dry-run', async (req: Request, res: Response) => {
  try {
    const parsed = dryRunCalculateSchema.parse(req.body);
    const engineInput = await payrollDataLoader.loadInputs(parsed);
    const output = calculatePayroll(engineInput);
    return sendSuccess(res, output);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to run payroll dry-run calculation');
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// PHASE C ROUTES: PERIODS, CALCULATE/RUNS, DAILY PAY, EXCEPTIONS, ADJUSTMENTS
// ──────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /payroll/periods:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: List pay periods (Admin only)
 *     description: Automatically ensures the current period and the next 4 upcoming periods exist (based on pay_frequency and week_start_day in settings), then returns periods with latest run summary, open exception count, and daily totals.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [OPEN, IN_REVIEW, APPROVED, LOCKED]
 *       - in: query
 *         name: from_date
 *         schema:
 *           type: string
 *           example: "2026-11-30"
 *       - in: query
 *         name: to_date
 *         schema:
 *           type: string
 *           example: "2026-12-31"
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *           default: 0
 *     responses:
 *       200:
 *         description: Payroll periods list retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 total: 5
 *                 periods:
 *                   - id: "pp-uuid-001"
 *                     start_date: "2026-11-30"
 *                     end_date: "2026-12-06"
 *                     pay_frequency: "weekly"
 *                     status: "IN_REVIEW"
 *                     current_run_id: "run-uuid-001"
 *                     open_exception_count: 1
 *                     daily_totals_pence: 42900
 *                     changed_day_count: 0
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/periods', async (req: Request, res: Response) => {
  try {
    const query = listPeriodsQuerySchema.parse(req.query);
    const result = await payrollPhaseCService.listPeriods(query);
    return sendSuccess(res, result);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to list payroll periods');
  }
});

/**
 * @openapi
 * /payroll/periods/{id}/summary:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: Get pay period summary and daily totals (Admin only)
 *     description: Returns the period metadata, current run totals, per-guard totals, daily column totals, server-evaluated approval_checklist (matching approve/approve-and-lock refusal reasons), and confirms weekly_total_pence equals sum_of_daily_records_pence.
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
 *         description: Payroll period summary retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 period:
 *                   id: "pp-uuid-001"
 *                   start_date: "2026-12-07"
 *                   end_date: "2026-12-13"
 *                   status: "IN_REVIEW"
 *                 weekly_total_pence: 42900
 *                 sum_of_daily_records_pence: 42900
 *                 open_exception_count: 0
 *                 adjustments_count: 1
 *                 approval_checklist:
 *                   can_approve: true
 *                   has_current_run: true
 *                   blocking_exceptions_count: 0
 *                   open_queries_count: 0
 *                   block_approval_with_open_queries: false
 *                   data_changed_since_last_check: false
 *                   reasons: []
 *                 guards: []
 *                 daily_totals: []
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/periods/:id/summary', async (req: Request, res: Response) => {
  try {
    const summary = await payrollPhaseCService.getPeriodSummary(String(req.params.id));
    return sendSuccess(res, summary);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to fetch payroll period summary');
  }
});

/**
 * @openapi
 * /payroll/periods/{id}/employees/{userId}:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: Get day-by-day breakdown for one guard in a period (Admin only)
 *     description: Returns daily pay records, persisted payroll lines, exceptions, and adjustments for the specified guard within the period.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Guard period breakdown retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 period:
 *                   id: "pp-uuid-001"
 *                   start_date: "2026-11-30"
 *                   end_date: "2026-12-06"
 *                   status: "IN_REVIEW"
 *                 employee:
 *                   id: "guard-1"
 *                   name: "Ravi Patel"
 *                   email: "ravi@region.com"
 *                 weekly_total_pence: 42900
 *                 days: []
 *                 lines: []
 *                 exceptions: []
 *                 adjustments: []
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/periods/:id/employees/:userId', async (req: Request, res: Response) => {
  try {
    const breakdown = await payrollPhaseCService.getPeriodEmployeeBreakdown(
      String(req.params.id),
      String(req.params.userId)
    );
    return sendSuccess(res, breakdown);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to fetch guard period breakdown');
  }
});

/**
 * @openapi
 * /payroll/periods/{id}/runs:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: List calculation run history for a period (Admin only)
 *     description: Returns all calculation runs for the period ordered newest first, preserving full history.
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
 *         description: Period calculation runs retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 - id: "run-uuid-002"
 *                   period_id: "pp-uuid-001"
 *                   run_number: 2
 *                   is_current: true
 *                   input_hash: "abc123..."
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/periods/:id/runs', async (req: Request, res: Response) => {
  try {
    const runs = await payrollPhaseCService.listPeriodRuns(String(req.params.id));
    return sendSuccess(res, runs);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to list period runs');
  }
});

/**
 * @openapi
 * /payroll/periods/{id}/calculate:
 *   post:
 *     tags:
 *       - Payroll
 *     summary: Calculate a payroll period and save a new run (Admin only)
 *     description: Runs the Phase B calculation engine for the whole period, saves a new run (with rules_snapshot, input_hash, payroll_lines, payroll_exceptions), syncs daily pay records, marks any day that differed from its prior daily record, transitions OPEN -> IN_REVIEW, enforces request_id idempotency, and writes an audit log entry.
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
 *               - request_id
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-calc-period-20261206-001"
 *           example:
 *             request_id: "req-calc-period-20261206-001"
 *     responses:
 *       200:
 *         description: Period calculated and run saved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 run:
 *                   id: "run-uuid-001"
 *                   period_id: "pp-uuid-001"
 *                   run_number: 1
 *                   is_current: true
 *                   input_hash: "a1b2c3..."
 *                   totals:
 *                     guard_count: 1
 *                     day_count: 7
 *                     total_paid_minutes: 2170
 *                     total_gross_pence: 42900
 *                     exception_count: 0
 *                 period:
 *                   id: "pp-uuid-001"
 *                   status: "IN_REVIEW"
 *                 changed_dates: []
 *                 open_exception_count: 0
 *                 idempotent_replay: false
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       409:
 *         description: Period is locked or approved and cannot be recalculated
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *             example:
 *               error:
 *                 code: "PERIOD_LOCKED"
 *                 message: "Payroll period 2026-11-30 to 2026-12-06 is LOCKED and cannot be recalculated"
 *       422:
 *         description: Missing required source data (e.g. Leave planned_minutes)
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *             example:
 *               error:
 *                 code: "LEAVE_PLANNED_MINUTES_MISSING"
 *                 message: "Approved leave request does not contain planned_minutes from the Leave plugin."
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.post('/periods/:id/calculate', async (req: Request, res: Response) => {
  try {
    const parsed = calculatePeriodSchema.parse(req.body);
    const result = await payrollPhaseCService.calculatePeriod(
      String(req.params.id),
      toActor(req),
      parsed.request_id,
      req
    );
    return sendSuccess(res, result);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to calculate payroll period');
  }
});

/**
 * @openapi
 * /payroll/runs/{id}:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: Get a specific payroll calculation run with snapshot and lines (Admin only)
 *     description: Retrieves full details of a saved calculation run including its rules_snapshot, input_hash, changed_dates, and persisted payroll_lines.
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
 *         description: Payroll run retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 id: "run-uuid-001"
 *                 period_id: "pp-uuid-001"
 *                 run_number: 1
 *                 is_current: true
 *                 input_hash: "a1b2c3..."
 *                 rules_snapshot: {}
 *                 lines: []
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/runs/:id', async (req: Request, res: Response) => {
  try {
    const run = await payrollPhaseCService.getRunById(String(req.params.id));
    return sendSuccess(res, run);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to fetch payroll run');
  }
});

/**
 * @openapi
 * /payroll/daily:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: Get Daily Pay schedule, live earnings, and completed daily pay records for a date (Admin only)
 *     description: >
 *       Returns persisted `records` (for range/period lookups) and, for a single `date`, a complete `rows` table
 *       covering every guard with a shift, attendance, approved leave, or daily pay record on that date. Each row
 *       includes shift, clock-in/clock-out, hours, current/effective rate, amount, branch, and status
 *       (`LIVE`, `FINAL`, `PENDING_REVIEW`, `NOT_STARTED`, `ON_LEAVE`, `ABSENT`), plus KPI `summary` totals.
 *       Live figures are computed on the fly with the calculation engine and are never persisted.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: date
 *         schema:
 *           type: string
 *           example: "2026-12-10"
 *         description: Plain YYYY-MM-DD work date (defaults to yesterday if no date/range/period_id provided).
 *       - in: query
 *         name: from_date
 *         schema:
 *           type: string
 *       - in: query
 *         name: to_date
 *         schema:
 *           type: string
 *       - in: query
 *         name: user_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: period_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: client_id
 *         schema:
 *           type: string
 *         description: "Optional client filter (aliases: clientId, client)"
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *         description: "Optional branch filter (aliases: branchId, branch)"
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [LIVE, FINAL, PENDING_REVIEW, NOT_STARTED, ON_LEAVE, ABSENT]
 *         description: Optional row status filter
 *     responses:
 *       200:
 *         description: Daily pay overview and records retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 date: "2026-12-10"
 *                 currency: "GBP"
 *                 timezone: "Europe/London"
 *                 server_time: "2026-12-10T10:30:00.000Z"
 *                 update_mode: "HOURLY"
 *                 period_id: "pp-uuid-001"
 *                 period_status: "OPEN"
 *                 summary:
 *                   earned_today_pence: 16200
 *                   final_pence: 13800
 *                   live_pence: 2400
 *                   guards_earning_now: 1
 *                   waiting_for_clock_out: 0
 *                   completed_shifts: 1
 *                   pending_review: 0
 *                   not_started: 1
 *                   on_leave: 0
 *                   absent: 0
 *                   total_guards: 3
 *                 rows:
 *                   - row_key: "guard-1::att-live-1"
 *                     user_id: "guard-1"
 *                     user_name: "Ravi Patel"
 *                     work_date: "2026-12-10"
 *                     branch_id: "branch-1"
 *                     branch_name: "London HQ"
 *                     shift_name: "Day Security"
 *                     clock_in_at: "2026-12-10T08:00:00.000Z"
 *                     clock_out_at: null
 *                     time_on_duty_seconds: 9000
 *                     hours_minutes: 120
 *                     hours: 2
 *                     rate_pence: 1200
 *                     rate_kind: "normal"
 *                     amount_pence: 2400
 *                     status: "LIVE"
 *                     daily_pay_status: "IN_PROGRESS"
 *                     is_provisional: true
 *                     live_state: "EARNING"
 *                     next_update_at: "2026-12-10T11:00:00.000Z"
 *                     next_update_local_time: "11:00"
 *                 records:
 *                   - id: "pdp-uuid-001"
 *                     user_id: "guard-2"
 *                     work_date: "2026-12-10"
 *                     status: "PROVISIONAL"
 *                     total_paid_minutes: 690
 *                     total_gross_pence: 13800
 *                     differs_from_calculation: false
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/daily', async (req: Request, res: Response) => {
  try {
    const query = listDailyPayQuerySchema.parse(req.query);
    const result = await payrollLiveService.getDailyPayOverview(query);
    return sendSuccess(res, result);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to list daily pay records');
  }
});

/**
 * @openapi
 * /payroll/daily/generate:
 *   post:
 *     tags:
 *       - Payroll
 *     summary: Manually generate or regenerate daily pay for a date (Admin only)
 *     description: Runs the Phase B calculation engine for a single date (via ?date=YYYY-MM-DD or body.date) and upserts payroll_daily_pay records without duplicates. Refuses with 409 PERIOD_LOCKED if the date belongs to a locked or approved period.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: date
 *         schema:
 *           type: string
 *           example: "2026-12-03"
 *         description: Plain YYYY-MM-DD date to generate (defaults to yesterday in company time zone if omitted)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - request_id
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-daily-gen-20261203-001"
 *               date:
 *                 type: string
 *                 example: "2026-12-03"
 *               user_id:
 *                 type: string
 *           example:
 *             request_id: "req-daily-gen-20261203-001"
 *             date: "2026-12-03"
 *     responses:
 *       200:
 *         description: Daily pay generated successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 date: "2026-12-03"
 *                 period:
 *                   id: "pp-uuid-001"
 *                   start_date: "2026-11-30"
 *                   end_date: "2026-12-06"
 *                 records: []
 *                 idempotent_replay: false
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       409:
 *         description: Period covering the requested date is locked
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *             example:
 *               error:
 *                 code: "PERIOD_LOCKED"
 *                 message: "Cannot generate daily pay for 2026-12-03 because period is LOCKED"
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.post('/daily/generate', async (req: Request, res: Response) => {
  try {
    const mergedBody = {
      ...(req.body || {}),
      ...(req.query.date ? { date: String(req.query.date) } : {}),
    };
    const parsed = generateDailyPaySchema.parse(mergedBody);
    const settings = await payrollService.getSettings();
    const targetDate =
      parsed.date || addDaysPlainDate(getTodayInTimeZone(settings.timezone), -1);

    const actor = toActor(req);
    const result = await payrollPhaseCService.generateDailyPayForDate({
      date: targetDate,
      generatedBy: actor.id,
      generatedByName: actor.name,
      userId: parsed.user_id,
      requestId: parsed.request_id,
      actorForAudit: actor,
      req,
    });
    return sendSuccess(res, result);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to generate daily pay');
  }
});

/**
 * @openapi
 * /payroll/exceptions:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: List and filter payroll exceptions (Admin only)
 *     description: Filters payroll exceptions by status (open, resolved, ignored), type, guard (user_id), period_id, work_date, or blocking flag.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [open, resolved, ignored]
 *       - in: query
 *         name: type
 *         schema:
 *           type: string
 *       - in: query
 *         name: user_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: period_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: work_date
 *         schema:
 *           type: string
 *       - in: query
 *         name: blocking
 *         schema:
 *           type: string
 *           enum: ["true", "false"]
 *     responses:
 *       200:
 *         description: Payroll exceptions retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 - id: "ex-uuid-001"
 *                   period_id: "pp-uuid-001"
 *                   user_id: "guard-1"
 *                   work_date: "2026-12-03"
 *                   type: "missing_clock_out"
 *                   blocking: true
 *                   status: "open"
 *                   owner_id: null
 *                   resolution: null
 *                   resolution_note: null
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/exceptions', async (req: Request, res: Response) => {
  try {
    const query = listExceptionsQuerySchema.parse(req.query);
    const exceptions = await payrollPhaseCService.listExceptions(query);
    return sendSuccess(res, exceptions);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to list payroll exceptions');
  }
});

/**
 * @openapi
 * /payroll/exceptions/{id}:
 *   patch:
 *     tags:
 *       - Payroll
 *     summary: Assign or resolve a payroll exception (Admin only)
 *     description: Assigns an owner or resolves/ignores a payroll exception with a resolution note. For missing_clock_out / system_generated_clock_out, set_payable_time creates a TIME_CORRECTION adjustment and never edits the attendance record.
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
 *               - request_id
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-resolve-ex-001"
 *               action:
 *                 type: string
 *                 enum: [set_payable_time, mark_unpaid, confirm_unpaid, approve, approve_overtime, ignore, assign]
 *                 example: "set_payable_time"
 *               status:
 *                 type: string
 *                 enum: [open, resolved, ignored]
 *               owner_id:
 *                 type: string
 *                 nullable: true
 *               payable_start_at:
 *                 type: string
 *                 nullable: true
 *               payable_end_at:
 *                 type: string
 *                 nullable: true
 *                 example: "2026-12-03T20:00:00.000Z"
 *               resolution_note:
 *                 type: string
 *                 example: "Guard confirmed departure with site supervisor at 20:00"
 *               reason:
 *                 type: string
 *                 example: "Confirmed shift end time"
 *           example:
 *             request_id: "req-resolve-ex-001"
 *             action: "set_payable_time"
 *             payable_end_at: "2026-12-03T20:00:00.000Z"
 *             reason: "Supervisor verified guard finished at 20:00"
 *     responses:
 *       200:
 *         description: Exception updated / resolved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 exception:
 *                   id: "ex-uuid-001"
 *                   status: "resolved"
 *                   resolution: "set_payable_time"
 *                   adjustment_id: "adj-uuid-001"
 *                 adjustment:
 *                   id: "adj-uuid-001"
 *                   type: "TIME_CORRECTION"
 *                 idempotent_replay: false
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       409:
 *         description: Period is locked
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *             example:
 *               error:
 *                 code: "PERIOD_LOCKED"
 *                 message: "Cannot resolve exceptions in a LOCKED payroll period"
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.patch('/exceptions/:id', async (req: Request, res: Response) => {
  try {
    const parsed = resolveExceptionSchema.parse(req.body);
    const result = await payrollPhaseCService.resolveException(
      String(req.params.id),
      toActor(req),
      parsed,
      req
    );
    return sendSuccess(res, result);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to update payroll exception');
  }
});

/**
 * @openapi
 * /payroll/adjustments:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: List payroll adjustments (Admin only)
 *     description: Lists immutable payroll adjustments (including reversals linked via reverses_id) filtered by period_id, user_id, type, or work_date.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: period_id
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
 *           enum: [TIME_CORRECTION, BONUS, DEDUCTION, PREVIOUS_PERIOD_CORRECTION, ADVANCE_REPAYMENT]
 *       - in: query
 *         name: work_date
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Payroll adjustments retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 - id: "adj-uuid-001"
 *                   period_id: "pp-uuid-001"
 *                   user_id: "guard-1"
 *                   type: "BONUS"
 *                   amount_pence: 5000
 *                   reason: "Night cover callout bonus"
 *                   reverses_id: null
 *                   is_reversed: false
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/adjustments', async (req: Request, res: Response) => {
  try {
    const query = listAdjustmentsQuerySchema.parse(req.query);
    const adjustments = await payrollPhaseCService.listAdjustments(query);
    return sendSuccess(res, adjustments);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to list payroll adjustments');
  }
});

/**
 * @openapi
 * /payroll/adjustments:
 *   post:
 *     tags:
 *       - Payroll
 *     summary: Create an immutable payroll adjustment (Admin only)
 *     description: Creates a TIME_CORRECTION, BONUS, DEDUCTION, PREVIOUS_PERIOD_CORRECTION, or ADVANCE_REPAYMENT adjustment with a required reason and request_id. Adjustments for a LOCKED/APPROVED period are automatically routed into the next OPEN period.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - request_id
 *               - user_id
 *               - type
 *               - reason
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-adj-bonus-001"
 *               period_id:
 *                 type: string
 *               user_id:
 *                 type: string
 *                 example: "guard-1"
 *               work_date:
 *                 type: string
 *                 example: "2026-12-03"
 *               attendance_id:
 *                 type: string
 *                 nullable: true
 *               type:
 *                 type: string
 *                 enum: [TIME_CORRECTION, BONUS, DEDUCTION, PREVIOUS_PERIOD_CORRECTION, ADVANCE_REPAYMENT]
 *                 example: "BONUS"
 *               minutes:
 *                 type: integer
 *                 nullable: true
 *               amount_pence:
 *                 type: integer
 *                 nullable: true
 *                 example: 5000
 *               payable_start_at:
 *                 type: string
 *                 nullable: true
 *               payable_end_at:
 *                 type: string
 *                 nullable: true
 *               reason:
 *                 type: string
 *                 example: "Emergency callout bonus"
 *           example:
 *             request_id: "req-adj-bonus-001"
 *             user_id: "guard-1"
 *             work_date: "2026-12-03"
 *             type: "BONUS"
 *             amount_pence: 5000
 *             reason: "Emergency callout bonus"
 *     responses:
 *       201:
 *         description: Payroll adjustment created successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 id: "adj-uuid-001"
 *                 period_id: "pp-uuid-001"
 *                 original_period_id: null
 *                 routed_to_next_open_period: false
 *                 user_id: "guard-1"
 *                 type: "BONUS"
 *                 amount_pence: 5000
 *                 reason: "Emergency callout bonus"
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
payrollRouter.post('/adjustments', async (req: Request, res: Response) => {
  try {
    const parsed = createAdjustmentSchema.parse(req.body);
    const created = await payrollPhaseCService.createAdjustment(toActor(req), parsed, req);
    return sendSuccess(res, created, 201);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to create payroll adjustment');
  }
});

/**
 * @openapi
 * /payroll/adjustments/{id}/reverse:
 *   post:
 *     tags:
 *       - Payroll
 *     summary: Reverse a payroll adjustment with an opposite linked entry (Admin only)
 *     description: Adjustments can never be deleted. Creates a new opposite adjustment row with reverses_id pointing to the original adjustment. If the original adjustment's period is LOCKED, the reversal is placed in the next OPEN period.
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
 *               - request_id
 *               - reason
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-adj-rev-001"
 *               reason:
 *                 type: string
 *                 example: "Bonus applied to wrong guard"
 *           example:
 *             request_id: "req-adj-rev-001"
 *             reason: "Bonus applied to wrong guard"
 *     responses:
 *       201:
 *         description: Reversal adjustment created successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 id: "adj-uuid-002"
 *                 reverses_id: "adj-uuid-001"
 *                 amount_pence: -5000
 *                 reason: "Reversal of adj-uuid-001: Bonus applied to wrong guard"
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       409:
 *         description: Adjustment has already been reversed
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *             example:
 *               error:
 *                 code: "ADJUSTMENT_ALREADY_REVERSED"
 *                 message: "This payroll adjustment has already been reversed"
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.post('/adjustments/:id/reverse', async (req: Request, res: Response) => {
  try {
    const parsed = reverseAdjustmentSchema.parse(req.body);
    const reversal = await payrollPhaseCService.reverseAdjustment(
      String(req.params.id),
      toActor(req),
      parsed,
      req
    );
    return sendSuccess(res, reversal, 201);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to reverse payroll adjustment');
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// PHASE D ADMIN ROUTES: APPROVE, LOCK, UNLOCK, HISTORY & TICKET QUEUE
// ──────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /payroll/periods/{id}/approve:
 *   post:
 *     tags:
 *       - Payroll
 *     summary: Approve a calculated payroll period (Admin only)
 *     description: Freezes the current calculation run and transitions period and its daily records to APPROVED. Refuses with 409 APPROVAL_REFUSED (with full list of reasons) if no run exists, any blocking exception is open, source data changed since the current run, or open pay queries exist when block_approval_with_open_queries is enabled.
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
 *               - request_id
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-approve-20261206-001"
 *               reason:
 *                 type: string
 *                 example: "Verified all hours and rates for week 49"
 *           example:
 *             request_id: "req-approve-20261206-001"
 *             reason: "Verified all hours and rates for week 49"
 *     responses:
 *       200:
 *         description: Payroll period approved and daily records frozen
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 period:
 *                   id: "pp-uuid-001"
 *                   status: "APPROVED"
 *                   approved_by: "admin-1"
 *                 idempotent_replay: false
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       409:
 *         description: Approval refused (returns reasons list in error.details.reasons)
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *             example:
 *               error:
 *                 code: "APPROVAL_REFUSED"
 *                 message: "Cannot approve payroll period: 1 blocking exception(s) remain open"
 *                 details:
 *                   reasons:
 *                     - code: "OPEN_BLOCKING_EXCEPTIONS"
 *                       message: "1 blocking exception(s) remain open"
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.post('/periods/:id/approve', async (req: Request, res: Response) => {
  try {
    const parsed = approvePeriodSchema.parse(req.body);
    const result = await payrollPhaseDService.approvePeriod(
      String(req.params.id),
      toActor(req),
      parsed,
      req
    );
    return sendSuccess(res, result);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to approve payroll period');
  }
});

/**
 * @openapi
 * /payroll/periods/{id}/approve-and-lock:
 *   post:
 *     tags:
 *       - Payroll
 *     summary: Approve and lock a payroll period in one atomic transaction (Admin only)
 *     description: >
 *       Runs all approval readiness checks (current run exists, zero open blocking exceptions,
 *       source data unchanged since current run, and no open pay queries when blocking is enabled)
 *       and atomically freezes the period and its daily pay records (`LOCKED`) in a single database
 *       transaction so its frozen worked hours immediately appear in Billing. Refuses with `409 APPROVAL_REFUSED`
 *       and structured `details.reasons` if any check fails.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Payroll period ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - request_id
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-approve-lock-20261213-001"
 *               reason:
 *                 type: string
 *                 example: "Week checked and approved for payroll and client billing"
 *           example:
 *             request_id: "req-approve-lock-20261213-001"
 *             reason: "Week checked and approved for payroll and client billing"
 *     responses:
 *       200:
 *         description: Payroll period approved and frozen in one transaction
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 period:
 *                   id: "pp-uuid-001"
 *                   start_date: "2026-12-07"
 *                   end_date: "2026-12-13"
 *                   status: "LOCKED"
 *                   approved_by: "admin-1"
 *                   locked_by: "admin-1"
 *                 idempotent_replay: false
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       409:
 *         description: Approval refused (returns reasons list in error.details.reasons)
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *             example:
 *               error:
 *                 code: "APPROVAL_REFUSED"
 *                 message: "Cannot approve payroll period: 1 blocking exception(s) remain open"
 *                 details:
 *                   reasons:
 *                     - code: "OPEN_BLOCKING_EXCEPTIONS"
 *                       message: "1 blocking exception(s) remain open"
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.post('/periods/:id/approve-and-lock', async (req: Request, res: Response) => {
  try {
    const parsed = approvePeriodSchema.parse(req.body);
    const result = await payrollPhaseDService.approveAndLockPeriod(
      String(req.params.id),
      toActor(req),
      parsed,
      req
    );
    return sendSuccess(res, result);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to approve payroll period');
  }
});

/**
 * @openapi
 * /payroll/periods/{id}/lock:
 *   post:
 *     tags:
 *       - Payroll
 *     summary: Lock an approved payroll period (Admin only)
 *     description: Transitions an APPROVED period and its daily records to LOCKED. Nothing in a locked period can be recalculated, edited, or adjusted directly.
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
 *               - request_id
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-lock-20261206-001"
 *               reason:
 *                 type: string
 *                 example: "Sent to accountant / Sage export"
 *           example:
 *             request_id: "req-lock-20261206-001"
 *             reason: "Sent to accountant"
 *     responses:
 *       200:
 *         description: Payroll period locked
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 period:
 *                   id: "pp-uuid-001"
 *                   status: "LOCKED"
 *                 idempotent_replay: false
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
payrollRouter.post('/periods/:id/lock', async (req: Request, res: Response) => {
  try {
    const parsed = lockPeriodSchema.parse(req.body);
    const result = await payrollPhaseDService.lockPeriod(
      String(req.params.id),
      toActor(req),
      parsed,
      req
    );
    return sendSuccess(res, result);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to lock payroll period');
  }
});

/**
 * @openapi
 * /payroll/periods/{id}/unlock:
 *   post:
 *     tags:
 *       - Payroll
 *     summary: Unlock an approved or locked payroll period (Admin only, reason required)
 *     description: Unlocks an APPROVED or LOCKED period back to IN_REVIEW, restores daily records to PROVISIONAL, starts a new run revision while preserving the previous approved run in history, and logs who, when, and why.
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
 *               - request_id
 *               - reason
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-unlock-20261206-001"
 *               reason:
 *                 type: string
 *                 example: "Late attendance correction verified by site supervisor"
 *           example:
 *             request_id: "req-unlock-20261206-001"
 *             reason: "Late attendance correction verified by site supervisor"
 *     responses:
 *       200:
 *         description: Payroll period unlocked and new run revision started
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 period:
 *                   id: "pp-uuid-001"
 *                   status: "IN_REVIEW"
 *                 new_run_id: "run-uuid-002"
 *                 new_run_number: 2
 *                 idempotent_replay: false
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
payrollRouter.post('/periods/:id/unlock', async (req: Request, res: Response) => {
  try {
    const parsed = unlockPeriodSchema.parse(req.body);
    const result = await payrollPhaseDService.unlockPeriod(
      String(req.params.id),
      toActor(req),
      parsed,
      req
    );
    return sendSuccess(res, result);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to unlock payroll period');
  }
});

/**
 * @openapi
 * /payroll/periods/{id}/history:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: Get status transition and run history for a period (Admin only)
 *     description: Returns chronological status changes (approve, lock, unlock, calculate) with actor, timestamp, reason, and full calculation run history.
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
 *         description: Period history retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 period:
 *                   id: "pp-uuid-001"
 *                   status: "APPROVED"
 *                   data_changed_after_approval: false
 *                 history: []
 *                 runs: []
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/periods/:id/history', async (req: Request, res: Response) => {
  try {
    const history = await payrollPhaseDService.getPeriodHistory(String(req.params.id));
    return sendSuccess(res, history);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to fetch payroll period history');
  }
});

/**
 * @openapi
 * /payroll/periods/{id}/export:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: Export frozen approved or locked payroll period (Admin only)
 *     description: >
 *       Exports ONLY the frozen current calculation run for an APPROVED or LOCKED period as either an
 *       Excel workbook (.xlsx with Info, Summary, Daily detail, Adjustments, and Exceptions resolved sheets)
 *       or a UTF-8 BOM ZIP archive (.zip containing summary and daily-detail .csv files).
 *       Refuses OPEN and IN_REVIEW periods with 409 PERIOD_NOT_APPROVED, protects every text cell against
 *       spreadsheet formula injection, stores the exact artifact and SHA-256 checksum in payroll_exports,
 *       and writes an audit log entry.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: format
 *         required: false
 *         schema:
 *           type: string
 *           enum: [xlsx, csv]
 *           default: xlsx
 *       - in: query
 *         name: include_id_number
 *         required: false
 *         schema:
 *           type: boolean
 *           default: false
 *     responses:
 *       200:
 *         description: Export generated and downloaded successfully (XLSX workbook or CSV ZIP archive)
 *         headers:
 *           Content-Disposition:
 *             schema:
 *               type: string
 *               example: 'attachment; filename="payroll-2026-11-30-to-2026-12-06-run1-a1b2c3d4.xlsx"'
 *           X-Payroll-Export-Id:
 *             schema:
 *               type: string
 *           X-Payroll-Export-Checksum:
 *             schema:
 *               type: string
 *         content:
 *           application/vnd.openxmlformats-officedocument.spreadsheetml.sheet:
 *             schema:
 *               type: string
 *               format: binary
 *           application/zip:
 *             schema:
 *               type: string
 *               format: binary
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       409:
 *         description: Period is not APPROVED or LOCKED, or no current run exists
 *         content:
 *           application/json:
 *             example:
 *               error:
 *                 code: "PERIOD_NOT_APPROVED"
 *                 message: "Payroll export is only available for APPROVED or LOCKED periods. Approve the week first."
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/periods/:id/export', async (req: Request, res: Response) => {
  try {
    const query = exportPeriodQuerySchema.parse(req.query);
    const { exportRecord, buffer } = await payrollPhaseFService.exportPeriod(
      String(req.params.id),
      query,
      toActor(req),
      req
    );
    res.setHeader('Content-Type', exportRecord.mime_type);
    res.setHeader('Content-Disposition', `attachment; filename="${exportRecord.file_name}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('X-Payroll-Export-Id', exportRecord.id);
    res.setHeader('X-Payroll-Export-Checksum', exportRecord.checksum);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(buffer);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to export payroll period');
  }
});

/**
 * @openapi
 * /payroll/periods/{id}/exports:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: List previous saved exports for a payroll period (Admin only)
 *     description: Returns export history from payroll_exports with run number, format, checksum, and who/when exported.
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
 *         description: Saved exports listed successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 - id: "exp-uuid-001"
 *                   period_id: "pp-uuid-001"
 *                   run_id: "pr-uuid-001"
 *                   run_number: 1
 *                   format: "xlsx"
 *                   file_name: "payroll-2026-11-30-to-2026-12-06-run1-exp001.xlsx"
 *                   size_bytes: 12450
 *                   checksum: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
 *                   include_id_number: false
 *                   exported_by: "admin-1"
 *                   exported_by_name: "System Admin"
 *                   exported_at: "2026-12-09T14:00:00.000Z"
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/periods/:id/exports', async (req: Request, res: Response) => {
  try {
    const exportsList = await payrollPhaseFService.listPeriodExports(String(req.params.id));
    return sendSuccess(res, exportsList);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to list payroll exports');
  }
});

/**
 * @openapi
 * /payroll/exports/{exportId}/download:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: Re-download a previously generated payroll export file (Admin only)
 *     description: >
 *       Streams the exact saved export artifact stored in payroll_exports after verifying its SHA-256 checksum
 *       so repeated downloads match the original file byte-for-byte. Records an audit log entry.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: exportId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Saved export downloaded successfully
 *         content:
 *           application/vnd.openxmlformats-officedocument.spreadsheetml.sheet:
 *             schema:
 *               type: string
 *               format: binary
 *           application/zip:
 *             schema:
 *               type: string
 *               format: binary
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         description: Export record or saved file not found
 *         content:
 *           application/json:
 *             example:
 *               error:
 *                 code: "EXPORT_NOT_FOUND"
 *                 message: "Saved payroll export not found."
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/exports/:exportId/download', async (req: Request, res: Response) => {
  try {
    const { exportRecord, buffer } = await payrollPhaseFService.downloadSavedExport(
      String(req.params.exportId),
      toActor(req),
      req
    );
    res.setHeader('Content-Type', exportRecord.mime_type);
    res.setHeader('Content-Disposition', `attachment; filename="${exportRecord.file_name}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('X-Payroll-Export-Id', exportRecord.id);
    res.setHeader('X-Payroll-Export-Checksum', exportRecord.checksum);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(buffer);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to download saved payroll export');
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// PHASE G: BILLING RECONCILIATION (CONTRACTS, SUMMARY, EXPLANATIONS & EXPORTS)
// ──────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /payroll/billing/contracts:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: List active client billing contracts per branch (Admin only)
 *     description: Returns each branch's effective billing contract (weekday contracted minutes & client rate in pence) as of the target date, plus contract history count. Contains no guard pay or PII.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: clientId
 *         schema:
 *           type: string
 *       - in: query
 *         name: branchId
 *         schema:
 *           type: string
 *       - in: query
 *         name: as_of
 *         schema:
 *           type: string
 *           example: "2026-12-09"
 *     responses:
 *       200:
 *         description: Active billing contracts listed successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 as_of: "2026-12-09"
 *                 branches:
 *                   - branch_id: "branch-1"
 *                     branch_name: "North Gate"
 *                     client_id: "client-1"
 *                     client_name: "Metro Retail PLC"
 *                     active_contract:
 *                       id: "pcc-uuid-001"
 *                       client_rate_pence: 2200
 *                       mon_minutes: 720
 *                       effective_from: "2026-12-01"
 *                     history_count: 1
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/billing/contracts', async (req: Request, res: Response) => {
  try {
    const query = listBillingContractsQuerySchema.parse(req.query);
    const data = await payrollPhaseGService.listContracts(query);
    return sendSuccess(res, data);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to list billing contracts');
  }
});

/**
 * @openapi
 * /payroll/billing/contracts/{branchId}/history:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: Get append-only billing contract history for a branch (Admin only)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: branchId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Branch billing contract history retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 branch:
 *                   id: "branch-1"
 *                   name: "North Gate"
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
payrollRouter.get('/billing/contracts/:branchId/history', async (req: Request, res: Response) => {
  try {
    const data = await payrollPhaseGService.getBranchContractHistory(String(req.params.branchId));
    return sendSuccess(res, data);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to fetch branch contract history');
  }
});

/**
 * @openapi
 * /payroll/billing/contracts:
 *   post:
 *     tags:
 *       - Payroll
 *     summary: Create or change a branch client billing contract (Admin only)
 *     description: Appends an effective-dated contract row (weekday minutes Mon–Sun, client billing rate in pence, reason) without overwriting historical contracts. Requires request_id and writes audit_logs.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - request_id
 *               - branch_id
 *               - client_rate_pence
 *               - mon_minutes
 *               - tue_minutes
 *               - wed_minutes
 *               - thu_minutes
 *               - fri_minutes
 *               - sat_minutes
 *               - sun_minutes
 *               - effective_from
 *               - reason
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-contract-001"
 *               branch_id:
 *                 type: string
 *                 example: "branch-1"
 *               client_rate_pence:
 *                 type: integer
 *                 example: 2200
 *               currency:
 *                 type: string
 *                 example: "GBP"
 *               mon_minutes:
 *                 type: integer
 *                 example: 720
 *               tue_minutes:
 *                 type: integer
 *                 example: 720
 *               wed_minutes:
 *                 type: integer
 *                 example: 720
 *               thu_minutes:
 *                 type: integer
 *                 example: 720
 *               fri_minutes:
 *                 type: integer
 *                 example: 720
 *               sat_minutes:
 *                 type: integer
 *                 example: 480
 *               sun_minutes:
 *                 type: integer
 *                 example: 480
 *               effective_from:
 *                 type: string
 *                 example: "2026-12-01"
 *               reason:
 *                 type: string
 *                 example: "2026 annual SLA rate schedule"
 *     responses:
 *       201:
 *         description: Client billing contract created successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 idempotent_replay: false
 *                 contract:
 *                   id: "pcc-uuid-001"
 *                   branch_id: "branch-1"
 *                   client_rate_pence: 2200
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
payrollRouter.post('/billing/contracts', async (req: Request, res: Response) => {
  try {
    const parsed = createBillingContractSchema.parse(req.body);
    const result = await payrollPhaseGService.createOrChangeContract(parsed, toActor(req), req);
    return sendSuccess(res, result, result.idempotent_replay ? 200 : 201);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to save client billing contract');
  }
});

/**
 * @openapi
 * /payroll/billing/summary:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: Get client billing reconciliation summary by branch and day (Admin only)
 *     description: >
 *       Computes contracted vs frozen approved worked vs billable hours, shortfalls, extra not billed,
 *       waiting-for-week-approval hours (unapproved weeks are never billed and include period_id, period_start_date,
 *       and period_end_date to link directly to Pay Periods), half-up rounded billing amount in pence, and variance
 *       explanation status per branch and day using saved payroll runs. Reopening a week moves its hours back to
 *       PENDING_APPROVAL immediately. Contains zero guard names, guard pay rates, or personal guard data.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: clientId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: from
 *         required: false
 *         schema:
 *           type: string
 *           example: "2026-12-01"
 *       - in: query
 *         name: to
 *         required: false
 *         schema:
 *           type: string
 *           example: "2026-12-31"
 *       - in: query
 *         name: month
 *         required: false
 *         schema:
 *           type: string
 *           example: "2026-12"
 *     responses:
 *       200:
 *         description: Billing reconciliation summary computed cleanly
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 client:
 *                   id: "client-1"
 *                   name: "Metro Retail PLC"
 *                 from: "2026-12-01"
 *                 to: "2026-12-31"
 *                 totals:
 *                   contracted_minutes: 14400
 *                   worked_minutes: 13800
 *                   billable_minutes: 13800
 *                   shortfall_minutes: 600
 *                   extra_not_billed_minutes: 0
 *                   pending_approval_minutes: 0
 *                   amount_pence: 506000
 *                 branches: []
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
payrollRouter.get('/billing/summary', async (req: Request, res: Response) => {
  try {
    const query = billingSummaryQuerySchema.parse(req.query);
    const data = await payrollPhaseGService.getBillingSummary(query);
    return sendSuccess(res, data);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to load billing summary');
  }
});

/**
 * @openapi
 * /payroll/billing/days/{branchId}/{date}/explanation:
 *   post:
 *     tags:
 *       - Payroll
 *     summary: Save or update a shortfall variance explanation for a branch/day (Admin only)
 *     description: >
 *       Records a shortfall explanation (guard_absent, late_arrival, no_cover, client_cancelled, other) + note with immutable history.
 *       Explanations cannot be deleted; if the underlying payroll week later changes after unlock/recalculation, needs_recheck flips to true.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: branchId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: date
 *         required: true
 *         schema:
 *           type: string
 *           example: "2026-12-02"
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [request_id, category, note]
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-exp-001"
 *               category:
 *                 type: string
 *                 enum: [guard_absent, late_arrival, no_cover, client_cancelled, other]
 *               note:
 *                 type: string
 *                 example: "Client stood down final 2 hours early due to stocktake completion."
 *           example:
 *             request_id: "req-exp-001"
 *             category: "client_cancelled"
 *             note: "Client stood down final 2 hours early due to stocktake completion."
 *     responses:
 *       200:
 *         description: Variance explanation saved cleanly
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
payrollRouter.post(
  '/billing/days/:branchId/:date/explanation',
  async (req: Request, res: Response) => {
    try {
      const workDate = String(req.params.date);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate)) {
        return sendError(res, 'VALIDATION_ERROR', 'date must be YYYY-MM-DD', 400);
      }
      const parsed = billingExplanationSchema.parse(req.body);
      const result = await payrollPhaseGService.saveDayExplanation(
        String(req.params.branchId),
        workDate,
        parsed,
        toActor(req),
        req
      );
      return sendSuccess(res, result);
    } catch (err: any) {
      return handleRouteError(res, err, 'Failed to save billing shortfall explanation');
    }
  }
);

/**
 * @openapi
 * /payroll/billing/days/{branchId}/{date}/extra-hours:
 *   post:
 *     tags:
 *       - Payroll
 *     summary: Mark extra worked hours as client-requested/billable for a branch/day (Admin only)
 *     description: Allows extra worked minutes above contracted minutes to be marked client-requested with an audit note and immutable history.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: branchId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: date
 *         required: true
 *         schema:
 *           type: string
 *           example: "2026-12-03"
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [request_id, extra_minutes, note]
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-extra-001"
 *               extra_minutes:
 *                 type: integer
 *                 example: 60
 *               note:
 *                 type: string
 *                 example: "Requested by duty manager via email #419."
 *           example:
 *             request_id: "req-extra-001"
 *             extra_minutes: 60
 *             note: "Requested by duty manager via email #419."
 *     responses:
 *       200:
 *         description: Client-requested extra hours updated cleanly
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
payrollRouter.post(
  '/billing/days/:branchId/:date/extra-hours',
  async (req: Request, res: Response) => {
    try {
      const workDate = String(req.params.date);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate)) {
        return sendError(res, 'VALIDATION_ERROR', 'date must be YYYY-MM-DD', 400);
      }
      const parsed = billingExtraHoursSchema.parse(req.body);
      const result = await payrollPhaseGService.markExtraHoursRequested(
        String(req.params.branchId),
        workDate,
        parsed,
        toActor(req),
        req
      );
      return sendSuccess(res, result);
    } catch (err: any) {
      return handleRouteError(res, err, 'Failed to mark client-requested extra hours');
    }
  }
);

/**
 * @openapi
 * /payroll/billing/export:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: Export monthly client billing summary (XLSX or PDF, Admin only)
 *     description: >
 *       Exports the monthly billing reconciliation labelled "Billing summary, not an invoice" using exact integer pence and half-up rounding,
 *       with formula-injection neutralization and zero guard personal/pay data. Saves the artifact to payroll_exports and logs BILLING_EXPORT.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: clientId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: month
 *         required: true
 *         schema:
 *           type: string
 *           example: "2026-12"
 *       - in: query
 *         name: format
 *         required: false
 *         schema:
 *           type: string
 *           enum: [xlsx, pdf]
 *           default: xlsx
 *     responses:
 *       200:
 *         description: Monthly billing export downloaded successfully
 *         content:
 *           application/vnd.openxmlformats-officedocument.spreadsheetml.sheet:
 *             schema:
 *               type: string
 *               format: binary
 *           application/pdf:
 *             schema:
 *               type: string
 *               format: binary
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
payrollRouter.get('/billing/export', async (req: Request, res: Response) => {
  try {
    const query = billingExportQuerySchema.parse(req.query);
    const { exportRecord, buffer } = await payrollPhaseGService.exportBilling(
      query,
      toActor(req),
      req
    );
    res.setHeader('Content-Type', exportRecord.mime_type);
    res.setHeader('Content-Disposition', `attachment; filename="${exportRecord.file_name}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('X-Payroll-Export-Id', exportRecord.id);
    res.setHeader('X-Payroll-Export-Checksum', exportRecord.checksum);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(buffer);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to export monthly billing summary');
  }
});

/**
 * @openapi
 * /payroll/billing/exports:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: List previous saved billing exports (Admin only)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: clientId
 *         schema:
 *           type: string
 *       - in: query
 *         name: month
 *         schema:
 *           type: string
 *           example: "2026-12"
 *     responses:
 *       200:
 *         description: Saved billing exports retrieved cleanly
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data: []
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/billing/exports', async (req: Request, res: Response) => {
  try {
    const query = listBillingExportsQuerySchema.parse(req.query);
    const data = await payrollPhaseGService.listBillingExports(query);
    return sendSuccess(res, data);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to list billing exports');
  }
});

/**
 * @openapi
 * /payroll/tickets/summary:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: Get open pay query counts per period and in total (Admin only)
 *     description: Returns open query totals for Dashboard and Pay Period badges.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Pay query summary retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 total_open_count: 2
 *                 by_status:
 *                   OPEN: 1
 *                   IN_REVIEW: 1
 *                   ANSWERED: 0
 *                   RESOLVED: 3
 *                   REOPENED: 0
 *                 by_period:
 *                   - period_id: "pp-uuid-001"
 *                     start_date: "2026-11-30"
 *                     end_date: "2026-12-06"
 *                     open_count: 2
 *                     total_count: 5
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/tickets/summary', async (_req: Request, res: Response) => {
  try {
    const summary = await payrollPhaseDService.getAdminTicketsSummary();
    return sendSuccess(res, summary);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to fetch pay query summary');
  }
});

/**
 * @openapi
 * /payroll/tickets:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: List and filter pay queries (Admin only)
 *     description: Filters pay queries by status, category, guard (user_id), period_id, owner_id, age_days, or keyword search.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [OPEN, IN_REVIEW, ANSWERED, RESOLVED, REOPENED]
 *       - in: query
 *         name: category
 *         schema:
 *           type: string
 *           enum: [missing_hours, wrong_rate, overtime_not_paid, leave_pay, deduction, other]
 *       - in: query
 *         name: user_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: period_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: owner_id
 *         schema:
 *           type: string
 *       - in: query
 *         name: age_days
 *         schema:
 *           type: integer
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Pay queries retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 - id: "pq-uuid-001"
 *                   ticket_number: "PQ-20261203-A1B2C3"
 *                   user_id: "guard-1"
 *                   category: "missing_hours"
 *                   status: "OPEN"
 *                   age_days: 0
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/tickets', async (req: Request, res: Response) => {
  try {
    const query = adminListTicketsQuerySchema.parse(req.query);
    const tickets = await payrollPhaseDService.listAdminTickets(query);
    return sendSuccess(res, tickets);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to list pay queries');
  }
});

/**
 * @openapi
 * /payroll/tickets/{id}:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: Get full pay query details with thread and daily calculation (Admin only)
 *     description: Returns the pay query ticket, immutable message thread, the guard's daily calculation breakdown, and any linked adjustment.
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
 *         description: Pay query detail retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 ticket:
 *                   id: "pq-uuid-001"
 *                   ticket_number: "PQ-20261203-A1B2C3"
 *                   status: "OPEN"
 *                 messages: []
 *                 daily_calculation:
 *                   date: "2026-12-03"
 *                   records: []
 *                 linked_adjustment: null
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/tickets/:id', async (req: Request, res: Response) => {
  try {
    const detail = await payrollPhaseDService.getAdminTicketDetail(String(req.params.id));
    return sendSuccess(res, detail);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to fetch pay query detail');
  }
});

/**
 * @openapi
 * /payroll/tickets/{id}:
 *   patch:
 *     tags:
 *       - Payroll
 *     summary: Assign owner or update status of a pay query (Admin only)
 *     description: Updates owner_id or status (OPEN, IN_REVIEW, ANSWERED, REOPENED) and records an audit log entry.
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
 *               - request_id
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-ticket-assign-001"
 *               owner_id:
 *                 type: string
 *                 nullable: true
 *                 example: "admin-1"
 *               status:
 *                 type: string
 *                 enum: [OPEN, IN_REVIEW, ANSWERED, REOPENED]
 *                 example: "IN_REVIEW"
 *           example:
 *             request_id: "req-ticket-assign-001"
 *             owner_id: "admin-1"
 *             status: "IN_REVIEW"
 *     responses:
 *       200:
 *         description: Pay query updated successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 ticket:
 *                   id: "pq-uuid-001"
 *                   status: "IN_REVIEW"
 *                   owner_id: "admin-1"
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
payrollRouter.patch('/tickets/:id', async (req: Request, res: Response) => {
  try {
    const parsed = adminUpdateTicketSchema.parse(req.body);
    const result = await payrollPhaseDService.updateAdminTicket(
      toActor(req),
      String(req.params.id),
      parsed,
      req
    );
    return sendSuccess(res, result);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to update pay query');
  }
});

/**
 * @openapi
 * /payroll/tickets/{id}/messages:
 *   post:
 *     tags:
 *       - Payroll
 *     summary: Post an admin reply to a pay query (Admin only)
 *     description: Appends an immutable admin reply message (with up to 3 optional JPG/PNG/PDF attachments, 5 MB each), transitions status to ANSWERED, and sends a notification to the guard.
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
 *               - request_id
 *               - message
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-ticket-admin-msg-001"
 *               message:
 *                 type: string
 *                 example: "We are checking your clock-out time with the branch supervisor."
 *           example:
 *             request_id: "req-ticket-admin-msg-001"
 *             message: "We are checking your clock-out time with the branch supervisor."
 *     responses:
 *       201:
 *         description: Reply posted and guard notified
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 ticket:
 *                   id: "pq-uuid-001"
 *                   status: "ANSWERED"
 *                 message:
 *                   id: "ptm-uuid-002"
 *                   author_role: "admin"
 *                   body: "We are checking your clock-out time with the branch supervisor."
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
payrollRouter.post('/tickets/:id/messages', handleTicketUpload, async (req: Request, res: Response) => {
  try {
    const parsed = addTicketMessageSchema.parse(req.body);
    const files = req.files as Express.Multer.File[] | undefined;
    const result = await payrollPhaseDService.addAdminTicketMessage(
      toActor(req),
      String(req.params.id),
      parsed,
      files,
      req
    );
    return sendSuccess(res, result, 201);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to post admin reply');
  }
});

/**
 * @openapi
 * /payroll/tickets/{id}/resolve:
 *   post:
 *     tags:
 *       - Payroll
 *     summary: Resolve a pay query (Admin only)
 *     description: Resolves a pay query with an outcome (NO_CHANGE, ADJUSTMENT_CREATED, ATTENDANCE_CORRECTED, OTHER) and a guard-readable note. If pay changes, must link an adjustment (or create one inline; if the week is locked, the adjustment is automatically routed into the next open period and the guard note states so). Sends a notification to the guard.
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
 *               - request_id
 *               - outcome
 *               - note
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-ticket-resolve-001"
 *               outcome:
 *                 type: string
 *                 enum: [NO_CHANGE, ADJUSTMENT_CREATED, ATTENDANCE_CORRECTED, OTHER]
 *                 example: "ADJUSTMENT_CREATED"
 *               note:
 *                 type: string
 *                 example: "Added 60 minutes missed overtime adjustment."
 *               linked_adjustment_id:
 *                 type: string
 *                 nullable: true
 *               create_adjustment:
 *                 type: object
 *                 nullable: true
 *           example:
 *             request_id: "req-ticket-resolve-001"
 *             outcome: "ADJUSTMENT_CREATED"
 *             note: "Added £18.00 missed overtime adjustment."
 *             create_adjustment:
 *               type: "BONUS"
 *               amount_pence: 1800
 *               reason: "Missed 1 hour overtime from pay query"
 *     responses:
 *       200:
 *         description: Pay query resolved and guard notified
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 ticket:
 *                   id: "pq-uuid-001"
 *                   status: "RESOLVED"
 *                   resolution_outcome: "ADJUSTMENT_CREATED"
 *                   linked_adjustment_id: "adj-uuid-001"
 *                 linked_adjustment:
 *                   id: "adj-uuid-001"
 *                 idempotent_replay: false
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
payrollRouter.post('/tickets/:id/resolve', async (req: Request, res: Response) => {
  try {
    const parsed = adminResolveTicketSchema.parse(req.body);
    const result = await payrollPhaseDService.resolveAdminTicket(
      toActor(req),
      String(req.params.id),
      parsed,
      req
    );
    return sendSuccess(res, result);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to resolve pay query');
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// PHASE D GUARD SELF-SERVICE ROUTES (/payroll/me/* — OWN DATA ONLY)
// ──────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /payroll/me/days:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: View own daily pay records (Guard own-data only)
 *     description: Returns the authenticated guard's daily pay records with status chip (PROVISIONAL, APPROVED, LOCKED, PENDING_REVIEW, IN_PROGRESS), lines, minutes, amount_pence (null when PENDING_REVIEW), and plain-words explanation. Returns 403 if requesting another guard's user_id.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: from
 *         schema:
 *           type: string
 *           example: "2026-11-30"
 *       - in: query
 *         name: to
 *         schema:
 *           type: string
 *           example: "2026-12-06"
 *     responses:
 *       200:
 *         description: Guard daily pay retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 from: "2026-11-30"
 *                 to: "2026-12-06"
 *                 currency: "GBP"
 *                 current_rate:
 *                   hourly_rate_pence: 1200
 *                   overtime_rate_pence: 1800
 *                   overtime_type: "fixed"
 *                   overtime_multiplier: null
 *                   has_rate: true
 *                 days:
 *                   - work_date: "2026-11-30"
 *                     status: "PROVISIONAL"
 *                     status_chip: "PROVISIONAL"
 *                     total_paid_minutes: 740
 *                     amount_pence: 15300
 *                     explanation: []
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
guardPayrollRouter.get('/days', async (req: Request, res: Response) => {
  try {
    const query = guardDaysQuerySchema.parse(req.query);
    const result = await payrollPhaseDService.getGuardDays(toActor(req), query, req);
    return sendSuccess(res, result);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to fetch guard daily pay');
  }
});

/**
 * @openapi
 * /payroll/me/periods:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: List own weekly pay periods (Guard own-data only)
 *     description: Returns the authenticated guard's pay periods (Monday to Sunday) with daily amounts, status chips, and weekly totals. Returns 403 if requesting another guard's user_id.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *           default: 0
 *     responses:
 *       200:
 *         description: Guard pay periods retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 periods:
 *                   - period_id: "pp-uuid-001"
 *                     start_date: "2026-11-30"
 *                     end_date: "2026-12-06"
 *                     status_chip: "APPROVED"
 *                     weekly_total_pence: 42900
 *                     daily_amounts: []
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
guardPayrollRouter.get('/periods', async (req: Request, res: Response) => {
  try {
    const query = guardPeriodsQuerySchema.parse(req.query);
    const result = await payrollPhaseDService.getGuardPeriods(toActor(req), query, req);
    return sendSuccess(res, result);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to fetch guard pay periods');
  }
});

/**
 * @openapi
 * /payroll/me/periods/{id}:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: View own detailed weekly pay period (Guard own-data only)
 *     description: Returns the authenticated guard's day-by-day Monday to Sunday breakdown, daily chips, explanations, weekly total, and own pay queries for the period.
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
 *         description: Guard period detail retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 period:
 *                   id: "pp-uuid-001"
 *                   start_date: "2026-11-30"
 *                   end_date: "2026-12-06"
 *                   status_chip: "PROVISIONAL"
 *                 weekly_total_pence: 42900
 *                 days: []
 *                 tickets: []
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
guardPayrollRouter.get('/periods/:id', async (req: Request, res: Response) => {
  try {
    const result = await payrollPhaseDService.getGuardPeriodDetail(
      toActor(req),
      String(req.params.id),
      req.query.user_id ? String(req.query.user_id) : undefined,
      req
    );
    return sendSuccess(res, result);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to fetch guard period detail');
  }
});

/**
 * @openapi
 * /payroll/me/tickets:
 *   post:
 *     tags:
 *       - Payroll
 *     summary: Raise a pay query ticket (Guard own-data only)
 *     description: Raises a pay query about the guard's own pay day or week (supports JSON or multipart/form-data with up to 3 JPG/PNG/PDF attachments, 5 MB each). Raises an alert in the Admin Alerts Queue and records an audit log entry.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - request_id
 *               - category
 *               - message
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-guard-ticket-001"
 *               category:
 *                 type: string
 *                 enum: [missing_hours, wrong_rate, overtime_not_paid, leave_pay, deduction, other]
 *                 example: "overtime_not_paid"
 *               work_date:
 *                 type: string
 *                 example: "2026-12-03"
 *               period_id:
 *                 type: string
 *               subject:
 *                 type: string
 *               message:
 *                 type: string
 *                 example: "I worked 1 hour extra on Thursday night that is missing."
 *           example:
 *             request_id: "req-guard-ticket-001"
 *             category: "overtime_not_paid"
 *             work_date: "2026-12-03"
 *             message: "I worked 1 hour extra on Thursday night that is missing."
 *     responses:
 *       201:
 *         description: Pay query created successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 ticket:
 *                   id: "pq-uuid-001"
 *                   ticket_number: "PQ-20261203-A1B2C3"
 *                   status: "OPEN"
 *                 messages: []
 *                 idempotent_replay: false
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
guardPayrollRouter.post('/tickets', handleTicketUpload, async (req: Request, res: Response) => {
  try {
    const parsed = createTicketSchema.parse(req.body);
    const files = req.files as Express.Multer.File[] | undefined;
    const result = await payrollPhaseDService.createGuardTicket(
      toActor(req),
      parsed,
      files,
      req
    );
    return sendSuccess(res, result, 201);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to create pay query');
  }
});

/**
 * @openapi
 * /payroll/me/tickets:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: List own pay queries (Guard own-data only)
 *     description: Returns pay query tickets raised by the authenticated guard. Returns 403 if requesting another user's tickets.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [OPEN, IN_REVIEW, ANSWERED, RESOLVED, REOPENED]
 *       - in: query
 *         name: category
 *         schema:
 *           type: string
 *       - in: query
 *         name: period_id
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Guard pay queries retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 - id: "pq-uuid-001"
 *                   ticket_number: "PQ-20261203-A1B2C3"
 *                   status: "OPEN"
 *                   category: "overtime_not_paid"
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
guardPayrollRouter.get('/tickets', async (req: Request, res: Response) => {
  try {
    const query = guardListTicketsQuerySchema.parse(req.query);
    const tickets = await payrollPhaseDService.listGuardTickets(toActor(req), query);
    return sendSuccess(res, tickets);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to list guard pay queries');
  }
});

/**
 * @openapi
 * /payroll/me/tickets/{id}:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: View own pay query thread (Guard own-data only)
 *     description: Returns the ticket and its immutable message thread for the authenticated guard. Returns 403 if the ticket belongs to another guard.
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
 *         description: Guard pay query thread retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 ticket:
 *                   id: "pq-uuid-001"
 *                   status: "ANSWERED"
 *                 messages: []
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
guardPayrollRouter.get('/tickets/:id', async (req: Request, res: Response) => {
  try {
    const result = await payrollPhaseDService.getGuardTicketDetail(
      toActor(req),
      String(req.params.id)
    );
    return sendSuccess(res, result);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to fetch guard pay query');
  }
});

/**
 * @openapi
 * /payroll/me/tickets/{id}/messages:
 *   post:
 *     tags:
 *       - Payroll
 *     summary: Reply to own pay query (Guard own-data only)
 *     description: Appends an immutable guard message (with up to 3 optional JPG/PNG/PDF attachments, 5 MB each) to their own unresolved pay query.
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
 *               - request_id
 *               - message
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-guard-msg-001"
 *               message:
 *                 type: string
 *                 example: "Here is the signed handover sheet."
 *           example:
 *             request_id: "req-guard-msg-001"
 *             message: "Here is the signed handover sheet."
 *     responses:
 *       201:
 *         description: Guard message appended to thread
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 ticket:
 *                   id: "pq-uuid-001"
 *                   status: "IN_REVIEW"
 *                 message:
 *                   id: "ptm-uuid-003"
 *                   author_role: "guard"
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
guardPayrollRouter.post(
  '/tickets/:id/messages',
  handleTicketUpload,
  async (req: Request, res: Response) => {
    try {
      const parsed = addTicketMessageSchema.parse(req.body);
      const files = req.files as Express.Multer.File[] | undefined;
      const result = await payrollPhaseDService.addGuardTicketMessage(
        toActor(req),
        String(req.params.id),
        parsed,
        files,
        req
      );
      return sendSuccess(res, result, 201);
    } catch (err: any) {
      return handleRouteError(res, err, 'Failed to post pay query message');
    }
  }
);

/**
 * @openapi
 * /payroll/me/tickets/{id}/reopen:
 *   post:
 *     tags:
 *       - Payroll
 *     summary: Reopen a resolved pay query within the reopen window (Guard own-data only)
 *     description: Reopens the guard's own RESOLVED ticket if within settings.query_reopen_days (default 7 days). Rejects with 409 REOPEN_WINDOW_EXPIRED if past the window.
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
 *               - request_id
 *             properties:
 *               request_id:
 *                 type: string
 *                 example: "req-guard-reopen-001"
 *               reason:
 *                 type: string
 *                 example: "The overtime rate applied is still incorrect."
 *               message:
 *                 type: string
 *           example:
 *             request_id: "req-guard-reopen-001"
 *             reason: "The overtime rate applied is still incorrect."
 *     responses:
 *       200:
 *         description: Pay query reopened
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 ticket:
 *                   id: "pq-uuid-001"
 *                   status: "REOPENED"
 *                   reopen_count: 1
 *                 messages: []
 *                 idempotent_replay: false
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       409:
 *         description: Reopen window expired or ticket is not resolved
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *             example:
 *               error:
 *                 code: "REOPEN_WINDOW_EXPIRED"
 *                 message: "This pay query was resolved more than 7 day(s) ago and can no longer be reopened."
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
guardPayrollRouter.post('/tickets/:id/reopen', async (req: Request, res: Response) => {
  try {
    const parsed = reopenTicketSchema.parse(req.body);
    const result = await payrollPhaseDService.reopenGuardTicket(
      toActor(req),
      String(req.params.id),
      parsed,
      req
    );
    return sendSuccess(res, result);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to reopen pay query');
  }
});

// ════════════════════════════════════════════════════════════════════════════
// LIVE SALARY TRACKING & REAL-TIME SYNC (ADMIN + GUARD SELF-SERVICE)
// ════════════════════════════════════════════════════════════════════════════

/**
 * @openapi
 * /payroll/live:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: Get live payroll snapshot for guards on duty and total earned so far today (Admin only)
 *     description: >
 *       Computes live earnings for every currently clocked-in guard by running the Payroll calculation engine
 *       with a temporary clock-out at the effective "as of" time (governed by `settings.live_update_mode`:
 *       `HOURLY` or `EVERY_MINUTE`). Live amounts are computed on the fly, never persisted, and never part of a run,
 *       approval, export, or billing. Supports optional `client_id` and `branch_id` filters and caches responses
 *       for up to 15 seconds (automatically invalidated on rate, settings, or attendance updates).
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: client_id
 *         schema:
 *           type: string
 *         description: "Filter live and completed today totals to a specific client (aliases: clientId, client)"
 *       - in: query
 *         name: branch_id
 *         schema:
 *           type: string
 *         description: "Filter live and completed today totals to a specific branch (aliases: branchId, branch)"
 *     responses:
 *       200:
 *         description: Live payroll snapshot retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 currency: "GBP"
 *                 timezone: "Europe/London"
 *                 today: "2026-12-10"
 *                 server_time: "2026-12-10T10:30:00.000Z"
 *                 update_mode: "HOURLY"
 *                 cached: false
 *                 cache_ttl_seconds: 15
 *                 filters:
 *                   client_id: null
 *                   branch_id: null
 *                 total_earned_today_pence: 16000
 *                 guards_earning_now_count: 2
 *                 rows:
 *                   - attendance_id: "att-live-1"
 *                     work_date: "2026-12-10"
 *                     guard:
 *                       id: "guard-1"
 *                       name: "Ravi Patel"
 *                       email: "ravi@region.com"
 *                       photo_url: null
 *                     client:
 *                       id: "client-1"
 *                       name: "Acme Retail"
 *                     branch:
 *                       id: "branch-1"
 *                       name: "London HQ"
 *                       timezone: "Europe/London"
 *                     shift:
 *                       id: "shift-1"
 *                       name: "Day Security"
 *                       start_time: "08:00"
 *                       end_time: "16:00"
 *                       lunch_deduction_minutes: 0
 *                       overtime_enabled: true
 *                       overtime_limit_hours: 2
 *                     clock_in_at: "2026-12-10T08:00:00.000Z"
 *                     time_on_duty_seconds: 9000
 *                     current_rate_pence: 1200
 *                     current_rate_kind: "normal"
 *                     hourly_rate_pence: 1200
 *                     overtime_rate_pence: 1800
 *                     earned_so_far_pence: 2400
 *                     next_update_at: "2026-12-10T11:00:00.000Z"
 *                     next_update_local_time: "11:00"
 *                     state: "EARNING"
 *                 active_shifts: []
 *                 today_completed: []
 *                 recent_rates: []
 *                 summary:
 *                   total_earned_today_pence: 16000
 *                   guards_earning_now_count: 2
 *                   waiting_for_clock_out_count: 0
 *                   active_guards_count: 2
 *                   total_live_gross_pence: 6400
 *                   missing_rate_active_count: 0
 *                   completed_today_count: 1
 *                   total_completed_today_pence: 9600
 *                   assigned_rates_count: 5
 *       400:
 *         $ref: '#/components/responses/BadRequest'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/live', async (req: Request, res: Response) => {
  try {
    const query = livePayrollQuerySchema.parse(req.query);
    const data = await payrollLiveService.getAdminLivePayroll(query);
    return sendSuccess(res, data);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to load live payroll snapshot');
  }
});

/**
 * @openapi
 * /payroll/events/stream:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: Subscribe to real-time payroll updates via Server-Sent Events (Admin only)
 *     description: >
 *       Streams real-time SSE events (`rate_updated`, `attendance_changed`, `daily_pay_generated`, `period_updated`)
 *       whenever rate cards change, guards check in/out or toggle breaks, or daily payroll is automatically generated.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: SSE event stream established
 *         content:
 *           text/event-stream:
 *             schema:
 *               type: string
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
payrollRouter.get('/events/stream', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ timestamp: new Date().toISOString() })}\n\n`);

  const unsub = subscribePayrollEvents((evt) => {
    res.write(`event: payroll\ndata: ${JSON.stringify(evt)}\n\n`);
  });

  const keepAlive = setInterval(() => {
    res.write(`: heartbeat ${Date.now()}\n\n`);
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    unsub();
  });
});

/**
 * @openapi
 * /payroll/me/live:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: Get logged-in guard's assigned hourly rate, live shift earnings, and today's completed daily payroll
 *     description: >
 *       Strictly scoped to the authenticated employee. Returns the employee's active hourly pay rate from Payroll Rate Cards,
 *       real-time accruing salary while clocked in, and automatically generated daily payroll once the shift completes.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Guard live payroll data retrieved successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 currency: "GBP"
 *                 timezone: "Europe/London"
 *                 today: "2026-12-10"
 *                 server_time: "2026-12-10T10:30:00.000Z"
 *                 update_mode: "HOURLY"
 *                 current_rate:
 *                   hourly_rate_pence: 1550
 *                   hourly_rate_source: "employee_rate"
 *                   overtime_type: "multiplier"
 *                   overtime_rate_pence: 2325
 *                   overtime_multiplier: 1.5
 *                   effective_from: "2026-12-01"
 *                   effective_from_time: null
 *                   has_rate: true
 *                 active_shift: null
 *                 today_completed: null
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
guardPayrollRouter.get('/live', async (req: Request, res: Response) => {
  try {
    const data = await payrollLiveService.getGuardLivePayroll(toActor(req));
    return sendSuccess(res, data);
  } catch (err: any) {
    return handleRouteError(res, err, 'Failed to load live pay details');
  }
});

/**
 * @openapi
 * /payroll/me/events/stream:
 *   get:
 *     tags:
 *       - Payroll
 *     summary: Subscribe to logged-in guard's real-time payroll updates via SSE
 *     description: >
 *       Streams real-time SSE events scoped strictly to the authenticated guard when their rate card is updated,
 *       their shift attendance changes, or their completed daily payroll is generated.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Guard SSE event stream established
 *         content:
 *           text/event-stream:
 *             schema:
 *               type: string
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         $ref: '#/components/responses/Forbidden'
 *       500:
 *         $ref: '#/components/responses/InternalServerError'
 */
guardPayrollRouter.get('/events/stream', (req: Request, res: Response) => {
  const selfUserId = req.user!.id;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ timestamp: new Date().toISOString() })}\n\n`);

  const unsub = subscribePayrollEvents((evt) => {
    if (!evt.user_id || evt.user_id === selfUserId) {
      res.write(`event: payroll\ndata: ${JSON.stringify(evt)}\n\n`);
    }
  });

  const keepAlive = setInterval(() => {
    res.write(`: heartbeat ${Date.now()}\n\n`);
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    unsub();
  });
});
