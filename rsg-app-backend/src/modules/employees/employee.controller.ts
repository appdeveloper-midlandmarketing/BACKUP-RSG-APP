import { Request, Response, NextFunction } from 'express';
import { employeeService } from './employee.service';
import {
  exportEmployeesExcel,
  generateEmployeeTemplate,
  importEmployeesFromExcel,
} from './employee.excel';
import { sendSuccess } from '../../utils/response';
import { AppError } from '../../middleware/errorHandler';
import {
  createEmployeeSchema,
  updateEmployeeSchema,
  updateEmployeeStatusSchema,
  updateManagerialAccessSchema,
  resetEmployeePasswordSchema,
  listEmployeesQuerySchema,
  exportEmployeesQuerySchema,
  employeeDocumentSchema,
} from './employee.validation';
import { z } from 'zod';

/**
 * Helper to safely parse JSON field if received as string from multipart form
 */
function parseJsonField(val: any) {
  if (typeof val === 'string') {
    try {
      return JSON.parse(val);
    } catch {
      return val;
    }
  }
  return val;
}

export const createEmployeeHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const rawBody = { ...req.body };
    if (rawBody.documents) {
      rawBody.documents = parseJsonField(rawBody.documents);
    }
    const input = createEmployeeSchema.parse(rawBody);
    const photoUrl = req.file ? `/uploads/employees/${req.file.filename}` : undefined;
    const employee = await employeeService.createEmployee(
      input,
      photoUrl,
      req.user!.id,
      req
    );
    return sendSuccess(res, employee, 201);
  } catch (error) {
    next(error);
  }
};

export const listEmployeesHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const query = listEmployeesQuerySchema.parse(req.query);
    const result = await employeeService.listEmployees(query);
    return sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
};

export const getEmployeeHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const employee = await employeeService.getEmployeeById(req.params.id);
    return sendSuccess(res, employee, 200);
  } catch (error) {
    next(error);
  }
};

export const updateEmployeeHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const rawBody = { ...req.body };
    if (rawBody.documents) {
      rawBody.documents = parseJsonField(rawBody.documents);
    }
    const input = updateEmployeeSchema.parse(rawBody);
    const employee = await employeeService.updateEmployee(
      req.params.id,
      input,
      req.user!.id,
      req
    );
    return sendSuccess(res, employee, 200);
  } catch (error) {
    next(error);
  }
};

export const updateEmployeeStatusHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const input = updateEmployeeStatusSchema.parse(req.body);
    const employee = await employeeService.setEmployeeStatus(
      req.params.id,
      input.status,
      req.user!.id,
      req
    );
    return sendSuccess(res, employee, 200);
  } catch (error) {
    next(error);
  }
};

export const updateManagerialAccessHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const input = updateManagerialAccessSchema.parse(req.body);
    const employee = await employeeService.setManagerialAccess(
      req.params.id,
      input.managerial_access,
      req.user!.id,
      req
    );
    return sendSuccess(res, employee, 200);
  } catch (error) {
    next(error);
  }
};

export const resetEmployeePasswordHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const input = resetEmployeePasswordSchema.parse(req.body);
    const result = await employeeService.resetPassword(
      req.params.id,
      input.password,
      req.user!.id,
      req
    );
    return sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
};

/**
 * Unlock a locked employee account.
 */
export const unlockEmployeeHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const result = await employeeService.unlockEmployee(
      req.params.id,
      req.user!.id,
      req
    );
    return sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
};

export const uploadPhotoHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    if (!req.file) {
      throw new AppError('MISSING_FILE', 'Please select a photo file to upload', 400);
    }
    const photoUrl = `/uploads/employees/${req.file.filename}`;

    // If an ID is present in params, update employee directly
    if (req.params.id) {
      const employee = await employeeService.updatePhoto(
        req.params.id,
        photoUrl,
        req.user!.id,
        req
      );
      return sendSuccess(res, employee, 200);
    }

    // Otherwise, standalone photo upload
    return sendSuccess(res, { photo_url: photoUrl }, 200);
  } catch (error) {
    next(error);
  }
};

/**
 * Upload single or multiple employee documents (PDF, JPG, PNG up to 5MB each).
 * Returns array of uploaded document metadata.
 */
export const uploadDocumentsHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const files = req.files
      ? (req.files as Express.Multer.File[])
      : req.file
      ? [req.file]
      : [];

    if (files.length === 0) {
      throw new AppError('MISSING_FILE', 'Please select at least one document file to upload', 400);
    }

    const uploaded = files.map((file) => ({
      name: file.originalname,
      file_name: file.filename,
      file_url: `/uploads/employees/documents/${file.filename}`,
      file_type: file.mimetype,
      file_size: file.size,
    }));

    return sendSuccess(res, { documents: uploaded }, 200);
  } catch (error) {
    next(error);
  }
};

/**
 * Attach documents directly to an existing employee.
 */
export const addDocumentsHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const rawFiles = req.files
      ? (req.files as Express.Multer.File[])
      : req.file
      ? [req.file]
      : [];

    let documentsToAttach: Array<{
      name: string;
      file_url: string;
      file_type?: string | null;
      file_size?: number | null;
    }> = [];

    if (rawFiles.length > 0) {
      documentsToAttach = rawFiles.map((file) => ({
        name: file.originalname,
        file_url: `/uploads/employees/documents/${file.filename}`,
        file_type: file.mimetype,
        file_size: file.size,
      }));
    } else if (req.body.documents) {
      const parsed = parseJsonField(req.body.documents);
      const validated = z.array(employeeDocumentSchema).parse(parsed);
      documentsToAttach = validated;
    } else {
      throw new AppError('MISSING_DATA', 'No documents provided to attach', 400);
    }

    const updatedEmployee = await employeeService.addDocuments(
      req.params.id,
      documentsToAttach,
      req.user!.id,
      req
    );

    return sendSuccess(res, updatedEmployee, 200);
  } catch (error) {
    next(error);
  }
};

/**
 * Delete a document from an employee.
 */
export const deleteDocumentHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    const result = await employeeService.deleteDocument(
      req.params.id,
      req.params.documentId,
      req.user!.id,
      req
    );
    return sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
};

/**
 * Export filtered employee records as an Excel (.xlsx) workbook.
 */
export const exportEmployeesHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const query = exportEmployeesQuerySchema.parse(req.query);
    const { buffer, filename } = await exportEmployeesExcel(query, req.user!.id, req);

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (error) {
    next(error);
  }
};

/**
 * Download pre-formatted Excel (.xlsx) template for bulk employee upload.
 */
export const downloadEmployeeTemplateHandler = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const buffer = await generateEmployeeTemplate();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="employees-import-template.xlsx"'
    );
    res.send(buffer);
  } catch (error) {
    next(error);
  }
};

/**
 * Bulk-import employees from an uploaded Excel (.xlsx / .xls) file.
 */
export const importEmployeesHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<Response | void> => {
  try {
    if (!req.file) {
      throw new AppError(
        'MISSING_FILE',
        'Please select an Excel (.xlsx or .xls) file to upload',
        400
      );
    }

    const requestId =
      (typeof req.body?.request_id === 'string' && req.body.request_id.trim()) ||
      (typeof req.headers['x-request-id'] === 'string' && req.headers['x-request-id'].trim()) ||
      undefined;

    const report = await importEmployeesFromExcel(
      req.file.buffer,
      req.user!.id,
      req,
      requestId
    );
    return sendSuccess(res, report, 200);
  } catch (error) {
    next(error);
  }
};
