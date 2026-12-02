import { z } from 'zod';

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const createLeaveRequestSchema = z.object({
  leave_type_id: z.string().min(1, 'Leave type is required'),
  start_date: z.string().regex(DATE_REGEX, 'Start date must be in YYYY-MM-DD format'),
  end_date: z.string().regex(DATE_REGEX, 'End date must be in YYYY-MM-DD format'),
  is_half_day: z.coerce.boolean().optional().default(false),
  half_day_period: z.enum(['morning', 'afternoon']).optional().nullable(),
  reason: z.string().max(1000).optional().nullable(),
  request_id: z.string().max(255).optional().nullable(),
});

export const replacementAssignmentSchema = z.object({
  assignment_id: z.string().min(1, 'Assignment ID is required'),
  shift_id: z.string().min(1, 'Shift ID is required'),
  date: z.string().regex(DATE_REGEX, 'Date must be in YYYY-MM-DD format'),
  replacement_user_id: z.string().min(1, 'Replacement guard ID is required'),
});

export const createManagerLeaveRequestSchema = z.object({
  user_id: z.string().min(1, 'Employee ID is required'),
  leave_type_id: z.string().min(1, 'Leave type is required'),
  start_date: z.string().regex(DATE_REGEX, 'Start date must be in YYYY-MM-DD format'),
  end_date: z.string().regex(DATE_REGEX, 'End date must be in YYYY-MM-DD format'),
  is_half_day: z.coerce.boolean().optional().default(false),
  half_day_period: z.enum(['morning', 'afternoon']).optional().nullable(),
  reason: z.string().max(1000).optional().nullable(),
  pre_approved: z.coerce.boolean().optional().default(true),
  manager_note: z.string().max(1000).optional().nullable(),
  request_id: z.string().max(255).optional().nullable(),
  replacements: z.array(replacementAssignmentSchema).optional(),
});

export const rejectLeaveRequestSchema = z.object({
  manager_note: z
    .string({ required_error: 'Rejection reason note is mandatory' })
    .min(3, 'Rejection note must be at least 3 characters')
    .max(1000),
});

export const approveLeaveRequestSchema = z.object({
  manager_note: z.string().max(1000).optional().nullable(),
  replacements: z.array(replacementAssignmentSchema).optional(),
});

export const availableGuardsQuerySchema = z.object({
  date: z.string().regex(DATE_REGEX, 'Date must be in YYYY-MM-DD format'),
  branch_id: z.string().optional(),
  exclude_user_id: z.string().optional(),
});

export const clashCheckQuerySchema = z.object({
  user_id: z.string().min(1, 'Employee ID is required'),
  start_date: z.string().regex(DATE_REGEX, 'Start date must be in YYYY-MM-DD format'),
  end_date: z.string().regex(DATE_REGEX, 'End date must be in YYYY-MM-DD format'),
});

export const updateLeaveBalanceSchema = z.object({
  entitlement_days: z.coerce.number().min(0, 'Entitlement cannot be negative').max(365),
});

export const createLeaveTypeSchema = z.object({
  name: z
    .string()
    .min(2)
    .max(50)
    .regex(/^[a-z0-9_-]+$/, 'Type identifier must be lowercase letters, numbers, or underscores'),
  label: z.string().min(2).max(100),
  description: z.string().max(500).optional().nullable(),
  needs_balance: z.coerce.boolean().default(true),
  attachment_allowed: z.coerce.boolean().default(true),
  minimum_notice_days: z.coerce.number().int().min(0).default(0),
});

export const updateLeaveTypeSchema = z.object({
  label: z.string().min(2).max(100).optional(),
  description: z.string().max(500).optional().nullable(),
  needs_balance: z.coerce.boolean().optional(),
  attachment_allowed: z.coerce.boolean().optional(),
  minimum_notice_days: z.coerce.number().int().min(0).optional(),
  is_active: z.coerce.boolean().optional(),
});

export const listLeaveRequestsQuerySchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled', 'all']).optional(),
  branch_id: z.string().optional(),
  user_id: z.string().optional(),
  start_date: z.string().regex(DATE_REGEX).optional(),
  end_date: z.string().regex(DATE_REGEX).optional(),
  type: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const calendarQuerySchema = z.object({
  branch_id: z.string().optional(),
  year: z.coerce.number().int().optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  start_date: z.string().regex(DATE_REGEX).optional(),
  end_date: z.string().regex(DATE_REGEX).optional(),
});

export type ReplacementAssignmentInput = z.infer<typeof replacementAssignmentSchema>;
export type AvailableGuardsQuery = z.infer<typeof availableGuardsQuerySchema>;
export type ClashCheckQuery = z.infer<typeof clashCheckQuerySchema>;
export type CreateLeaveRequestInput = z.infer<typeof createLeaveRequestSchema>;
export type CreateManagerLeaveRequestInput = z.infer<typeof createManagerLeaveRequestSchema>;
export type RejectLeaveRequestInput = z.infer<typeof rejectLeaveRequestSchema>;
export type ApproveLeaveRequestInput = z.infer<typeof approveLeaveRequestSchema>;
export type UpdateLeaveBalanceInput = z.infer<typeof updateLeaveBalanceSchema>;
export type CreateLeaveTypeInput = z.infer<typeof createLeaveTypeSchema>;
export type UpdateLeaveTypeInput = z.infer<typeof updateLeaveTypeSchema>;
export type ListLeaveRequestsQuery = z.infer<typeof listLeaveRequestsQuerySchema>;
export type CalendarQuery = z.infer<typeof calendarQuerySchema>;
