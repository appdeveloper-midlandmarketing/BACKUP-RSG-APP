import { z } from 'zod';
import { ALL_EXCEPTION_TYPES } from './payroll.db';

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export const WEEKDAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

export const isValidPlainDate = (val: string): boolean => {
  if (!DATE_REGEX.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
};

export const isValidTimeZone = (tz: string): boolean => {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

const plainDateSchema = z
  .string()
  .trim()
  .refine(isValidPlainDate, 'Date must be a valid calendar date in YYYY-MM-DD format');

const hhmmSchema = z
  .string()
  .trim()
  .regex(TIME_REGEX, 'Time must be in HH:mm 24-hour format (e.g. 06:00, 22:00)');

export const requiredRequestIdSchema = z
  .string({ required_error: 'request_id is required for idempotent writes' })
  .trim()
  .min(1, 'request_id must not be empty')
  .max(255, 'request_id must be 255 characters or fewer');

const rateRuleSchema = z
  .object({
    type: z.enum(['fixed', 'multiplier']),
    rate_pence: z.number().int('rate_pence must be an integer in pence').min(0).max(10_000_000).nullable().optional(),
    multiplier: z.number().min(0.01, 'multiplier must be greater than 0').max(10, 'multiplier cannot exceed 10').nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.type === 'fixed') {
      if (val.rate_pence === null || val.rate_pence === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['rate_pence'],
          message: 'rate_pence (integer pence) is required when type is fixed',
        });
      }
    } else if (val.type === 'multiplier') {
      if (val.multiplier === null || val.multiplier === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['multiplier'],
          message: 'multiplier is required when type is multiplier',
        });
      }
    }
  });

const premiumRuleSchema = z
  .object({
    enabled: z.boolean().default(true),
    type: z.enum(['fixed', 'multiplier']),
    rate_pence: z.number().int('rate_pence must be an integer in pence').min(0).max(10_000_000).nullable().optional(),
    multiplier: z.number().min(0.01, 'multiplier must be greater than 0').max(10, 'multiplier cannot exceed 10').nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (!val.enabled) return;
    if (val.type === 'fixed' && (val.rate_pence === null || val.rate_pence === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['rate_pence'],
        message: 'rate_pence (integer pence) is required when premium type is fixed',
      });
    }
    if (val.type === 'multiplier' && (val.multiplier === null || val.multiplier === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['multiplier'],
        message: 'multiplier is required when premium type is multiplier',
      });
    }
  });

export const updatePayrollSettingsSchema = z.object({
  request_id: requiredRequestIdSchema,
  pay_frequency: z.enum(['weekly', 'fortnightly', 'monthly']).default('weekly'),
  week_start_day: z.enum(WEEKDAYS).default('monday'),
  month_start_day: z.number().int().min(1).max(28).default(1),
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .default('Europe/London')
    .refine(isValidTimeZone, 'Invalid IANA time zone (e.g. Europe/London)'),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter ISO code (e.g. GBP)')
    .default('GBP'),
  daily_pay_generation_time: hhmmSchema.default('06:00'),
  live_update_mode: z.enum(['HOURLY', 'EVERY_MINUTE']).default('HOURLY'),
  query_reopen_days: z.number().int('query_reopen_days must be a whole number').min(0).max(365).default(7),
  block_approval_with_open_queries: z.boolean().default(false),
  overtime_mode: z.enum(['after_scheduled_end']).default('after_scheduled_end'),
  default_overtime: rateRuleSchema,
  night_premium: z.object({
    enabled: z.boolean().default(true),
    type: z.enum(['fixed', 'multiplier']),
    rate_pence: z.number().int('rate_pence must be an integer in pence').min(0).max(10_000_000).nullable().optional(),
    multiplier: z.number().min(0.01).max(10).nullable().optional(),
    window_start: hhmmSchema.default('22:00'),
    window_end: hhmmSchema.default('06:00'),
  }).superRefine((val, ctx) => {
    const parsed = premiumRuleSchema.safeParse(val);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) ctx.addIssue(issue);
    }
  }),
  weekend_premium: z.object({
    enabled: z.boolean().default(true),
    type: z.enum(['fixed', 'multiplier']),
    rate_pence: z.number().int('rate_pence must be an integer in pence').min(0).max(10_000_000).nullable().optional(),
    multiplier: z.number().min(0.01).max(10).nullable().optional(),
    days: z.array(z.enum(WEEKDAYS)).default(['saturday', 'sunday']),
  }).superRefine((val, ctx) => {
    const parsed = premiumRuleSchema.safeParse(val);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) ctx.addIssue(issue);
    }
  }),
  bank_holiday_premium: z.object({
    enabled: z.boolean().default(true),
    type: z.enum(['fixed', 'multiplier']),
    rate_pence: z.number().int('rate_pence must be an integer in pence').min(0).max(10_000_000).nullable().optional(),
    multiplier: z.number().min(0.01).max(10).nullable().optional(),
    dates: z.array(plainDateSchema).default([]),
  }).superRefine((val, ctx) => {
    const parsed = premiumRuleSchema.safeParse(val);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) ctx.addIssue(issue);
    }
  }),
  blocking_exception_types: z
    .array(z.enum(ALL_EXCEPTION_TYPES as [string, ...string[]]))
    .default(ALL_EXCEPTION_TYPES),
  leave_pay_rules: z
    .array(
      z.object({
        leave_type_id: z.string().trim().min(1),
        is_paid: z.boolean(),
      })
    )
    .optional(),
  reason: z.string().trim().max(500).optional().nullable(),
});

