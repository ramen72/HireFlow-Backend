/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Shortlisting — request validation
 * Part of the HireFlow team project; please keep this credit intact.
 */
import { z } from "zod";

const uuid = z.string().uuid();

/** Path params for both /jobs/:id/... and /applications/:id/... routes. */
export const aiShortlistingParamsSchema = z.object({ id: uuid });

export const aiShortlistQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20)
});

/**
 * Run body is optional: with no body (or an empty object) every active
 * application for the job is scored. `applicationIds` restricts the run to
 * a subset; duplicates are collapsed.
 */
export const runAiShortlistSchema = z
  .object({
    applicationIds: z
      .array(uuid)
      .min(1)
      .max(500)
      .transform((ids) => [...new Set(ids)])
      .optional()
  })
  .strict()
  .default({});

/**
 * Human feedback on the latest score. At least one field must be present.
 * `overrideScore: null` clears a previous override; `feedback: null` clears
 * the note. Feedback never changes the application stage.
 */
export const aiScoreFeedbackSchema = z
  .object({
    feedback: z.string().trim().min(1).max(2000).nullable().optional(),
    overrideScore: z.number().min(0).max(100).nullable().optional()
  })
  .strict()
  .refine(
    (data) => data.feedback !== undefined || data.overrideScore !== undefined,
    {
      message: "Provide feedback and/or overrideScore",
      path: ["feedback"]
    }
  );

export type AiShortlistQuery = z.infer<typeof aiShortlistQuerySchema>;
export type RunAiShortlistInput = z.infer<typeof runAiShortlistSchema>;
export type AiScoreFeedbackInput = z.infer<typeof aiScoreFeedbackSchema>;
