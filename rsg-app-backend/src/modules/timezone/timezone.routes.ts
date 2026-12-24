import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { sendError, sendSuccess } from '../../utils/response';
import {
  detectTimeZoneFromCoordinates,
  getActiveLocationTimeZone,
  getTimeZoneShortLabel,
  isValidIanaTimeZone,
  setLastKnownLocationTimeZone,
} from '../../utils/timezone';

const router = Router();

const detectQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
});

const activeBodySchema = z.object({
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  timeZone: z.string().trim().min(1).max(100).optional(),
});

/**
 * @openapi
 * /timezone/detect:
 *   get:
 *     tags:
 *       - Timezone
 *     summary: Detect IANA time zone offline from GPS coordinates
 *     description: >
 *       Uses offline geo-tz polygon lookup to resolve latitude and longitude to an IANA time zone
 *       (e.g. Asia/Kolkata -> IST in India, Europe/London -> GMT/BST in the UK) and updates the
 *       active operational location time zone.
 *     parameters:
 *       - in: query
 *         name: lat
 *         required: true
 *         schema:
 *           type: number
 *           example: 13.0827
 *       - in: query
 *         name: lng
 *         required: true
 *         schema:
 *           type: number
 *           example: 80.2707
 *     responses:
 *       200:
 *         description: Detected IANA time zone and DST-aware short label
 *       400:
 *         description: Invalid coordinates or time zone could not be resolved
 */
router.get('/detect', (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = detectQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return sendError(res, 'INVALID_COORDINATES', 'Valid lat and lng query parameters are required', 400);
    }

    const detected = detectTimeZoneFromCoordinates(parsed.data.lat, parsed.data.lng);
    if (!detected) {
      return sendError(
        res,
        'TIMEZONE_DETECTION_FAILED',
        'Could not determine an IANA time zone for the provided GPS coordinates',
        400
      );
    }

    setLastKnownLocationTimeZone(detected);

    return sendSuccess(
      res,
      {
        timeZone: detected,
        timezone: detected,
        timeZoneLabel: getTimeZoneShortLabel(detected),
        source: 'gps',
      },
      200
    );
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /timezone/active:
 *   get:
 *     tags:
 *       - Timezone
 *     summary: Get the current active GPS/location IANA time zone
 *     responses:
 *       200:
 *         description: Current active IANA time zone and short label
 */
router.get('/active', (_req: Request, res: Response) => {
  const active = getActiveLocationTimeZone();
  return sendSuccess(
    res,
    {
      timeZone: active,
      timezone: active,
      timeZoneLabel: active ? getTimeZoneShortLabel(active) : null,
    },
    200
  );
});

/**
 * @openapi
 * /timezone/active:
 *   post:
 *     tags:
 *       - Timezone
 *     summary: Register the caller's GPS-detected IANA time zone
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               lat:
 *                 type: number
 *                 example: 51.5074
 *               lng:
 *                 type: number
 *                 example: -0.1278
 *               timeZone:
 *                 type: string
 *                 example: Europe/London
 *     responses:
 *       200:
 *         description: Active location time zone updated
 *       400:
 *         description: Invalid coordinates or IANA time zone
 */
router.post('/active', (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = activeBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 'VALIDATION_ERROR', 'Provide valid lat/lng or an IANA timeZone', 400);
    }

    let resolved: string | null = null;
    if (typeof parsed.data.lat === 'number' && typeof parsed.data.lng === 'number') {
      resolved = detectTimeZoneFromCoordinates(parsed.data.lat, parsed.data.lng);
    }
    if (!resolved && parsed.data.timeZone && isValidIanaTimeZone(parsed.data.timeZone)) {
      resolved = parsed.data.timeZone.trim();
    }

    if (!resolved) {
      return sendError(res, 'INVALID_TIMEZONE', 'Could not resolve a valid IANA time zone', 400);
    }

    setLastKnownLocationTimeZone(resolved);

    return sendSuccess(
      res,
      {
        timeZone: resolved,
        timezone: resolved,
        timeZoneLabel: getTimeZoneShortLabel(resolved),
        source: typeof parsed.data.lat === 'number' ? 'gps' : 'client',
      },
      200
    );
  } catch (err) {
    return next(err);
  }
});

export const timezoneRoutes = router;