export const updateLeavePayRulesSchema = z.object({
  request_id: requiredRequestIdSchema,
  rules: z
    .array(
      z.object({
        leave_type_id: z.string().trim().min(1, 'leave_type_id is required'),
        is_paid: z.boolean(),
      })
    )
    .min(1, 'At least one leave pay rule must be provided'),
});

export const createEmployeeRateSchema = z
  .object({
    request_id: requiredRequestIdSchema,
    user_id: z.string().trim().min(1, 'user_id is required'),
    hourly_rate_pence: z
      .number({ required_error: 'hourly_rate_pence is required' })
      .int('hourly_rate_pence must be an integer in pence')
      .min(1, 'hourly_rate_pence must be at least 1 penny')
      .max(10_000_000, 'hourly_rate_pence is too large'),
    overtime_type: z.enum(['fixed', 'multiplier']).nullable().optional().default(null),
    overtime_rate_pence: z
      .number()
      .int('overtime_rate_pence must be an integer in pence')
      .min(1, 'overtime_rate_pence must be at least 1 penny')
      .max(10_000_000)
      .nullable()
      .optional()
      .default(null),
    overtime_multiplier: z
      .number()
      .min(0.01, 'overtime_multiplier must be greater than 0')
      .max(10, 'overtime_multiplier cannot exceed 10')
      .nullable()
      .optional()
      .default(null),
    effective_from: plainDateSchema,
    effective_from_time: hhmmSchema.nullable().optional().default(null),
    effective_to: plainDateSchema.nullable().optional().default(null),
    reason: z
      .string({ required_error: 'A reason is required for every rate change' })
      .trim()
      .min(2, 'Reason must be at least 2 characters')
      .max(500, 'Reason must be 500 characters or fewer'),
  })
  .superRefine((val, ctx) => {
    if (val.effective_to && val.effective_to < val.effective_from) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['effective_to'],
        message: 'effective_to cannot be earlier than effective_from',
      });
    }
    if (val.overtime_type === 'fixed' && (val.overtime_rate_pence === null || val.overtime_rate_pence === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['overtime_rate_pence'],
        message: 'overtime_rate_pence is required when overtime_type is fixed',
      });
    }
    if (val.overtime_type === 'multiplier' && (val.overtime_multiplier === null || val.overtime_multiplier === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['overtime_multiplier'],
        message: 'overtime_multiplier is required when overtime_type is multiplier',
      });
    }
  });

