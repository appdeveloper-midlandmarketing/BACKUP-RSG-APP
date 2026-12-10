import { Request, Response, NextFunction } from 'express';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { authService } from './auth.service';
import { sendSuccess } from '../../utils/response';
import {
  loginSchema,
  refreshTokenSchema,
  logoutSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  faceEnrollSchema,
  faceLoginSchema,
} from './auth.validation';

export const loginHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const input = loginSchema.parse(req.body);
    const result = await authService.login(input, req);
    return sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
};

export const refreshHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const input = refreshTokenSchema.parse(req.body);
    const result = await authService.refreshToken(input.refreshToken);
    return sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
};

export const logoutHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const input = logoutSchema.parse(req.body);
    const result = await authService.logout(input.refreshToken, req.user?.id, req);
    return sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
};

export const forgotPasswordHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const input = forgotPasswordSchema.parse(req.body);
    const result = await authService.forgotPassword(input, req);
    return sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
};

export const resetPasswordHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const input = resetPasswordSchema.parse(req.body);
    const result = await authService.resetPassword(input, req);
    return sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
};

export const getProfileHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      include: { branch: true },
    });
    if (!user) {
      throw new AppError('USER_NOT_FOUND', 'User account not found', 404);
    }
    const {
      password_hash: _,
      hourly_rate: _hr,
      weekly_hours: _wh,
      break_minutes: _bm,
      ...safeUser
    } = user;
    return sendSuccess(
      res,
      {
        user: {
          ...safeUser,
          branch_name: user.branch?.name ?? null,
        },
      },
      200
    );
  } catch (error) {
    next(error);
  }
};

export const changePasswordHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const input = changePasswordSchema.parse(req.body);
    const result = await authService.changePassword(req.user!.id, input, req);
    return sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
};

export const faceEnrollHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const input = faceEnrollSchema.parse(req.body);
    const result = await authService.faceEnroll(req.user!.id, input, req);
    return sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
};

export const faceLoginHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const input = faceLoginSchema.parse(req.body);
    const result = await authService.faceLogin(input, req);
    return sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
};
