import { z } from "zod";

export const dispatchRemindersSchema = z.object({
  organizationId: z.string().uuid().optional(),
  interviewWindowHours: z.coerce.number().int().min(1).max(168).optional(),
  offerWindowHours: z.coerce.number().int().min(1).max(168).optional()
}).strict();
