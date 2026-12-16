/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Features module — HireFlow
 * Part of the HireFlow team project; please keep this credit intact.
 */
import httpStatus from "http-status";
import { z } from "zod";

import { generateJson, isAiConfigured } from "../../lib/aiClient";
import { AppError } from "../../utils/AppError";
import type {
	ICandidateSummaryPayload,
	IInsightsPayload,
	IInterviewFeedbackPayload,
	IInterviewQuestionsPayload,
	IParsedResume,
	IRecruitmentInsights,
	IResumeParsePayload,
	IStageInsight,
} from "./aiFeatures.interface";

/**
 * The remaining AI feature areas from the HireFlow plan:
 * resume parsing, candidate summary, interview assistant and
 * recruitment insights. Candidate-job matching lives in the
 * aiShortlist module.
 *
 * AI is decision-support only: these endpoints never rank or reject
 * anyone by gender, age, religion or any protected attribute, and a
 * human makes the final hiring decision.
 */

const requireAi = (): void => {
	if (!isAiConfigured()) {
		throw new AppError(
			httpStatus.SERVICE_UNAVAILABLE,
			"AI provider is not configured. Set GEMINI_API_KEY or OPENAI_API_KEY in .env",
		);
	}
};

const ParsedResumeSchema = z.object({
	name: z.string().nullable(),
	email: z.string().nullable(),
	phone: z.string().nullable(),
	headline: z.string().nullable(),
	skills: z.array(z.string()).max(50),
	experienceYears: z.number().nullable(),
	education: z.array(z.string()).max(10),
	summary: z.string().max(1000),
});

const parseResume = async (
	payload: IResumeParsePayload,
): Promise<IParsedResume> => {
	requireAi();
	const prompt = [
		"Extract structured data from this resume. Return ONLY a JSON object:",
		'{"name":string|null,"email":string|null,"phone":string|null,',
		'"headline":string|null,"skills":[string],"experienceYears":number|null,',
		'"education":[string],"summary":"2-3 sentence recruiter-friendly summary"}',
		"Use null when a field is not present. Do not invent information.",
		"",
		`Resume:\n${payload.resumeText.slice(0, 20000)}`,
	].join("\n");

	const raw = await generateJson<unknown>(prompt);
	return ParsedResumeSchema.parse(raw);
};

const CandidateSummarySchema = z.object({
	summary: z.string().max(1000),
	keyStrengths: z.array(z.string()).max(5),
	watchPoints: z.array(z.string()).max(5),
});

const summariseCandidate = async (payload: ICandidateSummaryPayload) => {
	requireAi();
	const { candidate, jobTitle } = payload;
	const prompt = [
		"Write a short recruiter-friendly candidate summary. Return ONLY JSON:",
		'{"summary":"3-4 sentences","keyStrengths":[string],"watchPoints":[string]}',
		"Judge only skills and experience. Never mention gender, age, religion",
		"or any protected attribute.",
		jobTitle ? `Target job: ${jobTitle}` : "",
		`Candidate: ${JSON.stringify({
			headline: candidate.headline ?? "",
			skills: candidate.skills,
			experienceYears: candidate.experienceYears ?? null,
			profileText: (candidate.profileText ?? "").slice(0, 3000),
		})}`,
	].join("\n");

	const raw = await generateJson<unknown>(prompt);
	return {
		name: candidate.name,
		...CandidateSummarySchema.parse(raw),
	};
};

const InterviewQuestionsSchema = z.object({
	questions: z
		.array(
			z.object({
				question: z.string(),
				focus: z.string(),
				whatGoodLooksLike: z.string(),
			}),
		)
		.max(20),
});

