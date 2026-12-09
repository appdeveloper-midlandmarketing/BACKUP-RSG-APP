import { Request } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env';
import { verifyAccessToken } from '../utils/jwt';
import { sendError } from '../utils/response';

const isProduction = env.NODE_ENV === 'production';

/**
 * Keys authenticated traffic per verified user ID so multiple guards/managers
 * behind the same site Wi-Fi/NAT IP do not exhaust each other's quota.
 * Unauthenticated or invalid-token requests fall back to client IP.
 */
function globalKeyGenerator(req: Request): string {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      try {
        const payload = verifyAccessToken(token);
        if (payload?.sub) {
          return `user:${payload.sub}`;
        }
      } catch {
        // Invalid or expired token -> fall back to IP bucket
      }
    }
  }
  return `ip:${req.ip || req.socket?.remoteAddress || 'unknown'}`;
}

export const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: isProduction ? 1500 : 5000,
  keyGenerator: globalKeyGenerator,
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
  skip: () => env.NODE_ENV === 'test',
  handler: (_req, res) => {
    sendError(res, 'RATE_LIMIT_EXCEEDED', 'Too many requests, please try again later.', 429);
  },
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: isProduction ? 10 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => env.NODE_ENV === 'test',
  handler: (_req, res) => {
    sendError(
      res,
      'RATE_LIMIT_EXCEEDED',
      'Too many authentication attempts. Please wait 15 minutes before trying again.',
      429
    );
  },
});

