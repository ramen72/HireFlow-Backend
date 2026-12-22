import { z } from "zod";

const uuid = z.string().uuid();
export const departmentParamsSchema = z.object({ id: uuid });
export const departmentQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().optional(),
  status: z.enum(["ACTIVE", "INACTIVE", "DELETED"]).optional()
});
export const createDepartmentSchema = z.object({
  organizationId: uuid.optional(),
  name: z.string().trim().min(2).max(150),
  code: z.string().trim().min(1).max(30).transform((value) => value.toUpperCase()),
  description: z.string().trim().max(2000).optional(),
  departmentHeadId: uuid.optional()
});
export const updateDepartmentSchema = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  code: z.string().trim().min(1).max(30).transform((value) => value.toUpperCase()).optional(),
  description: z.string().trim().max(2000).optional(),
  departmentHeadId: uuid.nullable().optional(),
  status: z.enum(["ACTIVE", "INACTIVE", "DELETED"]).optional()
});
