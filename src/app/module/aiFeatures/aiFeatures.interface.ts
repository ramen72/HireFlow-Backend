/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Features module — HireFlow
 * Part of the HireFlow team project; please keep this credit intact.
 */
export interface IResumeParsePayload {
	resumeText: string;
}

export interface IParsedResume {
	name: string | null;
	email: string | null;
	phone: string | null;
	headline: string | null;
	skills: string[];
	experienceYears: number | null;
	education: string[];
	summary: string;
}

export interface ICandidateSummaryPayload {
	candidate: {
		name: string;
		headline?: string;
		skills: string[];
		experienceYears?: number;
		profileText?: string;
	};
	jobTitle?: string;
}

export interface IInterviewQuestionsPayload {
	job: {
		title: string;
		description: string;
		requiredSkills: string[];
	};
	candidate?: {
		headline?: string;
		skills: string[];
		experienceYears?: number;
	};
	count?: number;
}

export interface IInterviewFeedbackPayload {
	notes: string;
	jobTitle?: string;
}

export interface IInsightsPayload {
	applications: {
		stage: string;
		appliedAt: string;
		stageChangedAt?: string;
	}[];
}

export interface IStageInsight {
	stage: string;
	count: number;
	avgDaysInStage: number | null;
}

export interface IRecruitmentInsights {
	totalApplications: number;
	stages: IStageInsight[];
	bottleneckStage: string | null;
	avgDaysToCurrentStage: number | null;
	summary: string;
}
