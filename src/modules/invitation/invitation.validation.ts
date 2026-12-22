import { z } from "zod";

const uuid = z.string().uuid();
const role = z.enum(["ORGANIZATION_ADMIN", "RECRUITER", "HR", "HIRING_MANAGER", "INTERVIEWER", "CANDIDATE"]);
export const invitationParamsSchema = z.object({ id: uuid });
export const invitationQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["PENDING", "ACCEPTED", "REJECTED", "CANCELLED", "EXPIRED"]).optional()
});
export const sendInvitationSchema = z.object({
  organizationId: uuid.optional(),
  email: z.string().trim().toLowerCase().email(),
  role,
  departmentId: uuid.optional(),
  teamId: uuid.optional()
});
export const bulkInvitationSchema = z.object({
  organizationId: uuid.optional(),
  invitations: z.array(sendInvitationSchema.omit({ organizationId: true })).min(1).max(100)
});
export const acceptInvitationSchema = z.object({ token: z.string().trim().min(32).max(512) });
export const rejectInvitationSchema = z.object({ token: z.string().trim().min(32).max(512) });
