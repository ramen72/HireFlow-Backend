import { z } from "zod";

const uuid = z.string().uuid();
const optionalText = (max: number) => z.string().trim().max(max);

export const EVALUATION_FORM_STATUSES = ["ACTIVE", "ARCHIVED"] as const;
export const EVALUATION_RECOMMENDATIONS = [
  "STRONG_HIRE",
  "HIRE",
  "MAYBE",
  "NO_HIRE",
  "STRONG_NO_HIRE"
] as const;

const formStatus = z.enum(EVALUATION_FORM_STATUSES);
const recommendation = z.enum(EVALUATION_RECOMMENDATIONS);

const criterionSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: optionalText(500).optional(),
  maxScore: z.number().int().min(1).max(10).default(5),
  weight: z.number().int().min(1).max(10).default(1),
  sortOrder: z.number().int().min(0).max(1000).optional()
}).strict();

const criteriaSchema = z.array(criterionSchema).min(1).max(20).superRefine((criteria, ctx) => {
  const seen = new Set<string>();
  criteria.forEach((criterion, index) => {
    const key = criterion.name.toLowerCase();
    if (seen.has(key)) {
      ctx.addIssue({
        code: "custom",
        message: "Criterion names must be unique",
        path: [index, "name"]
      });
    }
    seen.add(key);
  });
});

export const evaluationFormParamsSchema = z.object({ id: uuid });
export const interviewEvaluationParamsSchema = z.object({ interviewId: uuid });

export const evaluationFormQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  jobId: uuid.optional(),
  status: formStatus.optional()
});

export const createEvaluationFormSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: optionalText(2000).optional(),
  jobId: uuid.optional(),
  criteria: criteriaSchema
}).strict();

export const updateEvaluationFormSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  description: optionalText(2000).nullable().optional(),
  jobId: uuid.nullable().optional(),
  status: formStatus.optional(),
  criteria: criteriaSchema.optional()
}).strict();

export const submitEvaluationSchema = z.object({
  formId: uuid,
  recommendation,
  overallRating: z.number().int().min(1).max(5),
  strengths: optionalText(2000).optional(),
  weaknesses: optionalText(2000).optional(),
  comments: optionalText(4000).optional(),
  scores: z.array(
    z.object({
      criterionId: uuid,
      score: z.number().int().min(1).max(10),
      comment: optionalText(1000).optional()
    }).strict()
  ).min(1).max(50)
}).strict().superRefine((data, ctx) => {
  const seen = new Set<string>();
  data.scores.forEach((score, index) => {
    if (seen.has(score.criterionId)) {
      ctx.addIssue({
        code: "custom",
        message: "Each criterion must be scored once",
        path: ["scores", index, "criterionId"]
      });
    }
    seen.add(score.criterionId);
  });
});
