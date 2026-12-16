/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Shortlist module — HireFlow
 * Part of the HireFlow team project; please keep this credit intact.
 */
import z from "zod";

export const RankCandidatesZodSchema = z.object({
	body: z.object({
		job: z.object({
			title: z
				.string("Job title must be a string.")
				.min(2, { message: "Job title must be at least 2 characters long." })
				.max(200, { message: "Job title cannot exceed 200 characters." }),
			description: z
				.string("Job description must be a string.")
				.min(10, {
					message: "Job description must be at least 10 characters long.",
				})
				.max(10000, {
					message: "Job description cannot exceed 10000 characters.",
				}),
			requiredSkills: z
				.array(z.string().min(1).max(60))
				.min(1, { message: "At least one required skill is needed." })
				.max(30, { message: "Required skills cannot exceed 30." }),
			minExperienceYears: z
				.number()
				.min(0, { message: "Minimum experience cannot be negative." })
				.max(50, { message: "Minimum experience cannot exceed 50 years." })
				.optional(),
			niceToHave: z.array(z.string().min(1).max(60)).max(30).optional(),
		}),
		candidates: z
			.array(
				z.object({
					candidateId: z.string().min(1).max(100),
					name: z.string().min(1).max(100),
					headline: z.string().max(200).optional(),
					skills: z.array(z.string().min(1).max(60)).max(50),
					experienceYears: z.number().min(0).max(60).optional(),
					profileText: z.string().max(8000).optional(),
				}),
			)
			.min(1, { message: "At least one candidate is needed." })
			.max(200, { message: "Candidates cannot exceed 200 per request." }),
		topN: z
			.number()
			.int({ message: "topN must be a whole number." })
			.min(1, { message: "topN must be at least 1." })
			.max(200, { message: "topN cannot exceed 200." })
			.optional(),
	}),
});
