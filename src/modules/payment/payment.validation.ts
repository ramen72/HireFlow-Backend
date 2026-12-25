import { z } from "zod";

export const createCheckoutSchema = z.object({
  planCode: z.string().min(1, "Plan code is required"),
  successUrl: z.string().url().optional(),
  cancelUrl: z.string().url().optional()
});

export const createPortalSchema = z.object({
  returnUrl: z.string().url().optional()
});

export type CreateCheckoutInput = z.infer<typeof createCheckoutSchema>;
export type CreatePortalInput = z.infer<typeof createPortalSchema>;