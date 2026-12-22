import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { Prisma } from "../generated/prisma/client.js";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { AppError } from "../utils/errors.js";

export function errorHandler(
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): Response {
  if (error instanceof ZodError) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors: error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message
      }))
    });
  }

  if (error instanceof AppError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
      errors: error.errors
    });
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      return res.status(409).json({
        success: false,
        message: "Resource already exists",
        errors: []
      });
    }
    if (error.code === "P2025") {
      return res.status(404).json({
        success: false,
        message: "Resource not found",
        errors: []
      });
    }
  }

  logger.error({ error }, "Unhandled request error");
  return res.status(500).json({
    success: false,
    message: "Internal server error",
    errors: env.NODE_ENV === "production" ? [] : [String(error)]
  });
}
