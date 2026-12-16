import { z } from 'zod';

export const registerPushTokenSchema = z.object({
  token: z
    .string()
    .trim()
    .min(10, 'Push token is required')
    .max(255, 'Push token is too long')
    .refine(
      (val) => val.startsWith('ExponentPushToken[') || val.startsWith('ExpoPushToken['),
      'Token must be a valid Expo push token'
    ),
  platform: z.enum(['android', 'ios', 'web']).default('android'),
  device_name: z.string().trim().max(120).optional().nullable(),
  request_id: z.string().trim().min(1).max(255).optional(),
});

export const unregisterPushTokenSchema = z.object({
  token: z.string().trim().min(10).max(255),
  request_id: z.string().trim().min(1).max(255).optional(),
});

export const testPushNotificationSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  body: z.string().trim().min(1).max(300).optional(),
  request_id: z.string().trim().min(1).max(255).optional(),
});

export type RegisterPushTokenInput = z.infer<typeof registerPushTokenSchema>;
export type UnregisterPushTokenInput = z.infer<typeof unregisterPushTokenSchema>;
export type TestPushNotificationInput = z.infer<typeof testPushNotificationSchema>;
