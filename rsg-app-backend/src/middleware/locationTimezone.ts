import { Request, Response, NextFunction } from 'express';
import {
  detectTimeZoneFromCoordinates,
  hasValidCoordinates,
  isValidIanaTimeZone,
  runWithLocationTimeZone,
} from '../utils/timezone';

/**
 * Resolves the active GPS/location IANA time zone for every incoming HTTP request.
 *
 * Priority:
 * 1. Explicit GPS coordinates in the request payload (e.g. mobile check-in, check-out, patrol, SOS)
 *    resolved offline via `geo-tz` (most accurate to physical device location).
 * 2. `X-Client-Timezone` / `X-Location-Timezone` header sent by Admin Web, Client Portal, or Mobile
 *    after detecting the device's GPS location.
 *
 * Wraps `next()` in AsyncLocalStorage so all downstream services, responses, and calculations
 * automatically run in that GPS location's IANA time zone (e.g., Asia/Kolkata in India,
 * Europe/London in the UK) without changing UTC storage.
 */
export const locationTimezoneMiddleware = (
  req: Request,
  _res: Response,
  next: NextFunction
): void => {
  let detectedTz: string | null = null;

  // 1. Check GPS coordinates on write payloads (check-in/out, patrol, SOS, etc.)
  // Skip branch management routes where lat/lng belong to a branch being edited, not the caller's GPS.
  const isBranchAdminRoute =
    req.path.startsWith('/branches') || req.path.startsWith('/management/branches');

  if (!isBranchAdminRoute && req.body && typeof req.body === 'object') {
    const rawLat = req.body.lat ?? req.body.latitude;
    const rawLng = req.body.lng ?? req.body.longitude;
    if (hasValidCoordinates(rawLat, rawLng)) {
      detectedTz = detectTimeZoneFromCoordinates(Number(rawLat), Number(rawLng));
    }
  }

  // 2. Fallback to caller's GPS-detected / browser-detected IANA timezone header
  if (!detectedTz) {
    const headerVal =
      req.headers['x-client-timezone'] ??
      req.headers['x-location-timezone'] ??
      req.headers['x-timezone'];
    const rawHeader = Array.isArray(headerVal) ? headerVal[0] : headerVal;
    if (isValidIanaTimeZone(rawHeader)) {
      detectedTz = rawHeader.trim();
    }
  }

  if (detectedTz) {
    runWithLocationTimeZone(detectedTz, () => next());
    return;
  }

  next();
};