const generateInterviewQuestions = async (
	payload: IInterviewQuestionsPayload,
) => {
	requireAi();
	const count = payload.count ?? 8;
	const prompt = [
		`Create ${count} interview questions for this job. Return ONLY JSON:`,
		'{"questions":[{"question":string,"focus":string,"whatGoodLooksLike":string}]}',
		"Mix technical depth on the required skills with practical scenario",
		"questions. Tailor 2-3 questions to the candidate's background if given.",
		`Job: ${payload.job.title}. ${payload.job.description}`,
		`Required skills: ${payload.job.requiredSkills.join(", ")}`,
		payload.candidate
			? `Candidate: ${JSON.stringify(payload.candidate)}`
			: "",
	].join("\n");

	const raw = await generateJson<unknown>(prompt);
	return InterviewQuestionsSchema.parse(raw);
};

const InterviewFeedbackSchema = z.object({
	summary: z.string().max(1000),
	strengths: z.array(z.string()).max(5),
	concerns: z.array(z.string()).max(5),
	recommendation: z.enum(["strong_yes", "yes", "mixed", "no"]),
});

const summariseInterviewFeedback = async (
	payload: IInterviewFeedbackPayload,
) => {
	requireAi();
	const prompt = [
		"Summarise these interview notes for the hiring team. Return ONLY JSON:",
		'{"summary":"3-4 sentences","strengths":[string],"concerns":[string],',
		'"recommendation":"strong_yes"|"yes"|"mixed"|"no"}',
		"Base the recommendation only on job-relevant evidence in the notes.",
		payload.jobTitle ? `Job: ${payload.jobTitle}` : "",
		`Notes:\n${payload.notes.slice(0, 15000)}`,
	].join("\n");

	const raw = await generateJson<unknown>(prompt);
	return InterviewFeedbackSchema.parse(raw);
};

/**
 * Samiul's pipeline insight calculation: per-stage counts and average
 * days spent, with the slowest stage flagged as the bottleneck.
 * Pure computation, no AI call, so it always works.
 */
const samiulPipelineInsights = (
	payload: IInsightsPayload,
): IRecruitmentInsights => {
	const now = Date.now();
	const dayMs = 24 * 60 * 60 * 1000;
	const byStage = new Map<string, { count: number; days: number[] }>();
	const allDays: number[] = [];

	for (const application of payload.applications) {
		const applied = Date.parse(application.appliedAt);
		const changed = application.stageChangedAt
			? Date.parse(application.stageChangedAt)
			: now;
		const entry = byStage.get(application.stage) ?? { count: 0, days: [] };
		entry.count += 1;
		if (Number.isFinite(applied) && Number.isFinite(changed)) {
			const days = Math.max((changed - applied) / dayMs, 0);
			entry.days.push(days);
			allDays.push(days);
		}
		byStage.set(application.stage, entry);
	}

	const stages: IStageInsight[] = [...byStage.entries()].map(
		([stage, data]) => ({
			stage,
			count: data.count,
			avgDaysInStage: data.days.length
				? Math.round(
						(data.days.reduce((s, d) => s + d, 0) / data.days.length) * 10,
					) / 10
				: null,
		}),
	);

	const bottleneck =
		stages
			.filter((s) => s.avgDaysInStage !== null)
			.sort((a, b) => (b.avgDaysInStage ?? 0) - (a.avgDaysInStage ?? 0))[0] ??
		null;

	const avgDays = allDays.length
		? Math.round((allDays.reduce((s, d) => s + d, 0) / allDays.length) * 10) /
			10
		: null;

	return {
		totalApplications: payload.applications.length,
		stages,
		bottleneckStage: bottleneck?.stage ?? null,
		avgDaysToCurrentStage: avgDays,
		summary: bottleneck
			? `${payload.applications.length} applications across ${stages.length} stages. Slowest stage: ${bottleneck.stage} (avg ${bottleneck.avgDaysInStage} days).`
			: `${payload.applications.length} applications across ${stages.length} stages.`,
	};
};

export const AiFeaturesService = {
	parseResume,
	summariseCandidate,
	generateInterviewQuestions,
	summariseInterviewFeedback,
	recruitmentInsights: samiulPipelineInsights,
};