export const createBranchRateSchema = z
  .object({
    request_id: requiredRequestIdSchema,
    branch_id: z.string().trim().min(1, 'branch_id is required'),
    user_id: z.string().trim().min(1).nullable().optional().default(null),
    hourly_rate_pence: z
      .number()
      .int('hourly_rate_pence must be an integer in pence')
      .min(1, 'hourly_rate_pence must be at least 1 penny')
      .max(10_000_000)
      .nullable()
      .optional()
      .default(null),
    overtime_type: z.enum(['fixed', 'multiplier']).nullable().optional().default(null),
    overtime_rate_pence: z
      .number()
      .int('overtime_rate_pence must be an integer in pence')
      .min(1, 'overtime_rate_pence must be at least 1 penny')
      .max(10_000_000)
      .nullable()
      .optional()
      .default(null),
    overtime_multiplier: z
      .number()
      .min(0.01, 'overtime_multiplier must be greater than 0')
      .max(10, 'overtime_multiplier cannot exceed 10')
      .nullable()
      .optional()
      .default(null),
    effective_from: plainDateSchema,
    effective_from_time: hhmmSchema.nullable().optional().default(null),
    effective_to: plainDateSchema.nullable().optional().default(null),
    reason: z
      .string({ required_error: 'A reason is required for every branch rate override' })
      .trim()
      .min(2, 'Reason must be at least 2 characters')
      .max(500, 'Reason must be 500 characters or fewer'),
  })
  .superRefine((val, ctx) => {
    if (val.hourly_rate_pence === null && val.overtime_type === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['hourly_rate_pence'],
        message: 'Provide at least hourly_rate_pence or an overtime override',
      });
    }
    if (val.effective_to && val.effective_to < val.effective_from) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['effective_to'],
        message: 'effective_to cannot be earlier than effective_from',
      });
    }
    if (val.overtime_type === 'fixed' && (val.overtime_rate_pence === null || val.overtime_rate_pence === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['overtime_rate_pence'],
        message: 'overtime_rate_pence is required when overtime_type is fixed',
      });
    }
    if (val.overtime_type === 'multiplier' && (val.overtime_multiplier === null || val.overtime_multiplier === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['overtime_multiplier'],
        message: 'overtime_multiplier is required when overtime_type is multiplier',
      });
    }
  });

export const listRatesQuerySchema = z.object({
  search: z.string().trim().optional(),
  branch_id: z.string().trim().optional(),
  missing_rate_only: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  as_of: plainDateSchema.optional(),
});

export const listBranchRatesQuerySchema = z.object({
  branch_id: z.string().trim().optional(),
  user_id: z.string().trim().optional(),
  as_of: plainDateSchema.optional(),
});

export const rateHistoryQuerySchema = z.object({
  as_of: plainDateSchema.optional(),
});

export const dryRunCalculateSchema = z
  .object({
    from_date: plainDateSchema,
    to_date: plainDateSchema,
    user_id: z.string().trim().min(1).optional(),
    branch_id: z.string().trim().min(1).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.from_date > val.to_date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to_date'],
        message: 'to_date cannot be earlier than from_date',
      });
    }
  });

// ──────────────────────────────────────────────────────────────────────────────
// PHASE C VALIDATION SCHEMAS
// ──────────────────────────────────────────────────────────────────────────────

const isoDateTimeSchema = z
  .string()
  .trim()
  .refine((v) => !Number.isNaN(Date.parse(v)), 'Must be a valid ISO-8601 date-time string')
  .transform((v) => new Date(v).toISOString());

