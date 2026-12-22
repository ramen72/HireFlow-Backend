import type { Request, Response } from "express";

export function notFound(_req: Request, res: Response): Response {
  return res.status(404).json({
    success: false,
    message: "Route not found",
    errors: []
  });
}
