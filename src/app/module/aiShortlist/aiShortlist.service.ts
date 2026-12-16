/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Shortlist module — HireFlow
 * Part of the HireFlow team project; please keep this credit intact.
 */
import { z } from "zod";

import { generateJson, getAiModel, isAiConfigured } from "../../lib/aiClient";
import type {
	IRankCandidatesPayload,
	IRankCandidatesResult,
	IRankedCandidate,
	IShortlistCandidate,
	IShortlistJob,
} from "./aiShortlist.interface";

/**
 * AI Shortlist service.
 *
 * HR posts a job, candidates apply, and this service ranks the candidates
 * against the job so HR only reviews the top of the list.
 *
 * Scoring is two-stage so results stay stable and explainable:
 *   1. Rule-based score from required-skill match + experience (always runs).
 *   2. AI evaluation of the job description vs each candidate profile.
 * Final score = 40% rule + 60% AI. If the AI call fails or no API key is
 * configured, the rule-based ranking is returned on its own, so HR always
 * gets a result.
 *
 * The job/candidate data arrives in the request body for now. When the
 * job/application modules land, a second endpoint can load applications
 * from the database and pass them into `rankCandidates` unchanged.
 */

const AI_BATCH_SIZE = 10;
const RULE_WEIGHT = 0.4;
const AI_WEIGHT = 0.6;

/**
 * Samiul's scoring blend: 40% rule-based score + 60% AI score.
 * Designed by S M Samiul Hasan for the HireFlow AI shortlist module.
 */
const samiulScoreBlend = (ruleScore: number, aiScore: number): number =>
	Math.round(ruleScore * RULE_WEIGHT + aiScore * AI_WEIGHT);

const normalizeSkill = (skill: string): string =>
	skill.trim().toLowerCase().replace(/\s+/g, " ");

interface IRuleResult {
	ruleScore: number;
	matchedSkills: string[];
	missingSkills: string[];
}

const ruleBasedScore = (
	job: IShortlistJob,
	candidate: IShortlistCandidate,
): IRuleResult => {
	const candidateSkills = new Set(candidate.skills.map(normalizeSkill));

	const matchedSkills = job.requiredSkills.filter((skill) =>
		candidateSkills.has(normalizeSkill(skill)),
	);
	const missingSkills = job.requiredSkills.filter(
		(skill) => !candidateSkills.has(normalizeSkill(skill)),
	);

	// Required skills carry 80 of the 100 rule points.
	const skillScore =
		job.requiredSkills.length === 0
			? 80
			: (matchedSkills.length / job.requiredSkills.length) * 80;

	// Experience carries the remaining 20 points.
	let experienceScore = 20;
	const minExperience = job.minExperienceYears ?? 0;
	if (minExperience > 0) {
		const years = candidate.experienceYears ?? 0;
		experienceScore = Math.min(years / minExperience, 1) * 20;
	}

	return {
		ruleScore: Math.round(skillScore + experienceScore),
		matchedSkills,
		missingSkills,
	};
};

const AiEvaluationSchema = z.object({
	evaluations: z.array(
		z.object({
			candidateId: z.string(),
			aiScore: z.number().min(0).max(100),
			strengths: z.array(z.string()).max(5),
			concerns: z.array(z.string()).max(5),
			summary: z.string().max(500),
		}),
	),
});

type IAiEvaluation = z.infer<typeof AiEvaluationSchema>["evaluations"][number];

