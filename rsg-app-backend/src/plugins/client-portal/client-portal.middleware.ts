import { Request, Response, NextFunction } from 'express';
import jsonwebtoken from 'jsonwebtoken';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { sendError } from '../../utils/response';
import { AppError } from '../../middleware/errorHandler';
import { ClientAuthPayload, ClientSession } from './types';

declare global {
  namespace Express {
    interface Request {
      client?: ClientSession;
    }
  }
}

/**
 * Authenticates client portal access tokens.
 * Verifies JWT signature, ensures token is a client_access token,
 * checks that the client exists, status is active, and portal_access is enabled.
 */
export async function authenticateClient(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return sendError(res, 'UNAUTHORIZED', 'Missing or malformed Authorization header', 401);
  }

  const token = authHeader.split(' ')[1];

  try {
    const payload = jsonwebtoken.verify(token, env.JWT_ACCESS_SECRET) as ClientAuthPayload;

    if (payload.type !== 'client_access' || payload.role !== 'client') {
      return sendError(
        res,
        'UNAUTHORIZED',
        'Invalid client token. Employee and manager tokens cannot access client portal APIs.',
        401
      );
    }

    // Verify client in database
    const clients: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, name, code, contact_name, contact_email, status, portal_access 
       FROM clients 
       WHERE id = ? 
       LIMIT 1`,
      payload.sub
    );

    if (!clients || clients.length === 0) {
      return sendError(res, 'UNAUTHORIZED', 'Client account not found', 401);
    }

    const client = clients[0];

    // Status checks
    if (client.status === 'inactive') {
      return sendError(
        res,
        'ACCOUNT_INACTIVE',
        'Client account is inactive. Please contact support.',
        403
      );
    }

    if (client.status === 'archived') {
      return sendError(
        res,
        'ACCOUNT_ARCHIVED',
        'Client account is archived. Portal access is disabled.',
        403
      );
    }

    // Check portal access flag
    const portalAccess = Boolean(client.portal_access ?? true);
    if (!portalAccess) {
      return sendError(
        res,
        'PORTAL_ACCESS_DISABLED',
        'Client portal access is currently disabled for this account.',
        403
      );
    }

    req.client = {
      id: client.id,
      name: client.name,
      code: client.code,
      contact_name: client.contact_name,
      contact_email: client.contact_email,
      status: client.status,
      portal_access: portalAccess,
    };

    return next();
  } catch (error: any) {
    if (error.name === 'TokenExpiredError') {
      return sendError(res, 'TOKEN_EXPIRED', 'Client access token has expired', 401);
    }
    return sendError(res, 'INVALID_TOKEN', 'Invalid or malformed client access token', 401);
  }
}

/**
 * Validates that the requested branch ID belongs strictly to the authenticated client.
 * Throws 403 Forbidden if the branch belongs to another client.
 */
export async function assertClientBranchScope(clientId: string, branchId: string): Promise<void> {
  const branch = await prisma.branch.findUnique({
    where: { id: branchId },
    select: { id: true, client_id: true },
  });

  if (!branch) {
    throw new AppError('BRANCH_NOT_FOUND', 'Requested branch was not found', 404);
  }

  if (branch.client_id !== clientId) {
    throw new AppError(
      'FORBIDDEN',
      'Access denied: this branch does not belong to your organisation.',
      403
    );
  }
}

/**
 * Authenticates client portal report endpoints.
 * Strictly allows client tokens only: any valid admin, manager, or employee token receives 403 Forbidden.
 */
export async function authenticateClientReports(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return sendError(res, 'UNAUTHORIZED', 'Missing or malformed Authorization header', 401);
  }

  const token = authHeader.split(' ')[1];

  try {
    const payload = jsonwebtoken.verify(token, env.JWT_ACCESS_SECRET) as ClientAuthPayload;

    if (payload.type !== 'client_access' || payload.role !== 'client') {
      return sendError(
        res,
        'FORBIDDEN',
        'Access denied: admin, manager, and employee tokens cannot access client portal report APIs.',
        403
      );
    }

    const clients: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, name, code, contact_name, contact_email, status, portal_access
       FROM clients
       WHERE id = ?
       LIMIT 1`,
      payload.sub
    );

    if (!clients || clients.length === 0) {
      return sendError(res, 'UNAUTHORIZED', 'Client account not found', 401);
    }

    const client = clients[0];

    if (client.status === 'inactive') {
      return sendError(
        res,
        'ACCOUNT_INACTIVE',
        'Client account is inactive. Please contact support.',
        403
      );
    }

    if (client.status === 'archived') {
      return sendError(
        res,
        'ACCOUNT_ARCHIVED',
        'Client account is archived. Portal access is disabled.',
        403
      );
    }

    const portalAccess = Boolean(client.portal_access ?? true);
    if (!portalAccess) {
      return sendError(
        res,
        'PORTAL_ACCESS_DISABLED',
        'Client portal access is currently disabled for this account.',
        403
      );
    }

    req.client = {
      id: client.id,
      name: client.name,
      code: client.code,
      contact_name: client.contact_name,
      contact_email: client.contact_email,
      status: client.status,
      portal_access: portalAccess,
    };

    return next();
  } catch (error: any) {
    if (error.name === 'TokenExpiredError') {
      return sendError(res, 'TOKEN_EXPIRED', 'Client access token has expired', 401);
    }
    return sendError(res, 'INVALID_TOKEN', 'Invalid or malformed client access token', 401);
  }
}

/**
 * Strictly allows client tokens only: missing/invalid tokens return 401 Unauthorized,
 * and valid admin, manager, or employee tokens return 403 Forbidden.
 */
export async function authenticateClientOnly(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return sendError(res, 'UNAUTHORIZED', 'Missing or malformed Authorization header', 401);
  }

  const token = authHeader.split(' ')[1];

  try {
    const payload = jsonwebtoken.verify(token, env.JWT_ACCESS_SECRET) as ClientAuthPayload;

    if (payload.type !== 'client_access' || payload.role !== 'client') {
      return sendError(
        res,
        'FORBIDDEN',
        'Access denied: admin, manager, and employee tokens cannot access this client portal API.',
        403
      );
    }

    const clients: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, name, code, contact_name, contact_email, status, portal_access
       FROM clients
       WHERE id = ?
       LIMIT 1`,
      payload.sub
    );

    if (!clients || clients.length === 0) {
      return sendError(res, 'UNAUTHORIZED', 'Client account not found', 401);
    }

    const client = clients[0];

    if (client.status === 'inactive') {
      return sendError(
        res,
        'ACCOUNT_INACTIVE',
        'Client account is inactive. Please contact support.',
        403
      );
    }

    if (client.status === 'archived') {
      return sendError(
        res,
        'ACCOUNT_ARCHIVED',
        'Client account is archived. Portal access is disabled.',
        403
      );
    }

    const portalAccess = Boolean(client.portal_access ?? true);
    if (!portalAccess) {
      return sendError(
        res,
        'PORTAL_ACCESS_DISABLED',
        'Client portal access is currently disabled for this account.',
        403
      );
    }

    req.client = {
      id: client.id,
      name: client.name,
      code: client.code,
      contact_name: client.contact_name,
      contact_email: client.contact_email,
      status: client.status,
      portal_access: portalAccess,
    };

    return next();
  } catch (error: any) {
    if (error.name === 'TokenExpiredError') {
      return sendError(res, 'TOKEN_EXPIRED', 'Client access token has expired', 401);
    }
    return sendError(res, 'INVALID_TOKEN', 'Invalid or malformed client access token', 401);
  }
}
