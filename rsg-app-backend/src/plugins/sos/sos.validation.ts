import { z } from 'zod';

export const triggerSosSchema = z.object({
  lat: z.number().min(-90).max(90, 'Latitude must be between -90 and 90'),
  lng: z.number().min(-180).max(180, 'Longitude must be between -180 and 180'),
  accuracy_m: z.number().min(0).optional().nullable(),
  device_time: z
    .string()
    .datetime({ offset: true })
    .optional()
    .or(z.string().regex(/^\d{4}-\d{2}-\d{2}T/, 'Invalid ISO date string'))
    .optional(),
  shift_id: z.string().uuid().optional().nullable(),
  branch_id: z.string().uuid().optional().nullable(),
  note: z.string().max(1000).optional().nullable(),
  request_id: z.string().max(255).optional().nullable(),
});

export const acknowledgeSosSchema = z.object({
  note: z.string().max(1000).optional().nullable(),
});

export const resolveSosSchema = z.object({
  note: z
    .string({ required_error: 'A resolution note explaining action taken is required' })
    .min(3, 'Resolution note must be at least 3 characters explaining what action was taken')
    .max(2000, 'Resolution note cannot exceed 2000 characters'),
});

export const guardUpdateSchema = z.object({
  status_type: z.enum(['safe', 'false_alarm'], {
    required_error: 'status_type must be either "safe" or "false_alarm"',
  }),
  note: z.string().max(1000).optional().nullable(),
});

export const addNoteSchema = z.object({
  note: z.string().min(1, 'Note cannot be empty').max(2000),
});

export const listSosQuerySchema = z.object({
  branch_id: z.string().optional(),
  status: z.enum(['active', 'acknowledged', 'resolved', 'all']).optional(),
  start_date: z.string().optional(),
  end_date: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type TriggerSosInput = z.infer<typeof triggerSosSchema>;
export type AcknowledgeSosInput = z.infer<typeof acknowledgeSosSchema>;
export type ResolveSosInput = z.infer<typeof resolveSosSchema>;
export type GuardUpdateInput = z.infer<typeof guardUpdateSchema>;
export type AddNoteInput = z.infer<typeof addNoteSchema>;
export type ListSosQuery = z.infer<typeof listSosQuerySchema>;
