import { z } from 'zod';

const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;
const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const createPermissionRequestSchema = z.object({
  duration_type: z.enum(['hourly', 'half_day']),
  permission_date: z.string().regex(dateRegex, 'permission_date must be YYYY-MM-DD'),
  shift_id: z.string().uuid().optional().nullable(),
  start_time: z.string().regex(timeRegex, 'start_time must be HH:mm (24h)'),
  end_time: z.string().regex(timeRegex, 'end_time must be HH:mm (24h)'),
  hours: z.coerce.number().min(0.5).max(12).optional(),
  half_day_period: z.enum(['first_half', 'second_half']).optional().nullable(),
  reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(1000),
  request_id: z.string().max(255).optional().nullable(),
});

export const respondPermissionSchema = z.object({
  action: z.enum(['accept', 'decline']),
  note: z.string().max(500).optional().nullable(),
});

export const adminAssignGuardSchema = z.object({
  guard_id: z.string().uuid('guard_id must be a valid UUID'),
  admin_note: z.string().max(1000).optional().nullable(),
  request_id: z.string().max(255).optional().nullable(),
});

export const adminRejectPermissionSchema = z.object({
  admin_note: z.string().trim().min(2, 'Rejection reason is required').max(1000),
});

export const adminResolvePermissionSchema = z.object({
  admin_note: z.string().max(1000).optional().nullable(),
});

export const listPermissionsQuerySchema = z.object({
  status: z
    .enum(['all', 'pending_guard', 'needs_admin', 'assigned', 'resolved', 'rejected', 'cancelled'])
    .optional(),
  branch_id: z.string().optional(),
  permission_date: z.string().regex(dateRegex).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