export const listPeriodsQuerySchema = z.object({
  status: z.enum(['OPEN', 'IN_REVIEW', 'APPROVED', 'LOCKED']).optional(),
  from_date: plainDateSchema.optional(),
  to_date: plainDateSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export const calculatePeriodSchema = z.object({
  request_id: requiredRequestIdSchema,
});

export const listDailyPayQuerySchema = z.object({
  date: plainDateSchema.optional(),
  from_date: plainDateSchema.optional(),
  to_date: plainDateSchema.optional(),
  user_id: z.string().trim().min(1).optional(),
  period_id: z.string().trim().min(1).optional(),
  client_id: z.string().trim().min(1).optional(),
  clientId: z.string().trim().min(1).optional(),
  client: z.string().trim().min(1).optional(),
  branch_id: z.string().trim().min(1).optional(),
  branchId: z.string().trim().min(1).optional(),
  branch: z.string().trim().min(1).optional(),
  status: z
    .enum(['LIVE', 'FINAL', 'PENDING_REVIEW', 'NOT_STARTED', 'ON_LEAVE', 'ABSENT'])
    .optional(),
});

export const livePayrollQuerySchema = z.object({
  client_id: z.string().trim().min(1).optional(),
  clientId: z.string().trim().min(1).optional(),
  client: z.string().trim().min(1).optional(),
  branch_id: z.string().trim().min(1).optional(),
  branchId: z.string().trim().min(1).optional(),
  branch: z.string().trim().min(1).optional(),
});

export const generateDailyPaySchema = z.object({
  request_id: requiredRequestIdSchema,
  date: plainDateSchema.optional(),
  user_id: z.string().trim().min(1).optional(),
});

export const listExceptionsQuerySchema = z.object({
  status: z
    .string()
    .trim()
    .transform((v) => v.toLowerCase())
    .pipe(z.enum(['open', 'resolved', 'ignored']))
    .optional(),
  type: z.enum(ALL_EXCEPTION_TYPES as [string, ...string[]]).optional(),
  user_id: z.string().trim().min(1).optional(),
  period_id: z.string().trim().min(1).optional(),
  work_date: plainDateSchema.optional(),
  blocking: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
});

export const resolveExceptionSchema = z
  .object({
    request_id: requiredRequestIdSchema,
    action: z
      .enum([
        'set_payable_time',
        'mark_unpaid',
        'confirm_unpaid',
        'approve',
        'approve_overtime',
        'ignore',
        'assign',
      ])
      .optional(),
    status: z
      .string()
      .trim()
      .transform((v) => v.toLowerCase())
      .pipe(z.enum(['open', 'resolved', 'ignored']))
      .optional(),
    owner_id: z.string().trim().min(1).nullable().optional(),
    payable_start_at: isoDateTimeSchema.nullable().optional(),
    payable_end_at: isoDateTimeSchema.nullable().optional(),
    resolution_note: z.string().trim().max(1000).nullable().optional(),
    reason: z.string().trim().max(500).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    const note = (val.resolution_note || val.reason || '').trim();
    if (!val.action && !val.status && val.owner_id === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['action'],
        message: 'Provide an action, status, or owner_id to update the exception',
      });
    }
    if (val.action === 'set_payable_time') {
      if (!val.payable_end_at) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['payable_end_at'],
          message: 'payable_end_at is required when action is set_payable_time',
        });
      }
      if (val.payable_start_at && val.payable_end_at && val.payable_end_at <= val.payable_start_at) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['payable_end_at'],
          message: 'payable_end_at must be after payable_start_at',
        });
      }
    }
    const isResolving =
      val.action &&
      val.action !== 'assign' &&
      val.status !== 'open';
    const isStatusResolve = val.status === 'resolved' || val.status === 'ignored';
    if ((isResolving || isStatusResolve) && note.length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reason'],
        message: 'A reason / resolution_note (min 2 chars) is required when resolving or ignoring an exception',
      });
    }
  });

export const listAdjustmentsQuerySchema = z.object({
  period_id: z.string().trim().min(1).optional(),
  user_id: z.string().trim().min(1).optional(),
  type: z
    .enum([
      'TIME_CORRECTION',
      'BONUS',
      'DEDUCTION',
      'PREVIOUS_PERIOD_CORRECTION',
      'ADVANCE_REPAYMENT',
    ])
    .optional(),
  work_date: plainDateSchema.optional(),
});

