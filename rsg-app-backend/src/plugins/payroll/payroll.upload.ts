import { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { AppError } from '../../middleware/errorHandler';
import { sendError } from '../../utils/response';

const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads/payroll');

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    if (!fs.existsSync(UPLOAD_DIR)) {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    }
    cb(null, UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const uniqueSuffix = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    cb(null, `pq-${uniqueSuffix}${ext}`);
  },
});

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'application/pdf',
]);

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.pdf']);

export const payrollTicketUpload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB per file
    files: 3,                  // up to 3 attachments per message/ticket
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_MIME_TYPES.has(file.mimetype) || !ALLOWED_EXTENSIONS.has(ext)) {
      return cb(
        new AppError(
          'INVALID_FILE_TYPE',
          `Unsupported file format: ${file.originalname}. Only JPG, PNG, and PDF files (max 5 MB each) are permitted.`,
          400
        )
      );
    }
    cb(null, true);
  },
});

export const handleTicketUpload = (req: Request, res: Response, next: NextFunction): void => {
  payrollTicketUpload.array('files', 3)(req, res, (err: any) => {
    if (!err) return next();
    if (err instanceof AppError) {
      sendError(res, err.code, err.message, err.statusCode);
      return;
    }
    if (err instanceof multer.MulterError) {
      const code =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'FILE_TOO_LARGE'
          : err.code === 'LIMIT_FILE_COUNT'
          ? 'TOO_MANY_FILES'
          : 'UPLOAD_ERROR';
      sendError(res, code, err.message, 400);
      return;
    }
    sendError(res, 'UPLOAD_ERROR', err?.message || 'File upload failed', 400);
  });
};
