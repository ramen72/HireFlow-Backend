import type { Response } from "express";

export function success<T>(
  res: Response,
  message: string,
  data: T,
  statusCode = 200
): Response {
  return res.status(statusCode).json({ success: true, message, data });
}
