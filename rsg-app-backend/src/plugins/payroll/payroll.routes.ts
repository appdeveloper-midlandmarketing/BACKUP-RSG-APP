import { Router, Request, Response } from 'express';
import { authenticate, requireRole } from '../../middleware/auth';
import { sendError, sendSuccess } from '../../utils/response';
import { payrollService, type PayrollActor } from './payroll.service';
import { payrollDataLoader } from './payroll.loader';
import { calculatePayroll } from './payroll.engine';
import {
  createBranchRateSchema,
  createEmployeeRateSchema,
  dryRunCalculateSchema,
  listBranchRatesQuerySchema,
  listRatesQuerySchema,
  rateHistoryQuerySchema,
  updateLeavePayRulesSchema,
  updatePayrollSettingsSchema,
} from './payroll.validation';

export const payrollRouter = Router();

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

// All Phase A payroll routes require authentication and strict admin role (403 for others)
payrollRouter.use(authenticate, requireRole('admin'));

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
