import { z } from "zod";

export const dashboardQuerySchema = z.object({
  jobId: z.string().uuid().optional()
}).strict();
