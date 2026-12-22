import { z } from "zod";

const uuid = z.string().uuid();
export const teamParamsSchema = z.object({ id: uuid });
export const teamMemberParamsSchema = z.object({ id: uuid, memberId: uuid });
export const teamQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().optional(),
  departmentId: uuid.optional(),
  status: z.enum(["ACTIVE", "INACTIVE", "DELETED"]).optional()
});
export const createTeamSchema = z.object({
  organizationId: uuid.optional(),
  departmentId: uuid.optional(),
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(2000).optional(),
  teamLeadId: uuid.optional()
});
export const updateTeamSchema = z.object({
  departmentId: uuid.nullable().optional(),
  name: z.string().trim().min(2).max(150).optional(),
  description: z.string().trim().max(2000).optional(),
  teamLeadId: uuid.nullable().optional(),
  status: z.enum(["ACTIVE", "INACTIVE", "DELETED"]).optional()
});
export const teamMemberSchema = z.object({ userId: uuid });
