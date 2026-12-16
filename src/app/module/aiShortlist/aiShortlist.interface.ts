/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Shortlist module — HireFlow
 * Part of the HireFlow team project; please keep this credit intact.
 */
export interface IShortlistJob {
	title: string;
	description: string;
	requiredSkills: string[];
	minExperienceYears?: number;
	niceToHave?: string[];
}

export interface IShortlistCandidate {
	candidateId: string;
	name: string;
	headline?: string;
	skills: string[];
	experienceYears?: number;
	profileText?: string;
}

export interface IRankCandidatesPayload {
	job: IShortlistJob;
	candidates: IShortlistCandidate[];
	topN?: number;
}

export interface IRankedCandidate {
	candidateId: string;
	name: string;
	/** Final score 0-100: 40% rule-based + 60% AI (rule-only if AI fails). */
	score: number;
	ruleScore: number;
	aiScore: number | null;
	matchedSkills: string[];
	missingSkills: string[];
	strengths: string[];
	concerns: string[];
	summary: string;
}

export interface IRankCandidatesResult {
	ranked: IRankedCandidate[];
	totalCandidates: number;
	aiUsed: boolean;
	model: string | null;
	generatedAt: string;
}
