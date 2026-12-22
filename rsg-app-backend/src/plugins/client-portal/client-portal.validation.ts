import { z } from 'zod';

export const clientLoginSchema = z.object({
  email: z.string().trim().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

export type ClientLoginInput = z.infer<typeof clientLoginSchema>;

export const clientRefreshTokenSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required'),
});

export type ClientRefreshTokenInput = z.infer<typeof clientRefreshTokenSchema>;

export const clientForgotPasswordSchema = z.object({
  email: z.string().trim().email('Invalid email address'),
});

export type ClientForgotPasswordInput = z.infer<typeof clientForgotPasswordSchema>;

export const clientResetPasswordSchema = z.object({
  token: z.string().trim().min(1, 'Reset token is required'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export type ClientResetPasswordInput = z.infer<typeof clientResetPasswordSchema>;

export const clientCreateRequestSchema = z.object({
  branch_id: z.string().min(1).optional().nullable(),
  incident_id: z.string().optional().nullable(),
  type: z.enum(['comment', 'action_request']).default('comment'),
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(255),
  message: z.string().trim().min(2, 'Message must be at least 2 characters').max(5000),
});

export type ClientCreateRequestInput = z.infer<typeof clientCreateRequestSchema>;

export const managerReplyRequestSchema = z.object({
  reply: z.string().trim().min(1, 'Reply message cannot be empty').max(5000),
  mark_done: z.boolean().optional().default(false),
  status: z.enum(['open', 'in_progress', 'done']).optional(),
});

export type ManagerReplyRequestInput = z.infer<typeof managerReplyRequestSchema>;

export const managerResetClientPasswordSchema = z.object({
  new_password: z.string().min(6, 'New password must be at least 6 characters'),
});

export type ManagerResetClientPasswordInput = z.infer<typeof managerResetClientPasswordSchema>;

export const managerTogglePortalAccessSchema = z.object({
  portal_access: z.boolean(),
});

export type ManagerTogglePortalAccessInput = z.infer<typeof managerTogglePortalAccessSchema>;

export const clientDateFilterSchema = z.object({
  start_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'start_date must be in YYYY-MM-DD format')
    .optional(),
  end_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'end_date must be in YYYY-MM-DD format')
    .optional(),
  branch_id: z.string().min(1).optional(),
});

export type ClientDateFilterInput = z.infer<typeof clientDateFilterSchema>;

export const clientIncidentFilterSchema = clientDateFilterSchema.extend({
  severity: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  search: z.string().trim().max(200).optional(),
});

export type ClientIncidentFilterInput = z.infer<typeof clientIncidentFilterSchema>;

export const clientMonthlyReportSchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/, 'Month must be in YYYY-MM format (e.g. 2026-11)')
    .optional(),
  format: z.enum(['pdf', 'excel', 'xlsx']).default('pdf'),
  branchId: z.string().optional(),
  branch_id: z.string().optional(),
});

export type ClientMonthlyReportInput = z.infer<typeof clientMonthlyReportSchema>;

const optionalBranchParam = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z.string().min(1).optional()
);

export const clientDailyReportQuerySchema = z.object({
  date: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().optional()
  ),
  branchId: optionalBranchParam,
  branch_id: optionalBranchParam,
});

export const clientWeeklyReportQuerySchema = z.object({
  weekStart: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().optional()
  ),
  branchId: optionalBranchParam,
  branch_id: optionalBranchParam,
});

export const clientMonthlyReportQuerySchema = z.object({
  month: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().optional()
  ),
  branchId: optionalBranchParam,
  branch_id: optionalBranchParam,
  format: z.enum(['pdf', 'excel', 'xlsx']).optional(),
});

export const clientReportExportQuerySchema = z.object({
  date: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().optional()
  ),
  weekStart: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().optional()
  ),
  month: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().optional()
  ),
  branchId: optionalBranchParam,
  branch_id: optionalBranchParam,
  format: z.enum(['pdf', 'xlsx', 'excel']).default('pdf'),
});