export const createAdjustmentSchema = z
  .object({
    request_id: requiredRequestIdSchema,
    period_id: z.string().trim().min(1).optional(),
    user_id: z.string().trim().min(1, 'user_id is required'),
    work_date: plainDateSchema.optional(),
    attendance_id: z.string().trim().min(1).nullable().optional().default(null),
    type: z.enum([
      'TIME_CORRECTION',
      'BONUS',
      'DEDUCTION',
      'PREVIOUS_PERIOD_CORRECTION',
      'ADVANCE_REPAYMENT',
    ]),
    minutes: z
      .number()
      .int('minutes must be a whole integer')
      .min(-100000)
      .max(100000)
      .nullable()
      .optional()
      .default(null),
    amount_pence: z
      .number()
      .int('amount_pence must be an integer in pence')
      .min(-100_000_000)
      .max(100_000_000)
      .nullable()
      .optional()
      .default(null),
    payable_start_at: isoDateTimeSchema.nullable().optional().default(null),
    payable_end_at: isoDateTimeSchema.nullable().optional().default(null),
    reason: z
      .string({ required_error: 'A reason is required for every adjustment' })
      .trim()
      .min(2, 'Reason must be at least 2 characters')
      .max(500, 'Reason must be 500 characters or fewer'),
  })
  .superRefine((val, ctx) => {
    const hasAmount = val.amount_pence !== null && val.amount_pence !== undefined;
    const hasMinutes = val.minutes !== null && val.minutes !== undefined;
    const hasPayableTime = Boolean(val.payable_start_at || val.payable_end_at);

    if (!hasAmount && !hasMinutes && !hasPayableTime) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['amount_pence'],
        message: 'Provide amount_pence, minutes, or payable_start_at/payable_end_at',
      });
    }

    if (hasPayableTime && val.type !== 'TIME_CORRECTION') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['type'],
        message: 'payable_start_at / payable_end_at is only valid for TIME_CORRECTION adjustments',
      });
    }

    if (val.type === 'TIME_CORRECTION' && hasPayableTime && !val.attendance_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['attendance_id'],
        message: 'attendance_id is required when setting payable_start_at or payable_end_at',
      });
    }

    if (val.payable_start_at && val.payable_end_at && val.payable_end_at <= val.payable_start_at) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['payable_end_at'],
        message: 'payable_end_at must be after payable_start_at',
      });
    }

    if (val.type === 'BONUS' && hasAmount && val.amount_pence! <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['amount_pence'],
        message: 'BONUS amount_pence must be positive',
      });
    }

    if ((val.type === 'DEDUCTION' || val.type === 'ADVANCE_REPAYMENT') && hasAmount && val.amount_pence === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['amount_pence'],
        message: `${val.type} amount_pence must be non-zero`,
      });
    }
  });

export const reverseAdjustmentSchema = z.object({
  request_id: requiredRequestIdSchema,
  reason: z
    .string({ required_error: 'A reason is required to reverse an adjustment' })
    .trim()
    .min(2, 'Reason must be at least 2 characters')
    .max(500, 'Reason must be 500 characters or fewer'),
});

// ──────────────────────────────────────────────────────────────────────────────
// PHASE D VALIDATION SCHEMAS (APPROVE/LOCK/UNLOCK, GUARD OWN-PAY, TICKETS)
// ──────────────────────────────────────────────────────────────────────────────

export const approvePeriodSchema = z.object({
  request_id: requiredRequestIdSchema,
  reason: z.string().trim().max(500).optional(),
});

export const lockPeriodSchema = z.object({
  request_id: requiredRequestIdSchema,
  reason: z.string().trim().max(500).optional(),
});

export const unlockPeriodSchema = z.object({
  request_id: requiredRequestIdSchema,
  reason: z
    .string({ required_error: 'A reason is required to unlock a payroll period' })
    .trim()
    .min(2, 'Unlock reason must be at least 2 characters')
    .max(500, 'Unlock reason must be 500 characters or fewer'),
});

export const guardDaysQuerySchema = z
  .object({
    from: plainDateSchema.optional(),
    to: plainDateSchema.optional(),
    from_date: plainDateSchema.optional(),
    to_date: plainDateSchema.optional(),
    user_id: z.string().trim().min(1).optional(),
  })
  .superRefine((val, ctx) => {
    const start = val.from || val.from_date;
    const end = val.to || val.to_date;
    if (start && end && start > end) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'to date cannot be earlier than from date',
      });
    }
  });

