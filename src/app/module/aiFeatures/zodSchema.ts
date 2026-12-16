/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Features module — HireFlow
 * Part of the HireFlow team project; please keep this credit intact.
 */
import z from "zod";

export const ResumeParseZodSchema = z.object({
	body: z.object({
		resumeText: z
			.string("Resume text must be a string.")
			.min(50, { message: "Resume text is too short to parse." })
			.max(30000, { message: "Resume text cannot exceed 30000 characters." }),
	}),
});

export const CandidateSummaryZodSchema = z.object({
	body: z.object({
		candidate: z.object({
			name: z.string().min(1).max(100),
			headline: z.string().max(200).optional(),
			skills: z.array(z.string().min(1).max(60)).max(50),
			experienceYears: z.number().min(0).max(60).optional(),
			profileText: z.string().max(8000).optional(),
		}),
		jobTitle: z.string().max(200).optional(),
	}),
});

export const InterviewQuestionsZodSchema = z.object({
	body: z.object({
		job: z.object({
			title: z.string().min(2).max(200),
			description: z.string().min(10).max(10000),
			requiredSkills: z.array(z.string().min(1).max(60)).min(1).max(30),
		}),
		candidate: z
			.object({
				headline: z.string().max(200).optional(),
				skills: z.array(z.string().min(1).max(60)).max(50),
				experienceYears: z.number().min(0).max(60).optional(),
			})
			.optional(),
		count: z.number().int().min(1).max(20).optional(),
	}),
});

export const InterviewFeedbackZodSchema = z.object({
	body: z.object({
		notes: z
			.string("Interview notes must be a string.")
			.min(20, { message: "Interview notes are too short to summarise." })
			.max(20000, { message: "Interview notes cannot exceed 20000 characters." }),
		jobTitle: z.string().max(200).optional(),
	}),
});

export const InsightsZodSchema = z.object({
	body: z.object({
		applications: z
			.array(
				z.object({
					stage: z.string().min(1).max(60),
					appliedAt: z.string().min(1).max(40),
					stageChangedAt: z.string().min(1).max(40).optional(),
				}),
			)
			.min(1, { message: "At least one application is needed." })
			.max(5000, { message: "Applications cannot exceed 5000 per request." }),
	}),
});
