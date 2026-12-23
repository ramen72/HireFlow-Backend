import type { NextFunction, Request, RequestHandler, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { AUTH_COOKIE } from "../constants/index.js";
import { UnauthorizedError, ForbiddenError } from "../utils/errors.js";
import type { JwtPayload, Role } from "../types/index.js";

declare global {
  namespace Express {
    interface Request {
      auth?: JwtPayload;
    }
  }
}

export const authenticate: RequestHandler = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const header = req.headers.authorization;
    const bearer = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
    const token = (req.cookies?.[AUTH_COOKIE] as string | undefined) ?? bearer;
    if (!token) throw new UnauthorizedError();

    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as JwtPayload;
    if (payload.type !== "access" || !payload.sub) throw new UnauthorizedError();

    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user) throw new UnauthorizedError("User not found");
    if (user.status !== "ACTIVE") throw new ForbiddenError("Account is not active");

    // Always authorize from the current persisted role so stale token claims cannot retain privileges.
    req.auth = { ...payload, role: user.role };
    next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError || error instanceof jwt.TokenExpiredError) {
      next(new UnauthorizedError("Access token is invalid or expired"));
      return;
    }
    next(error);
  }
};

export function authorizeRoles(...roles: Role[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth?.role || !roles.includes(req.auth.role)) {
      next(new ForbiddenError("Insufficient permissions"));
      return;
    }
    next();
  };
}