export const guardPeriodsQuerySchema = z.object({
  user_id: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

const TICKET_CATEGORIES = [
  'missing_hours',
  'wrong_rate',
  'overtime_not_paid',
  'leave_pay',
  'deduction',
  'other',
] as const;

const ticketCategorySchema = z
  .string({ required_error: 'category is required' })
  .trim()
  .transform((v) => v.toLowerCase().replace(/[\s-]+/g, '_'))
  .pipe(z.enum(TICKET_CATEGORIES));

const TICKET_STATUSES = ['OPEN', 'IN_REVIEW', 'ANSWERED', 'RESOLVED', 'REOPENED'] as const;

const ticketStatusSchema = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase().replace(/[\s-]+/g, '_'))
  .pipe(z.enum(TICKET_STATUSES));

export const createTicketSchema = z
  .object({
    request_id: requiredRequestIdSchema,
    category: ticketCategorySchema,
    period_id: z.string().trim().min(1).optional(),
    work_date: plainDateSchema.optional(),
    subject: z.string().trim().min(2).max(200).optional(),
    message: z
      .string({ required_error: 'message is required' })
      .trim()
      .min(2, 'Message must be at least 2 characters')
      .max(2000, 'Message must be 2000 characters or fewer'),
    user_id: z.string().trim().min(1).optional(),
  })
  .superRefine((val, ctx) => {
    if (!val.period_id && !val.work_date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['work_date'],
        message: 'Either work_date or period_id must be provided',
      });
    }
  });

export const guardListTicketsQuerySchema = z.object({
  status: ticketStatusSchema.optional(),
  category: ticketCategorySchema.optional(),
  period_id: z.string().trim().min(1).optional(),
  user_id: z.string().trim().min(1).optional(),
});

export const addTicketMessageSchema = z.object({
  request_id: requiredRequestIdSchema,
  message: z
    .string({ required_error: 'message is required' })
    .trim()
    .min(1, 'Message cannot be empty')
    .max(2000, 'Message must be 2000 characters or fewer'),
});

export const reopenTicketSchema = z.object({
  request_id: requiredRequestIdSchema,
  reason: z.string().trim().min(2).max(1000).optional(),
  message: z.string().trim().min(2).max(2000).optional(),
});

export const adminListTicketsQuerySchema = z.object({
  status: ticketStatusSchema.optional(),
  category: ticketCategorySchema.optional(),
  user_id: z.string().trim().min(1).optional(),
  period_id: z.string().trim().min(1).optional(),
  owner_id: z.string().trim().min(1).optional(),
  age_days: z.coerce.number().int().min(0).max(3650).optional(),
  age: z.string().trim().optional(),
  search: z.string().trim().optional(),
});

export const adminUpdateTicketSchema = z
  .object({
    request_id: requiredRequestIdSchema,
    owner_id: z.string().trim().min(1).nullable().optional(),
    status: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase().replace(/[\s-]+/g, '_'))
      .pipe(z.enum(['OPEN', 'IN_REVIEW', 'ANSWERED', 'REOPENED']))
      .optional(),
  })
  .superRefine((val, ctx) => {
    if (val.owner_id === undefined && !val.status) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['status'],
        message: 'Provide owner_id or status to update the ticket',
      });
    }
  });

export const adminResolveTicketSchema = z
  .object({
    request_id: requiredRequestIdSchema,
    outcome: z.enum(['NO_CHANGE', 'ADJUSTMENT_CREATED', 'ATTENDANCE_CORRECTED', 'OTHER']),
    note: z
      .string({ required_error: 'Resolution note is required' })
      .trim()
      .min(2, 'Resolution note must be at least 2 characters')
      .max(1000, 'Resolution note must be 1000 characters or fewer'),
    linked_adjustment_id: z.string().trim().min(1).nullable().optional().default(null),
    create_adjustment: z
      .object({
        type: z.enum([
          'TIME_CORRECTION',
          'BONUS',
          'DEDUCTION',
          'PREVIOUS_PERIOD_CORRECTION',
          'ADVANCE_REPAYMENT',
        ]),
        work_date: plainDateSchema.optional(),
        attendance_id: z.string().trim().min(1).nullable().optional().default(null),
        minutes: z.number().int().min(-100000).max(100000).nullable().optional().default(null),
        amount_pence: z
          .number()
          .int()
          .min(-100_000_000)
          .max(100_000_000)
          .nullable()
          .optional()
          .default(null),
        payable_start_at: isoDateTimeSchema.nullable().optional().default(null),
        payable_end_at: isoDateTimeSchema.nullable().optional().default(null),
        reason: z.string().trim().min(2).max(500).optional(),
      })
      .optional(),
  })
  .superRefine((val, ctx) => {
    if (
      val.outcome === 'ADJUSTMENT_CREATED' &&
      !val.linked_adjustment_id &&
      !val.create_adjustment
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['linked_adjustment_id'],
        message:
          'linked_adjustment_id (or create_adjustment) is required when outcome is ADJUSTMENT_CREATED',
      });
    }
  });

