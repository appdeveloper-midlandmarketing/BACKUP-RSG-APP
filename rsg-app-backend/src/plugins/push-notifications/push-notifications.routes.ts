import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { sendError, sendSuccess } from '../../utils/response';
import { pushNotificationsService } from './push-notifications.service';
import {
  registerPushTokenSchema,
  testPushNotificationSchema,
  unregisterPushTokenSchema,
} from './push-notifications.validation';

const router = Router();

/**
 * @openapi
 * tags:
 *   name: Push Notifications
 *   description: Device push token registration and remote push delivery for closed/backgrounded mobile apps.
 */

/**
 * @openapi
 * /push-notifications/register:
 *   post:
 *     tags:
 *       - Push Notifications
 *     summary: Register or refresh an Expo push token for the authenticated user
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - token
 *             properties:
 *               token:
 *                 type: string
 *                 example: ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]
 *               platform:
 *                 type: string
 *                 enum: [android, ios, web]
 *               device_name:
 *                 type: string
 *               request_id:
 *                 type: string
 *     responses:
 *       200:
 *         description: Push token registered
 *       400:
 *         description: Validation error
 *       401:
 *         description: Unauthorized
 */
router.post('/register', authenticate, async (req, res, next) => {
  try {
    const parsed = registerPushTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(
        res,
        'VALIDATION_ERROR',
        parsed.error.errors[0]?.message || 'Invalid push token payload',
        400
      );
    }

    const result = await pushNotificationsService.registerToken(req.user!.id, parsed.data);
    return sendSuccess(res, result);
  } catch (error) {
    return next(error);
  }
});

/**
 * @openapi
 * /push-notifications/unregister:
 *   post:
 *     tags:
 *       - Push Notifications
 *     summary: Unregister a device push token on logout
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - token
 *             properties:
 *               token:
 *                 type: string
 *               request_id:
 *                 type: string
 *     responses:
 *       200:
 *         description: Push token unregistered
 *       400:
 *         description: Validation error
 *       401:
 *         description: Unauthorized
 */
router.post('/unregister', authenticate, async (req, res, next) => {
  try {
    const parsed = unregisterPushTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(
        res,
        'VALIDATION_ERROR',
        parsed.error.errors[0]?.message || 'Invalid push token payload',
        400
      );
    }

    const result = await pushNotificationsService.unregisterToken(req.user!.id, parsed.data);
    return sendSuccess(res, result);
  } catch (error) {
    return next(error);
  }
});

/**
 * @openapi
 * /push-notifications/test:
 *   post:
 *     tags:
 *       - Push Notifications
 *     summary: Send a test remote push notification to the authenticated user's registered devices
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               title:
 *                 type: string
 *               body:
 *                 type: string
 *               request_id:
 *                 type: string
 *     responses:
 *       200:
 *         description: Test push dispatched
 *       401:
 *         description: Unauthorized
 */
router.post('/test', authenticate, async (req, res, next) => {
  try {
    const parsed = testPushNotificationSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return sendError(
        res,
        'VALIDATION_ERROR',
        parsed.error.errors[0]?.message || 'Invalid test push payload',
        400
      );
    }

    const result = await pushNotificationsService.sendTestPush(req.user!.id, parsed.data);
    return sendSuccess(res, result);
  } catch (error) {
    return next(error);
  }
});

export default router;
