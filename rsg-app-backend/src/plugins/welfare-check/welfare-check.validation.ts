import { z } from 'zod';

export const updateShiftSettingsSchema = z.object({
  enabled: z.boolean({ required_error: 'enabled boolean is required' }),
  interval_minutes: z
    .number({ required_error: 'interval_minutes is required' })
    .int('interval_minutes must be an integer')
    .min(5, 'Minimum interval is 5 minutes')
    .max(720, 'Maximum interval is 720 minutes (12 hours)'),
});

export type UpdateShiftSettingsInput = z.infer<typeof updateShiftSettingsSchema>;

export const respondCheckSchema = z.object({
  check_id: z.string().optional(),
  status: z.string().refine((val) => val === 'I AM SAFE' || val === 'answered', {
    message: 'Status response must be "I AM SAFE"',
  }),
  lat: z.number().min(-90).max(90).optional().nullable(),
  lng: z.number().min(-180).max(180).optional().nullable(),
  accuracy_m: z.number().min(0).optional().nullable(),
  device_time: z.string().optional().nullable(),
  request_id: z.string({ required_error: 'request_id is required for idempotency' }).min(1),
});

export type RespondCheckInput = z.infer<typeof respondCheckSchema>;

export const resolveAlertSchema = z.object({
  resolution_note: z
    .string({ required_error: 'resolution_note is required' })
    .trim()
    .min(2, 'Resolution note must be at least 2 characters')
    .max(1000, 'Resolution note cannot exceed 1000 characters'),
  request_id: z.string().optional(),
});

export type ResolveAlertInput = z.infer<typeof resolveAlertSchema>;

export const listChecksQuerySchema = z.object({
  branch_id: z.string().optional(),
  shift_id: z.string().optional(),
  user_id: z.string().optional(),
  attendance_id: z.string().optional(),
  status: z.enum(['pending', 'answered', 'missed']).optional(),
  start_date: z.string().optional(),
  end_date: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListChecksQuery = z.infer<typeof listChecksQuerySchema>;