export const exportPeriodQuerySchema = z.object({
  format: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.enum(['xlsx', 'csv']))
    .default('xlsx'),
  include_id_number: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => {
      if (typeof v === 'boolean') return v;
      if (!v) return false;
      const lower = v.trim().toLowerCase();
      return lower === 'true' || lower === '1' || lower === 'yes';
    }),
  request_id: z.string().trim().min(1).max(255).optional(),
});

export const listBillingContractsQuerySchema = z.object({
  client_id: z.string().trim().min(1).optional(),
  clientId: z.string().trim().min(1).optional(),
  branch_id: z.string().trim().min(1).optional(),
  branchId: z.string().trim().min(1).optional(),
  as_of: plainDateSchema.optional(),
});

const nonNegativeMinutesSchema = z.number().int().min(0).max(1440 * 50);

export const createBillingContractSchema = z.object({
  request_id: requiredRequestIdSchema,
  branch_id: z.string().trim().min(1, 'branch_id is required'),
  client_rate_pence: z
    .number({ required_error: 'client_rate_pence is required' })
    .int('client_rate_pence must be an integer in pence')
    .min(0, 'client_rate_pence cannot be negative')
    .max(10_000_000),
  currency: z.string().trim().min(3).max(10).optional().default('GBP'),
  mon_minutes: nonNegativeMinutesSchema,
  tue_minutes: nonNegativeMinutesSchema,
  wed_minutes: nonNegativeMinutesSchema,
  thu_minutes: nonNegativeMinutesSchema,
  fri_minutes: nonNegativeMinutesSchema,
  sat_minutes: nonNegativeMinutesSchema,
  sun_minutes: nonNegativeMinutesSchema,
  effective_from: plainDateSchema,
  reason: z
    .string({ required_error: 'reason is required' })
    .trim()
    .min(2, 'Reason must be at least 2 characters')
    .max(500),
});

export const billingSummaryQuerySchema = z
  .object({
    clientId: z.string().trim().min(1).optional(),
    client_id: z.string().trim().min(1).optional(),
    from: plainDateSchema.optional(),
    to: plainDateSchema.optional(),
    month: z
      .string()
      .trim()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'month must be YYYY-MM')
      .optional(),
  })
  .superRefine((val, ctx) => {
    if (!val.clientId && !val.client_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['clientId'],
        message: 'clientId is required',
      });
    }
    if (!val.month && (!val.from || !val.to)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['from'],
        message: 'Either month (YYYY-MM) or both from and to (YYYY-MM-DD) are required',
      });
    }
    if (val.from && val.to && val.from > val.to) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'to must be on or after from',
      });
    }
  });

export const billingExplanationSchema = z.object({
  request_id: requiredRequestIdSchema,
  category: z.enum([
    'guard_absent',
    'late_arrival',
    'no_cover',
    'client_cancelled',
    'other',
  ]),
  note: z
    .string({ required_error: 'note is required' })
    .trim()
    .min(2, 'Explanation note must be at least 2 characters')
    .max(1000),
});

export const billingExtraHoursSchema = z.object({
  request_id: requiredRequestIdSchema,
  extra_minutes: z
    .number({ required_error: 'extra_minutes is required' })
    .int('extra_minutes must be an integer number of minutes')
    .min(0, 'extra_minutes cannot be negative')
    .max(1440 * 50),
  note: z
    .string({ required_error: 'note is required' })
    .trim()
    .min(2, 'Note must be at least 2 characters')
    .max(1000),
});

