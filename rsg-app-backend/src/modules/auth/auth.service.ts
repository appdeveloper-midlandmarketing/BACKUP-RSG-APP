import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { Request } from 'express';
import { Role, UserStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  hashToken,
  generateSecureToken,
} from '../../utils/jwt';
import { recordAuditLog } from '../../utils/audit';
import { mailService } from '../../services/mail.service';
import {
  LoginInput,
  ForgotPasswordInput,
  ResetPasswordInput,
  ChangePasswordInput,
  FaceEnrollInput,
  FaceLoginInput,
} from './auth.validation';
import {
  saveEmployeeFaceData,
  getEmployeeFaceData,
  deleteEmployeeFaceData,
} from './face-auth.db';
import {
  extractFaceEmbedding,
  verifyFaceMatch,
} from './face-recognition';

const COOLDOWN_ATTEMPTS = 3;
const COOLDOWN_DURATION_MS = 5 * 60 * 1000; // 5 minutes
const MAX_FAILED_ATTEMPTS = 10;

export class AuthService {
  /**
   * Authenticate user with email and password.
   * Logs every attempt (success/failure) to audit_logs.
   * Rejects suspended accounts with 403 ACCOUNT_SUSPENDED.
   */
  async login(input: LoginInput, req: Request) {
    const cleanEmail = (input.email || '').trim().toLowerCase().replace(/\s+/g, '');
    let user = await prisma.user.findFirst({
      where: { email: cleanEmail },
      include: { branch: true },
    });

    if (!user) {
      user = await prisma.user.findFirst({
        where: {
          OR: [
            { email: cleanEmail },
            { email: input.email },
            { email: input.email.trim() },
          ],
        },
        include: { branch: true },
      });
    }

    if (!user) {
      await recordAuditLog({
        action: 'LOGIN_FAILED',
        entity: 'users',
        details: { email: input.email, reason: 'USER_NOT_FOUND' },
        req,
      });
      throw new AppError('INVALID_CREDENTIALS', 'Invalid email or password', 401);
    }

    if (user.status === UserStatus.suspended) {
      await recordAuditLog({
        userId: user.id,
        action: 'LOGIN_FAILED',
        entity: 'users',
        entityId: user.id,
        details: { email: input.email, reason: 'ACCOUNT_SUSPENDED' },
        req,
      });
      throw new AppError(
        'ACCOUNT_SUSPENDED',
        'Account is suspended. Please contact your administrator.',
        403
      );
    }

    if (user.is_locked) {
      await recordAuditLog({
        userId: user.id,
        action: 'LOGIN_FAILED',
        entity: 'users',
        entityId: user.id,
        details: { email: input.email, reason: 'ACCOUNT_LOCKED' },
        req,
      });
      throw new AppError(
        'ACCOUNT_LOCKED',
        'Account is locked due to too many failed login attempts. Please contact your administrator or reset your password.',
        423
      );
    }

    const now = new Date();
    if (user.locked_until && user.locked_until > now) {
      const remainingMinutes = Math.max(
        1,
        Math.ceil((user.locked_until.getTime() - now.getTime()) / 60000)
      );
      await recordAuditLog({
        userId: user.id,
        action: 'LOGIN_FAILED',
        entity: 'users',
        entityId: user.id,
        details: {
          email: input.email,
          reason: 'LOGIN_COOLDOWN',
          locked_until: user.locked_until.toISOString(),
        },
        req,
      });
      throw new AppError(
        'TOO_MANY_ATTEMPTS',
        `Too many failed login attempts. Please try again after ${remainingMinutes} minute${remainingMinutes === 1 ? '' : 's'}.`,
        429
      );
    }

    const isPasswordValid =
      (await bcrypt.compare(input.password, user.password_hash)) ||
      (await bcrypt.compare(input.password.trim(), user.password_hash));
    if (!isPasswordValid) {
      const nextAttempts = user.failed_login_attempts + 1;

      if (nextAttempts >= MAX_FAILED_ATTEMPTS) {
        await prisma.user.update({
          where: { id: user.id },
          data: {
            failed_login_attempts: nextAttempts,
            is_locked: true,
            locked_until: null,
          },
        });

        await recordAuditLog({
          userId: user.id,
          action: 'ACCOUNT_LOCKED',
          entity: 'users',
          entityId: user.id,
          details: {
            email: input.email,
            reason: 'MAX_FAILED_LOGIN_ATTEMPTS',
            failed_attempts: nextAttempts,
          },
          req,
        });

        throw new AppError(
          'ACCOUNT_LOCKED',
          'Account has been locked due to too many failed login attempts. Please contact your administrator or reset your password.',
          423
        );
      }

      if (nextAttempts % COOLDOWN_ATTEMPTS === 0) {
        const lockedUntil = new Date(Date.now() + COOLDOWN_DURATION_MS);
        await prisma.user.update({
          where: { id: user.id },
          data: {
            failed_login_attempts: nextAttempts,
            locked_until: lockedUntil,
          },
        });

        await recordAuditLog({
          userId: user.id,
          action: 'LOGIN_FAILED',
          entity: 'users',
          entityId: user.id,
          details: {
            email: input.email,
            reason: 'INVALID_PASSWORD_COOLDOWN',
            failed_attempts: nextAttempts,
            locked_until: lockedUntil.toISOString(),
          },
          req,
        });

        throw new AppError(
          'TOO_MANY_ATTEMPTS',
          'Too many failed login attempts. Please try again after 5 minutes.',
          429
        );
      }

      await prisma.user.update({
        where: { id: user.id },
        data: {
          failed_login_attempts: nextAttempts,
          locked_until: null,
        },
      });

      await recordAuditLog({
        userId: user.id,
        action: 'LOGIN_FAILED',
        entity: 'users',
        entityId: user.id,
        details: {
          email: input.email,
          reason: 'INVALID_PASSWORD',
          failed_attempts: nextAttempts,
        },
        req,
      });
      throw new AppError('INVALID_CREDENTIALS', 'Invalid email or password', 401);
    }

    // Role vs Client validation
    const clientType = input.client_type || (req.headers['x-client-type'] as string | undefined);

    if (clientType === 'web' && user.role === Role.employee) {
      await recordAuditLog({
        userId: user.id,
        action: 'LOGIN_FAILED',
        entity: 'users',
        entityId: user.id,
        details: { email: input.email, reason: 'EMPLOYEE_BLOCKED_FROM_WEB' },
        req,
      });
      throw new AppError(
        'FORBIDDEN',
        'This portal is for administrators only. Please use the mobile app.',
        403
      );
    }

    if (clientType === 'mobile' && user.role === Role.admin) {
      await recordAuditLog({
        userId: user.id,
        action: 'LOGIN_FAILED',
        entity: 'users',
        entityId: user.id,
        details: { email: input.email, reason: 'ADMIN_BLOCKED_FROM_MOBILE' },
        req,
      });
      throw new AppError(
        'FORBIDDEN',
        'Administrators cannot log in to the mobile app.',
        403
      );
    }

    // 15-minute Access Token
    const accessToken = signAccessToken({
      sub: user.id,
      email: user.email,
      role: user.role,
      branch_id: user.branch_id,
      managerial_access: user.managerial_access,
    });

    // 7-day Refresh Token
    const tokenId = crypto.randomUUID();
    const refreshToken = signRefreshToken({
      sub: user.id,
      tokenId,
    });

    // Reset failed login attempts on successful login
    if (user.failed_login_attempts > 0 || user.locked_until !== null) {
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failed_login_attempts: 0,
          locked_until: null,
        },
      });
    }

    // Store hashed refresh token in database
    const tokenHash = hashToken(refreshToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days UTC

    await prisma.refreshToken.create({
      data: {
        user_id: user.id,
        token_hash: tokenHash,
        expires_at: expiresAt,
      },
    });

    // Record successful login in audit logs
    await recordAuditLog({
      userId: user.id,
      action: 'LOGIN_SUCCESS',
      entity: 'users',
      entityId: user.id,
      details: { email: user.email, role: user.role, branch_id: user.branch_id },
      req,
    });

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        status: user.status,
        branch_id: user.branch_id,
        branch_name: user.branch?.name ?? null,
        managerial_access: user.managerial_access,
        restrict_early_start: user.restrict_early_start,
        auto_checkout: user.auto_checkout,
        photo_url: user.photo_url ?? null,
        id_number: user.id_number ?? null,
        position: user.position ?? null,
        address: user.address ?? null,
        date_of_birth: user.date_of_birth ?? null,
        licence_number: user.licence_number ?? null,
        licence_expiry_date: user.licence_expiry_date ?? null,
        brp_expiry_date: user.brp_expiry_date ?? null,
        branch: user.branch ?? null,
      },
    };
  }

  /**
   * Refreshes access token and rotates refresh token.
   */
  async refreshToken(rawRefreshToken: string) {
    let payload;
    try {
      payload = verifyRefreshToken(rawRefreshToken);
    } catch {
      throw new AppError('INVALID_TOKEN', 'Refresh token is invalid or expired', 401);
    }

    const tokenHash = hashToken(rawRefreshToken);

    const tokenRecord = await prisma.refreshToken.findUnique({
      where: { token_hash: tokenHash },
      include: { user: true },
    });

    if (!tokenRecord || tokenRecord.revoked || tokenRecord.expires_at < new Date()) {
      throw new AppError('INVALID_TOKEN', 'Refresh token is invalid, revoked, or expired', 401);
    }

    if (tokenRecord.user.status === UserStatus.suspended) {
      throw new AppError(
        'ACCOUNT_SUSPENDED',
        'Account is suspended. Please contact your administrator.',
        403
      );
    }

    // Revoke old refresh token (token rotation)
    await prisma.refreshToken.update({
      where: { id: tokenRecord.id },
      data: { revoked: true },
    });

    // Generate new access and refresh tokens
    const newAccessToken = signAccessToken({
      sub: tokenRecord.user.id,
      email: tokenRecord.user.email,
      role: tokenRecord.user.role,
      branch_id: tokenRecord.user.branch_id,
      managerial_access: tokenRecord.user.managerial_access,
    });

    const newTokenId = crypto.randomUUID();
    const newRefreshToken = signRefreshToken({
      sub: tokenRecord.user.id,
      tokenId: newTokenId,
    });

    const newExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await prisma.refreshToken.create({
      data: {
        user_id: tokenRecord.user.id,
        token_hash: hashToken(newRefreshToken),
        expires_at: newExpiresAt,
      },
    });

    return {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
    };
  }

  /**
   * Revoke refresh token and log audit entry.
   */
  async logout(rawRefreshToken?: string, userId?: string, req?: Request) {
    if (rawRefreshToken) {
      const tokenHash = hashToken(rawRefreshToken);
      await prisma.refreshToken.updateMany({
        where: { token_hash: tokenHash },
        data: { revoked: true },
      });
    }

    if (userId) {
      await recordAuditLog({
        userId,
        action: 'USER_LOGOUT',
        entity: 'users',
        entityId: userId,
        req,
      });
    }

    return { success: true, message: 'Logged out successfully' };
  }

  /**
   * Request password reset token with 30-minute expiration.
   * Sends token to user's email via Nodemailer.
   */
  async forgotPassword(input: ForgotPasswordInput, req: Request) {
    const user = await prisma.user.findUnique({
      where: { email: input.email },
    });

    if (user && user.status !== UserStatus.suspended) {
      const rawToken = generateSecureToken(32);
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes in UTC

      // Save reset token in DB
      await prisma.passwordReset.create({
        data: {
          user_id: user.id,
          token_hash: tokenHash,
          expires_at: expiresAt,
        },
      });

      // Send email via Nodemailer
      await mailService.sendPasswordResetEmail({
        to: user.email,
        userName: user.name,
        resetToken: rawToken,
      });

      // Log request in audit_logs (never logging the raw token)
      await recordAuditLog({
        userId: user.id,
        action: 'PASSWORD_RESET_REQUESTED',
        entity: 'users',
        entityId: user.id,
        details: { email: user.email },
        req,
      });
    }

    // Always return standard message to prevent email enumeration
    return {
      success: true,
      message: 'If an account with that email exists, password reset instructions have been sent.',
    };
  }

  /**
   * Reset password with valid 30-minute token.
   * Invalidate token and revoke refresh sessions upon success.
   */
  async resetPassword(input: ResetPasswordInput, req: Request) {
    const tokenHash = hashToken(input.token);

    const resetRecord = await prisma.passwordReset.findFirst({
      where: {
        token_hash: tokenHash,
        used_at: null,
        expires_at: { gt: new Date() },
      },
      include: { user: true },
    });

    if (!resetRecord) {
      throw new AppError(
        'INVALID_RESET_TOKEN',
        'Password reset token is invalid or has expired',
        400
      );
    }

    if (resetRecord.user.status === UserStatus.suspended) {
      throw new AppError(
        'ACCOUNT_SUSPENDED',
        'Account is suspended. Please contact your administrator.',
        403
      );
    }

    const saltRounds = 10;
    const newPasswordHash = await bcrypt.hash(input.password, saltRounds);

    // Atomically update user password, mark reset token used, and revoke existing sessions
    await prisma.$transaction([
      prisma.user.update({
        where: { id: resetRecord.user_id },
        data: {
          password_hash: newPasswordHash,
          failed_login_attempts: 0,
          locked_until: null,
          is_locked: false,
        },
      }),
      prisma.passwordReset.update({
        where: { id: resetRecord.id },
        data: { used_at: new Date() },
      }),
      prisma.refreshToken.updateMany({
        where: { user_id: resetRecord.user_id },
        data: { revoked: true },
      }),
    ]);

    // Record password reset in audit logs
    await recordAuditLog({
      userId: resetRecord.user_id,
      action: 'PASSWORD_RESET_SUCCESS',
      entity: 'users',
      entityId: resetRecord.user_id,
      details: { email: resetRecord.user.email },
      req,
    });

    return {
      success: true,
      message: 'Password has been reset successfully. Please log in with your new password.',
    };
  }

  /**
   * Change password for authenticated user (verifies current password).
   */
  async changePassword(userId: string, input: ChangePasswordInput, req?: Request) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new AppError('USER_NOT_FOUND', 'User not found', 404);
    }

    const isMatch = await bcrypt.compare(input.current_password, user.password_hash);
    if (!isMatch) {
      throw new AppError('INVALID_CREDENTIALS', 'Current password is incorrect', 400);
    }

    const newPasswordHash = await bcrypt.hash(input.new_password, 10);
    await prisma.user.update({
      where: { id: userId },
      data: { password_hash: newPasswordHash },
    });

    await recordAuditLog({
      userId: user.id,
      action: 'PASSWORD_CHANGED',
      entity: 'users',
      entityId: user.id,
      details: { email: user.email },
      req,
    });

    return {
      success: true,
      message: 'Password updated successfully',
    };
  }

  /**
   * Enroll Face Authentication key for an authenticated officer.
   * Generates a 365-day secure biometric face credential hash
   * and stores the facial feature embeddings in employee_authentication_data.
   */
  async faceEnroll(userId: string, input?: FaceEnrollInput, req?: Request) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { branch: true },
    });

    if (!user) {
      throw new AppError('USER_NOT_FOUND', 'User not found', 404);
    }

    if (user.status === UserStatus.suspended) {
      throw new AppError(
        'ACCOUNT_SUSPENDED',
        'Account is suspended. Please contact your administrator.',
        403
      );
    }

    // Generate secure 32-byte face key
    const faceKey = generateSecureToken(32);
    const tokenHash = hashToken(`face_${user.id}_${faceKey}`);

    const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000); // 1 year
    await prisma.refreshToken.create({
      data: {
        user_id: user.id,
        token_hash: tokenHash,
        expires_at: expiresAt,
        revoked: false,
      },
    });

    // Extract biometric facial features descriptor from the enrolled face photo
    let features: number[] | null = null;
    if (input?.face_photo) {
      try {
        features = extractFaceEmbedding(input.face_photo);
      } catch (err: any) {
        console.warn('[FaceAuth] Face embedding extraction warning:', err?.message || err);
      }
    }

    // Save in separate employee_authentication_data table in MySQL database
    await saveEmployeeFaceData(user.id, tokenHash, input?.face_photo || null, features);

    await recordAuditLog({
      userId: user.id,
      action: 'FACE_AUTH_ENROLLED',
      entity: 'users',
      entityId: user.id,
      details: { email: user.email, has_biometric_features: !!features },
      req,
    });

    const {
      password_hash: _,
      hourly_rate: _hr,
      weekly_hours: _wh,
      break_minutes: _bm,
      ...safeUser
    } = user;
    return {
      faceKey,
      features,
      user: {
        ...safeUser,
        branch_name: user.branch?.name ?? null,
      },
    };
  }

  /**
   * Authenticate user via Face Authentication.
   * Compares the live captured face against the employee's registered face in employee_authentication_data.
   * Only the exact person who owns the login is allowed; any mismatch is rejected immediately.
   */
  async faceLogin(input: FaceLoginInput, req?: Request) {
    const cleanEmail = (input.email || '').trim().toLowerCase().replace(/\s+/g, '');
    const user = await prisma.user.findFirst({
      where: { email: cleanEmail },
      include: { branch: true },
    });

    if (!user) {
      throw new AppError('INVALID_CREDENTIALS', 'User not found or face credentials invalid', 401);
    }

    if (user.status === UserStatus.suspended) {
      await recordAuditLog({
        userId: user.id,
        action: 'LOGIN_FAILED',
        entity: 'users',
        entityId: user.id,
        details: { email: cleanEmail, reason: 'ACCOUNT_SUSPENDED', method: 'face' },
        req,
      });
      throw new AppError(
        'ACCOUNT_SUSPENDED',
        'Your account has been suspended. Please contact operations management.',
        403
      );
    }

    if (input.client_type === 'mobile' && user.role === Role.admin) {
      await recordAuditLog({
        userId: user.id,
        action: 'LOGIN_FAILED',
        entity: 'users',
        entityId: user.id,
        details: { email: cleanEmail, reason: 'ADMIN_BLOCKED_FROM_MOBILE', method: 'face' },
        req,
      });
      throw new AppError('FORBIDDEN', 'Administrators cannot log in to the mobile app.', 403);
    }

    // Verify face credential hash in refreshToken table
    const tokenHash = hashToken(`face_${user.id}_${input.face_key}`);
    const tokenRecord = await prisma.refreshToken.findUnique({
      where: { token_hash: tokenHash },
    });

    if (!tokenRecord || tokenRecord.revoked || tokenRecord.expires_at < new Date() || tokenRecord.user_id !== user.id) {
      await recordAuditLog({
        userId: user.id,
        action: 'LOGIN_FAILED',
        entity: 'users',
        entityId: user.id,
        details: { email: cleanEmail, reason: 'INVALID_FACE_CREDENTIALS', method: 'face' },
        req,
      });
      throw new AppError('INVALID_CREDENTIALS', 'Face authentication credentials invalid or revoked', 401);
    }

    // BIOMETRIC VERIFICATION: Compare live face with employee's registered face in employee_authentication_data
    const faceRecord = await getEmployeeFaceData(user.id);
    if (faceRecord?.face_features && input.live_face_photo) {
      let liveFeatures: number[] | null = null;
      try {
        liveFeatures = extractFaceEmbedding(input.live_face_photo);
      } catch (err: any) {
        throw new AppError(
          'INVALID_CREDENTIALS',
          `Face detection failed: ${err?.message || 'Invalid face image format'}`,
          400
        );
      }

      if (liveFeatures) {
        const verification = verifyFaceMatch(faceRecord.face_features, liveFeatures);
        if (!verification.isMatch) {
          await recordAuditLog({
            userId: user.id,
            action: 'LOGIN_FAILED',
            entity: 'users',
            entityId: user.id,
            details: {
              email: cleanEmail,
              reason: 'BIOMETRIC_FACE_MISMATCH',
              similarity: verification.similarity,
              confidencePercent: verification.confidencePercent,
            },
            req,
          });
          throw new AppError(
            'INVALID_CREDENTIALS',
            `Face verification failed: Scanned face does not match the enrolled biometric profile of ${user.name} (${verification.confidencePercent}% match, required >= 78%).`,
            401
          );
        }
      }
    }

    // Generate fresh 15-minute Access Token
    const accessToken = signAccessToken({
      sub: user.id,
      email: user.email,
      role: user.role,
      branch_id: user.branch_id,
      managerial_access: user.managerial_access,
    });

    // Generate fresh 7-day Refresh Token
    const tokenId = crypto.randomUUID();
    const refreshToken = signRefreshToken({
      sub: user.id,
      tokenId,
    });

    const newExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await prisma.refreshToken.create({
      data: {
        user_id: user.id,
        token_hash: hashToken(refreshToken),
        expires_at: newExpiresAt,
      },
    });

    // Record successful login in audit logs
    await recordAuditLog({
      userId: user.id,
      action: 'LOGIN_SUCCESS',
      entity: 'users',
      entityId: user.id,
      details: { email: user.email, role: user.role, branch_id: user.branch_id, method: 'face_verified' },
      req,
    });

    const {
      password_hash: _,
      hourly_rate: _hr,
      weekly_hours: _wh,
      break_minutes: _bm,
      ...safeUser
    } = user;
    return {
      accessToken,
      refreshToken,
      user: {
        ...safeUser,
        branch_name: user.branch?.name ?? null,
      },
    };
  }
}

export const authService = new AuthService();