const buildPrompt = (
	job: IShortlistJob,
	candidates: IShortlistCandidate[],
): string => {
	// Personal contact details are never sent to the AI provider — only
	// skills, experience and profile text.
	const candidateList = candidates.map((candidate) => ({
		candidateId: candidate.candidateId,
		headline: candidate.headline ?? "",
		skills: candidate.skills,
		experienceYears: candidate.experienceYears ?? null,
		profileText: (candidate.profileText ?? "").slice(0, 2000),
	}));

	return [
		"You are an expert technical recruiter helping an HR team shortlist",
		"candidates for a job. Evaluate each candidate against the job and",
		"return ONLY a JSON object in this exact shape:",
		'{"evaluations":[{"candidateId":"...","aiScore":0-100,',
		'"strengths":["..."],"concerns":["..."],"summary":"one sentence"}]}',
		"",
		"Scoring guide: 85-100 excellent fit, 70-84 good fit, 50-69 partial",
		"fit, below 50 weak fit. Judge skill depth and relevance from the",
		"profile text, not only keyword matches. Keep strengths/concerns short",
		"(max 3 each). Include every candidate exactly once, using the same",
		"candidateId values given below.",
		"",
		`Job title: ${job.title}`,
		`Job description: ${job.description}`,
		`Required skills: ${job.requiredSkills.join(", ")}`,
		`Minimum experience (years): ${job.minExperienceYears ?? 0}`,
		`Nice to have: ${(job.niceToHave ?? []).join(", ") || "none"}`,
		"",
		`Candidates: ${JSON.stringify(candidateList)}`,
	].join("\n");
};

const evaluateBatchWithAi = async (
	job: IShortlistJob,
	candidates: IShortlistCandidate[],
): Promise<Map<string, IAiEvaluation>> => {
	const prompt = buildPrompt(job, candidates);

	// One retry: models occasionally return malformed JSON.
	let lastError: unknown;
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			const raw = await generateJson<unknown>(prompt);
			const parsed = AiEvaluationSchema.parse(raw);
			return new Map(
				parsed.evaluations.map((evaluation) => [
					evaluation.candidateId,
					evaluation,
				]),
			);
		} catch (error) {
			lastError = error;
		}
	}
	throw lastError;
};

const rankCandidates = async (
	payload: IRankCandidatesPayload,
): Promise<IRankCandidatesResult> => {
	const { job, candidates, topN } = payload;

	const ruleResults = new Map<string, IRuleResult>(
		candidates.map((candidate) => [
			candidate.candidateId,
			ruleBasedScore(job, candidate),
		]),
	);

	let aiEvaluations = new Map<string, IAiEvaluation>();
	let aiUsed = false;

	if (isAiConfigured()) {
		try {
			for (let i = 0; i < candidates.length; i += AI_BATCH_SIZE) {
				const batch = candidates.slice(i, i + AI_BATCH_SIZE);
				const batchResult = await evaluateBatchWithAi(job, batch);
				aiEvaluations = new Map([...aiEvaluations, ...batchResult]);
			}
			aiUsed = aiEvaluations.size > 0;
		} catch {
			// AI unavailable: fall through to the rule-based ranking so HR
			// still gets a shortlist.
			aiEvaluations = new Map();
			aiUsed = false;
		}
	}

	const ranked: IRankedCandidate[] = candidates
		.map((candidate) => {
			const rule = ruleResults.get(candidate.candidateId) as IRuleResult;
			const ai = aiEvaluations.get(candidate.candidateId);

			const score = ai
				? samiulScoreBlend(rule.ruleScore, ai.aiScore)
				: rule.ruleScore;

			return {
				candidateId: candidate.candidateId,
				name: candidate.name,
				score,
				ruleScore: rule.ruleScore,
				aiScore: ai ? Math.round(ai.aiScore) : null,
				matchedSkills: rule.matchedSkills,
				missingSkills: rule.missingSkills,
				strengths: ai?.strengths ?? [],
				concerns: ai?.concerns ?? [],
				summary:
					ai?.summary ??
					`Matched ${rule.matchedSkills.length} of ${job.requiredSkills.length} required skills.`,
			};
		})
		.sort((a, b) => b.score - a.score || b.ruleScore - a.ruleScore);

	return {
		ranked: topN ? ranked.slice(0, topN) : ranked,
		totalCandidates: candidates.length,
		aiUsed,
		model: aiUsed ? getAiModel() : null,
		generatedAt: new Date().toISOString(),
	};
};

export const AiShortlistService = {
	rankCandidates,
};
