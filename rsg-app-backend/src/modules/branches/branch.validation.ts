import { z } from 'zod';
import { isValidIanaTimeZone } from '../../utils/timezone';

const ianaTimeZoneSchema = z
  .string()
  .trim()
  .min(1, 'Time zone cannot be empty')
  .max(100, 'Time zone is too long')
  .refine((val) => isValidIanaTimeZone(val), {
    message: 'Invalid IANA time zone (e.g. Asia/Kolkata, Europe/London, America/New_York)',
  });

export const detectTimezoneQuerySchema = z.object({
  lat: z.coerce
    .number({ invalid_type_error: 'Latitude must be a number' })
    .min(-90, 'Latitude must be between -90 and 90')
    .max(90, 'Latitude must be between -90 and 90'),
  lng: z.coerce
    .number({ invalid_type_error: 'Longitude must be a number' })
    .min(-180, 'Longitude must be between -180 and 180')
    .max(180, 'Longitude must be between -180 and 180'),
});

export type DetectTimezoneQuery = z.infer<typeof detectTimezoneQuerySchema>;

export const createBranchSchema = z.object({
  client_id: z.string().trim().optional(),
  name: z
    .string({ required_error: 'Branch name is required' })
    .trim()
    .min(2, 'Branch name must be at least 2 characters')
    .max(150, 'Branch name cannot exceed 150 characters'),
  address: z
    .string()
    .trim()
    .max(1000, 'Address is too long (maximum 1000 characters)')
    .optional()
    .nullable(),
  lat: z
    .number({ required_error: 'Latitude is required' })
    .min(-90, 'Latitude must be between -90 and 90')
    .max(90, 'Latitude must be between -90 and 90'),
  lng: z
    .number({ required_error: 'Longitude is required' })
    .min(-180, 'Longitude must be between -180 and 180')
    .max(180, 'Longitude must be between -180 and 180'),
  radius_m: z.number().min(5, 'Radius must be at least 5 metres').default(100),
  timezone: ianaTimeZoneSchema.optional(),
  timeZone: ianaTimeZoneSchema.optional(),
  is_active: z.boolean().default(true),
});

export type CreateBranchInput = z.infer<typeof createBranchSchema>;

export const updateBranchSchema = z.object({
  client_id: z.string().trim().optional(),
  name: z
    .string()
    .trim()
    .min(2, 'Branch name must be at least 2 characters')
    .max(150, 'Branch name cannot exceed 150 characters')
    .optional(),
  address: z
    .string()
    .trim()
    .max(1000, 'Address is too long (maximum 1000 characters)')
    .optional()
    .nullable(),
  lat: z
    .number()
    .min(-90, 'Latitude must be between -90 and 90')
    .max(90, 'Latitude must be between -90 and 90')
    .optional(),
  lng: z
    .number()
    .min(-180, 'Longitude must be between -180 and 180')
    .max(180, 'Longitude must be between -180 and 180')
    .optional(),
  radius_m: z.number().min(5, 'Radius must be at least 5 metres').optional(),
  timezone: ianaTimeZoneSchema.optional(),
  timeZone: ianaTimeZoneSchema.optional(),
  confirm_timezone_change: z.boolean().optional(),
  is_active: z.boolean().optional(),
});

export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;

export const listBranchesQuerySchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(10),
  search: z.string().trim().optional(),
  client_id: z.string().trim().optional(),
  is_active: z
    .enum(['true', 'false', 'all'])
    .optional()
    .transform((val) => {
      if (val === 'true') return true;
      if (val === 'false') return false;
      return undefined;
    }),
});

export type ListBranchesQuery = z.infer<typeof listBranchesQuerySchema>;

export const deleteBranchSchema = z.object({
  reason: z.string().trim().max(500).optional().nullable(),
});

export type DeleteBranchInput = z.infer<typeof deleteBranchSchema>;

export const branchHistoryQuerySchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(500).default(50),
  client_id: z.string().trim().optional(),
  search: z.string().trim().optional(),
});

export type BranchHistoryQuery = z.infer<typeof branchHistoryQuerySchema>;
