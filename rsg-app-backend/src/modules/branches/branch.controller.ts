import { Request, Response, NextFunction } from 'express';
import { branchService } from './branch.service';
import { sendSuccess } from '../../utils/response';
import {
  createBranchSchema,
  updateBranchSchema,
  listBranchesQuerySchema,
  deleteBranchSchema,
  branchHistoryQuerySchema,
  detectTimezoneQuerySchema,
} from './branch.validation';

export const detectTimezoneHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const query = detectTimezoneQuerySchema.parse(req.query);
    const result = branchService.detectTimezone(query.lat, query.lng);
    return sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
};

export const createBranchHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const input = createBranchSchema.parse(req.body);
    const branch = await branchService.createBranch(input, req.user!.id, req);
    return sendSuccess(res, branch, 201);
  } catch (error) {
    next(error);
  }
};

export const listBranchesHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const query = listBranchesQuerySchema.parse(req.query);
    const result = await branchService.listBranches(query);
    return sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
};

export const getBranchHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const branch = await branchService.getBranchById(req.params.id);
    return sendSuccess(res, branch, 200);
  } catch (error) {
    next(error);
  }
};

export const updateBranchHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const input = updateBranchSchema.parse(req.body);
    const branch = await branchService.updateBranch(
      req.params.id,
      input,
      req.user!.id,
      req
    );
    return sendSuccess(res, branch, 200);
  } catch (error) {
    next(error);
  }
};

export const disableBranchHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const branch = await branchService.setBranchStatus(
      req.params.id,
      false,
      req.user!.id,
      req
    );
    return sendSuccess(res, branch, 200);
  } catch (error) {
    next(error);
  }
};

export const enableBranchHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const branch = await branchService.setBranchStatus(
      req.params.id,
      true,
      req.user!.id,
      req
    );
    return sendSuccess(res, branch, 200);
  } catch (error) {
    next(error);
  }
};

export const deleteBranchHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const input = deleteBranchSchema.parse(req.body || {});
    const result = await branchService.deleteBranch(
      req.params.id,
      input,
      req.user!.id,
      req
    );
    return sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
};

export const restoreBranchHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const result = await branchService.restoreBranch(
      req.params.id,
      req.user!.id,
      req
    );
    return sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
};

export const getBranchHistoryHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const query = branchHistoryQuerySchema.parse(req.query);
    const result = await branchService.getBranchHistory(query);
    return sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
};