export const billingExportQuerySchema = z.object({
  clientId: z.string().trim().min(1, 'clientId is required'),
  month: z
    .string()
    .trim()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'month must be YYYY-MM'),
  format: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.enum(['xlsx', 'pdf']))
    .default('xlsx'),
  request_id: z.string().trim().min(1).max(255).optional(),
});

export const listBillingExportsQuerySchema = z.object({
  clientId: z.string().trim().min(1).optional(),
  client_id: z.string().trim().min(1).optional(),
  month: z
    .string()
    .trim()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'month must be YYYY-MM')
    .optional(),
});

export type UpdatePayrollSettingsInput = z.infer<typeof updatePayrollSettingsSchema>;
export type UpdateLeavePayRulesInput = z.infer<typeof updateLeavePayRulesSchema>;
export type CreateEmployeeRateInput = z.infer<typeof createEmployeeRateSchema>;
export type CreateBranchRateInput = z.infer<typeof createBranchRateSchema>;
export type ListRatesQuery = z.infer<typeof listRatesQuerySchema>;
export type ListBranchRatesQuery = z.infer<typeof listBranchRatesQuerySchema>;
export type DryRunCalculateInput = z.infer<typeof dryRunCalculateSchema>;
export type ListPeriodsQuery = z.infer<typeof listPeriodsQuerySchema>;
export type CalculatePeriodInput = z.infer<typeof calculatePeriodSchema>;
export type ListDailyPayQuery = z.infer<typeof listDailyPayQuerySchema>;
export type LivePayrollQuery = z.infer<typeof livePayrollQuerySchema>;
export type GenerateDailyPayInput = z.infer<typeof generateDailyPaySchema>;
export type ListExceptionsQuery = z.infer<typeof listExceptionsQuerySchema>;
export type ResolveExceptionInput = z.infer<typeof resolveExceptionSchema>;
export type ListAdjustmentsQuery = z.infer<typeof listAdjustmentsQuerySchema>;
export type CreateAdjustmentInput = z.infer<typeof createAdjustmentSchema>;
export type ReverseAdjustmentInput = z.infer<typeof reverseAdjustmentSchema>;
export type ApprovePeriodInput = z.infer<typeof approvePeriodSchema>;
export type LockPeriodInput = z.infer<typeof lockPeriodSchema>;
export type UnlockPeriodInput = z.infer<typeof unlockPeriodSchema>;
export type GuardDaysQuery = z.infer<typeof guardDaysQuerySchema>;
export type GuardPeriodsQuery = z.infer<typeof guardPeriodsQuerySchema>;
export type CreateTicketInput = z.infer<typeof createTicketSchema>;
export type GuardListTicketsQuery = z.infer<typeof guardListTicketsQuerySchema>;
export type AddTicketMessageInput = z.infer<typeof addTicketMessageSchema>;
export type ReopenTicketInput = z.infer<typeof reopenTicketSchema>;
export type AdminListTicketsQuery = z.infer<typeof adminListTicketsQuerySchema>;
export type AdminUpdateTicketInput = z.infer<typeof adminUpdateTicketSchema>;
export type AdminResolveTicketInput = z.infer<typeof adminResolveTicketSchema>;
export type ExportPeriodQuery = z.infer<typeof exportPeriodQuerySchema>;
export type ListBillingContractsQuery = z.infer<typeof listBillingContractsQuerySchema>;
export type CreateBillingContractInput = z.infer<typeof createBillingContractSchema>;
export type BillingSummaryQuery = z.infer<typeof billingSummaryQuerySchema>;
export type BillingExplanationInput = z.infer<typeof billingExplanationSchema>;
export type BillingExtraHoursInput = z.infer<typeof billingExtraHoursSchema>;
export type BillingExportQuery = z.infer<typeof billingExportQuerySchema>;
export type ListBillingExportsQuery = z.infer<typeof listBillingExportsQuerySchema>;
