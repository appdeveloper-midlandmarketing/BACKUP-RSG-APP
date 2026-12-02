import { z } from 'zod';

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

const timeOrIsoSchema = z
  .string()
  .min(4, 'Time is required')
  .refine(
    (val) => TIME_REGEX.test(val.trim()) || !Number.isNaN(Date.parse(val)),
    'Must be HH:mm (24h branch time) or valid ISO datetime'
  );

export const myTimesheetQuerySchema = z.object({
  week_start: z.string().regex(DATE_REGEX, 'week_start must be in YYYY-MM-DD format').optional(),
});

export const listTimesheetsQuerySchema = z.object({
  week_start: z.string().regex(DATE_REGEX, 'week_start must be in YYYY-MM-DD format').optional(),
  branch_id: z.string().optional(),
  user_id: z.string().optional(),
  status: z.enum(['all', 'open', 'submitted', 'approved', 'locked']).optional().default('all'),
});

export const submitTimesheetSchema = z.object({
  note: z.string().max(1000).optional().nullable(),
  request_id: z.string().max(255).optional().nullable(),
});

export const submitMyTimesheetSchema = z.object({
  week_start: z.string().regex(DATE_REGEX, 'week_start must be in YYYY-MM-DD format').optional(),
  note: z.string().max(1000).optional().nullable(),
  request_id: z.string().max(255).optional().nullable(),
});

export const approveTimesheetSchema = z.object({
  note: z.string().max(1000).optional().nullable(),
  request_id: z.string().max(255).optional().nullable(),
});

export const bulkApproveTimesheetsSchema = z.object({
  branch_id: z.string().min(1, 'branch_id is required'),
  week_start: z.string().regex(DATE_REGEX, 'week_start must be in YYYY-MM-DD format'),
  note: z.string().max(1000).optional().nullable(),
  request_id: z.string().max(255).optional().nullable(),
});

export const lockTimesheetSchema = z.object({
  note: z.string().max(1000).optional().nullable(),
  request_id: z.string().max(255).optional().nullable(),
});

export const unlockTimesheetSchema = z.object({
  reason: z
    .string({ required_error: 'An unlock reason is mandatory' })
    .trim()
    .min(3, 'Unlock reason must be at least 3 characters')
    .max(1000),
  request_id: z.string().max(255).optional().nullable(),
});

export const createCorrectionSchema = z.object({
  timesheet_id: z.string().optional().nullable(),
  timesheet_day_id: z.string().optional().nullable(),
  date: z.string().regex(DATE_REGEX, 'date must be in YYYY-MM-DD format'),
  requested_check_in: timeOrIsoSchema,
  requested_check_out: timeOrIsoSchema,
  requested_break_minutes: z.coerce.number().int().min(0).max(480).optional().default(0),
  requested_lunch_deduction_minutes: z.coerce.number().int().min(0).max(240).optional().nullable(),
  reason: z
    .string({ required_error: 'Correction reason is mandatory' })
    .trim()
    .min(3, 'Correction reason must be at least 3 characters')
    .max(1000),
  request_id: z.string().max(255).optional().nullable(),
});

export const listCorrectionsQuerySchema = z.object({
  status: z.enum(['all', 'pending', 'approved', 'rejected']).optional().default('all'),
  branch_id: z.string().optional(),
  user_id: z.string().optional(),
  week_start: z.string().regex(DATE_REGEX, 'week_start must be in YYYY-MM-DD format').optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const approveCorrectionSchema = z.object({
  manager_note: z.string().max(1000).optional().nullable(),
  request_id: z.string().max(255).optional().nullable(),
});

export const rejectCorrectionSchema = z.object({
  manager_note: z
    .string({ required_error: 'Manager note is mandatory when rejecting a correction' })
    .trim()
    .min(3, 'Manager note must be at least 3 characters')
    .max(1000),
  request_id: z.string().max(255).optional().nullable(),
});

export const exportTimesheetsQuerySchema = z.object({
  format: z.enum(['csv', 'xlsx']).optional().default('xlsx'),
  week_start: z.string().regex(DATE_REGEX, 'week_start must be in YYYY-MM-DD format').optional(),
  branch_id: z.string().optional(),
  user_id: z.string().optional(),
  timesheet_id: z.string().optional(),
});

export type MyTimesheetQuery = z.infer<typeof myTimesheetQuerySchema>;
export type ListTimesheetsQuery = z.infer<typeof listTimesheetsQuerySchema>;
export type SubmitTimesheetInput = z.infer<typeof submitTimesheetSchema>;
export type SubmitMyTimesheetInput = z.infer<typeof submitMyTimesheetSchema>;
export type ApproveTimesheetInput = z.infer<typeof approveTimesheetSchema>;
export type BulkApproveTimesheetsInput = z.infer<typeof bulkApproveTimesheetsSchema>;
export type LockTimesheetInput = z.infer<typeof lockTimesheetSchema>;
export type UnlockTimesheetInput = z.infer<typeof unlockTimesheetSchema>;
export type CreateCorrectionInput = z.infer<typeof createCorrectionSchema>;
export type ListCorrectionsQuery = z.infer<typeof listCorrectionsQuerySchema>;
export type ApproveCorrectionInput = z.infer<typeof approveCorrectionSchema>;
export type RejectCorrectionInput = z.infer<typeof rejectCorrectionSchema>;
export type ExportTimesheetsQuery = z.infer<typeof exportTimesheetsQuerySchema>;
