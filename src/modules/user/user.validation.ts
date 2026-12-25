import { z } from "zod";

const uuid = z.string().uuid("Must be a valid UUID");

export const PLATFORM_ROLES = [
  "SUPER_ADMIN",
  "ORGANIZATION_ADMIN",
  "RECRUITER",
  "HR",
  "HIRING_MANAGER",
  "INTERVIEWER",
  "CANDIDATE"
] as const;

export const ACCOUNT_STATUSES = ["ACTIVE", "BLOCKED", "DELETED"] as const;

export const userIdParamsSchema = z.object({ id: uuid });

export const listUsersQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().optional(),
  role: z.enum(PLATFORM_ROLES).optional(),
  status: z.enum(ACCOUNT_STATUSES).optional()
});

export const updateUserRoleSchema = z
  .object({
    role: z.enum(PLATFORM_ROLES)
  })
  .strict();

export const updateUserStatusSchema = z
  .object({
    status: z.enum(["ACTIVE", "BLOCKED"])
  })
  .strict();

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
export type UserRoleInput = z.infer<typeof updateUserRoleSchema>["role"];
export type UserStatusInput = z.infer<typeof updateUserStatusSchema>["status"];
