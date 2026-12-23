import type { NextFunction, Request, RequestHandler, Response } from "express";
import multer from "multer";
import { MAX_RESUME_SIZE_BYTES } from "../constants/index.js";
import { PayloadTooLargeError, ValidationError } from "../utils/errors.js";

export function uploadSingleFile(field: string, maxSizeBytes = MAX_RESUME_SIZE_BYTES): RequestHandler {
  const handler = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxSizeBytes, files: 1 }
  }).single(field);

  return (req: Request, res: Response, next: NextFunction): void => {
    handler(req, res, (error: unknown) => {
      if (!error) {
        next();
        return;
      }
      if (error instanceof multer.MulterError) {
        if (error.code === "LIMIT_FILE_SIZE") {
          next(new PayloadTooLargeError(`File exceeds the ${Math.round(maxSizeBytes / (1024 * 1024))}MB limit`));
          return;
        }
        next(new ValidationError([{ field, message: error.message }]));
        return;
      }
      next(error);
    });
  };
}
