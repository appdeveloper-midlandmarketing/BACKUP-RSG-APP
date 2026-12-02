import { z } from 'zod';

export const createCategorySchema = z.object({
  name: z.string().min(2, 'Category name must be at least 2 characters').max(100),
  description: z.string().max(1000).optional().nullable(),
  default_severity: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
  is_active: z.boolean().default(true),
});

export const updateCategorySchema = z.object({
  name: z.string().min(2).max(100).optional(),
  description: z.string().max(1000).optional().nullable(),
  default_severity: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  is_active: z.boolean().optional(),
});

export const createIncidentSchema = z.object({
  title: z.string().min(3, 'Incident title must be at least 3 characters').max(255),
  category_id: z.string().min(1, 'Category is required'),
  severity: z.enum(['low', 'medium', 'high', 'critical'], {
    required_error: 'Severity level is required (low, medium, high, critical)',
  }),
  description: z.string().min(5, 'Detailed description is required (min 5 characters)'),
  location_name: z.string().min(2, 'Location description is required (e.g. North Gate)'),
  lat: z.coerce.number().min(-90).max(90).optional().nullable(),
  lng: z.coerce.number().min(-180).max(180).optional().nullable(),
  time_of_event: z
    .string({ required_error: 'Time of the event is required' })
    .datetime({ offset: true })
    .or(z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'Invalid date format')),
  actions_taken: z.string().min(2, 'Actions taken must be documented'),
  witnesses: z.string().max(2000).optional().nullable(),
  branch_id: z.string().optional().nullable(),
  shift_id: z.string().optional().nullable(),
  status: z.enum(['draft', 'submitted']).default('submitted'),
  request_id: z.string().max(255).optional().nullable(),
});

export const updateIncidentSchema = z.object({
  title: z.string().min(3).max(255).optional(),
  category_id: z.string().optional(),
  severity: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  description: z.string().min(5).optional(),
  location_name: z.string().min(2).optional(),
  lat: z.coerce.number().min(-90).max(90).optional().nullable(),
  lng: z.coerce.number().min(-180).max(180).optional().nullable(),
  time_of_event: z.string().optional(),
  actions_taken: z.string().min(2).optional(),
  witnesses: z.string().max(2000).optional().nullable(),
  status: z.enum(['draft', 'submitted']).optional(),
});

export const reviewIncidentSchema = z.object({
  notes: z.string().max(2000).optional().nullable(),
});

export const approveIncidentSchema = z.object({
  notes: z.string().max(2000).optional().nullable(),
});

export const closeIncidentSchema = z.object({
  notes: z
    .string({ required_error: 'Closing notes detailing final actions are required' })
    .min(3, 'Closing notes must be at least 3 characters'),
});

export const listIncidentsQuerySchema = z.object({
  branch_id: z.string().optional(),
  category_id: z.string().optional(),
  severity: z.enum(['low', 'medium', 'high', 'critical', 'all']).optional(),
  status: z.enum(['draft', 'submitted', 'reviewed', 'approved', 'closed', 'all']).optional(),
  start_date: z.string().optional(),
  end_date: z.string().optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type CreateIncidentInput = z.infer<typeof createIncidentSchema>;
export type UpdateIncidentInput = z.infer<typeof updateIncidentSchema>;
export type ReviewIncidentInput = z.infer<typeof reviewIncidentSchema>;
export type ApproveIncidentInput = z.infer<typeof approveIncidentSchema>;
export type CloseIncidentInput = z.infer<typeof closeIncidentSchema>;
export type ListIncidentsQuery = z.infer<typeof listIncidentsQuerySchema>;
