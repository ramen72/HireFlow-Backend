import type { RequestHandler } from "express";
import { AUTH_COOKIE } from "../constants/index.js";
import { authenticate } from "./auth.js";

export const optionalAuth: RequestHandler = (req, res, next) => {
  const hasToken =
    Boolean(req.cookies?.[AUTH_COOKIE]) ||
    Boolean(req.headers.authorization?.startsWith("Bearer "));
  if (!hasToken) {
    next();
    return;
  }
  authenticate(req, res, next);
};
