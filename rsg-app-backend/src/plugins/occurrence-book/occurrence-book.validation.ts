import { z } from 'zod';

export const createEntrySchema = z.object({
  branch_id: z.string().min(1, 'Branch ID is required'),
  shift_id: z.string().optional().nullable(),
  type: z.string().min(1, 'Occurrence type is required').max(50),
  narrative: z.string().min(3, 'Narrative must be at least 3 characters'),
  time_of_event: z
    .string({ required_error: 'Time of event is required' })
    .datetime({ offset: true })
    .or(z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'Invalid event time format')),
  request_id: z.string().max(255).optional().nullable(),
});

export const correctionEntrySchema = z.object({
  correction_reason: z
    .string({ required_error: 'Reason for correction is required' })
    .min(3, 'Correction reason must be at least 3 characters')
    .max(1000),
  narrative: z.string().min(3).optional(),
  type: z.string().min(1).max(50).optional(),
  time_of_event: z
    .string()
    .datetime({ offset: true })
    .or(z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'Invalid event time format'))
    .optional(),
  request_id: z.string().max(255).optional().nullable(),
});

export const toggleReportVisibilitySchema = z.object({
  is_hidden: z.boolean({ required_error: 'is_hidden flag is required' }),
});

export const listEntriesQuerySchema = z.object({
  branch_id: z.string().optional(),
  date: z.string().optional(), // YYYY-MM-DD
  start_date: z.string().optional(),
  end_date: z.string().optional(),
  type: z.string().optional(),
  author_id: z.string().optional(),
  search: z.string().optional(),
  include_hidden: z.coerce.boolean().optional().default(true),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const handoverChecklistItemSchema = z.object({
  id: z.string().optional(),
  title: z.string().min(1, 'Item title is required'),
  completed: z.boolean().default(false),
  notes: z.string().max(500).optional().nullable(),
});

export const handoverOutstandingActionSchema = z.object({
  id: z.string().optional(),
  description: z.string().min(1, 'Action description is required'),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  status: z.enum(['open', 'resolved']).default('open'),
  notes: z.string().max(500).optional().nullable(),
});

export const createHandoverSchema = z.object({
  branch_id: z.string().min(1, 'Branch ID is required'),
  shift_id: z.string().optional().nullable(),
  incoming_guard_id: z.string().optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  checklist: z.array(handoverChecklistItemSchema).default([]),
  outstanding_actions: z.array(handoverOutstandingActionSchema).default([]),
  ack_deadline_minutes: z.coerce.number().int().min(5).max(1440).optional(),
  request_id: z.string().max(255).optional().nullable(),
});

export const acknowledgeHandoverSchema = z.object({
  acknowledgment_notes: z.string().max(1000).optional().nullable(),
  request_id: z.string().max(255).optional().nullable(),
});

export const listHandoversQuerySchema = z.object({
  branch_id: z.string().optional(),
  date: z.string().optional(),
  status: z.enum(['pending', 'acknowledged', 'overdue', 'all']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createEntryTypeSchema = z.object({
  key: z
    .string()
    .min(2)
    .max(50)
    .regex(/^[a-z0-9_-]+$/, 'Key must be lowercase letters, numbers, hyphens or underscores'),
  label: z.string().min(2, 'Label must be at least 2 characters').max(100),
  description: z.string().max(500).optional().nullable(),
  sort_order: z.coerce.number().int().default(0),
});

export const updateEntryTypeSchema = z.object({
  label: z.string().min(2).max(100).optional(),
  description: z.string().max(500).optional().nullable(),
  is_active: z.boolean().optional(),
  sort_order: z.coerce.number().int().optional(),
});

export const createHandoverTemplateSchema = z.object({
  title: z.string().min(3, 'Checklist item title must be at least 3 characters').max(255),
  description: z.string().max(500).optional().nullable(),
  is_required: z.boolean().default(true),
  sort_order: z.coerce.number().int().default(0),
});

export const updateHandoverTemplateSchema = z.object({
  title: z.string().min(3).max(255).optional(),
  description: z.string().max(500).optional().nullable(),
  is_required: z.boolean().optional(),
  is_active: z.boolean().optional(),
  sort_order: z.coerce.number().int().optional(),
});

export const updateOccurrenceSettingsSchema = z.object({
  handover_ack_timeout_minutes: z.coerce.number().int().min(5).max(1440),
});

export type CreateEntryInput = z.infer<typeof createEntrySchema>;
export type CorrectionEntryInput = z.infer<typeof correctionEntrySchema>;
export type ListEntriesQuery = z.infer<typeof listEntriesQuerySchema>;
export type CreateHandoverInput = z.infer<typeof createHandoverSchema>;
export type AcknowledgeHandoverInput = z.infer<typeof acknowledgeHandoverSchema>;
export type ListHandoversQuery = z.infer<typeof listHandoversQuerySchema>;
export type CreateEntryTypeInput = z.infer<typeof createEntryTypeSchema>;
export type UpdateEntryTypeInput = z.infer<typeof updateEntryTypeSchema>;
export type CreateHandoverTemplateInput = z.infer<typeof createHandoverTemplateSchema>;
export type UpdateHandoverTemplateInput = z.infer<typeof updateHandoverTemplateSchema>;
export type UpdateOccurrenceSettingsInput = z.infer<typeof updateOccurrenceSettingsSchema>;
