import type { NextFunction, Request, RequestHandler, Response } from "express";
import { prisma } from "../config/prisma.js";
import { ForbiddenError, NotFoundError, UnauthorizedError } from "../utils/errors.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

declare global {
  namespace Express {
    interface Request {
      organizationContext?: {
        organizationId: string;
        role: "ORGANIZATION_ADMIN" | "RECRUITER" | "HR" | "HIRING_MANAGER" | "INTERVIEWER" | "CANDIDATE";
      };
    }
  }
}

export const resolveOrganizationContext: RequestHandler =
  async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth?.sub) throw new UnauthorizedError();
      const organizationId =
        (req.headers["x-organization-id"] as string | undefined) ??
        req.query?.organizationId ??
        req.body?.organizationId ??
        req.params?.id;

      if (typeof organizationId !== "string" || organizationId.length === 0) {
        throw new ForbiddenError("Organization context is required");
      }
      if (!UUID_PATTERN.test(organizationId)) {
        throw new ForbiddenError("Invalid organization context");
      }

      const membership = await prisma.organizationMember.findUnique({
        where: { organizationId_userId: { organizationId, userId: req.auth.sub } },
        include: { organization: { select: { status: true } } }
      });
      if (!membership) {
        if (req.auth.role === "SUPER_ADMIN") {
          const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: { status: true }
          });
          if (!organization || organization.status === "DELETED") {
            throw new NotFoundError("Organization not found");
          }
          if (organization.status !== "ACTIVE") {
            throw new ForbiddenError("Organization is not active");
          }
          req.organizationContext = { organizationId, role: "ORGANIZATION_ADMIN" };
          next();
          return;
        }
        throw new ForbiddenError("You are not a member of this organization");
      }
      if (membership.organization.status === "DELETED") {
        throw new NotFoundError("Organization not found");
      }
      if (membership.organization.status !== "ACTIVE") {
        throw new ForbiddenError("Organization is not active");
      }

      req.organizationContext = { organizationId, role: membership.role };
      next();
    } catch (error) {
      next(error);
    }
  };

export function requireOrganizationParamMatch(param = "id"): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const value = req.params?.[param];
    if (
      !req.organizationContext ||
      typeof value !== "string" ||
      value !== req.organizationContext.organizationId
    ) {
      next(new ForbiddenError("Organization context does not match requested organization"));
      return;
    }
    next();
  };
}

export function requireOrganizationRoles(...roles: Array<"ORGANIZATION_ADMIN" | "RECRUITER" | "HR" | "HIRING_MANAGER" | "INTERVIEWER" | "CANDIDATE">): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.organizationContext || !roles.includes(req.organizationContext.role)) {
      next(new ForbiddenError("Insufficient organization permissions"));
      return;
    }
    next();
  };
}

export const requirePlatformAdmin: RequestHandler =
  (req: Request, _res: Response, next: NextFunction): void => {
    if (req.auth?.role !== "SUPER_ADMIN") {
      next(new ForbiddenError("Super administrator access required"));
    } else {
      next();
    }
  };
