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

export type UpdatePayrollSettingsInput = z.infer<typeof updatePayrollSettingsSchema>;
export type UpdateLeavePayRulesInput = z.infer<typeof updateLeavePayRulesSchema>;
export type CreateEmployeeRateInput = z.infer<typeof createEmployeeRateSchema>;
export type CreateBranchRateInput = z.infer<typeof createBranchRateSchema>;
export type ListRatesQuery = z.infer<typeof listRatesQuerySchema>;
export type ListBranchRatesQuery = z.infer<typeof listBranchRatesQuerySchema>;
export type DryRunCalculateInput = z.infer<typeof dryRunCalculateSchema>;
