# HireFlow Backend API

Base path: `/api/v1`. Authenticated routes accept `Authorization: Bearer <accessToken>` (or the auth cookie). Organization-scoped routes read `x-organization-id` and require `OrganizationMember` membership (with canonical middleware fallback: platform `SUPER_ADMIN` without a membership row resolves as `ORGANIZATION_ADMIN`). Success envelope: `{ "success": true, "message": "...", "data": ... }`; error envelope: `{ "success": false, "message": "...", "errors": [...] }`.

## Job Management

Canonical job module from `origin/development-branch` (adopted during integration). All organization job endpoints require authentication and `x-organization-id`; cross-tenant job ids resolve as 404 and a mismatched organization context header returns 403. `SUPER_ADMIN` without membership may resolve an organization context as `ORGANIZATION_ADMIN`.

| Method | Path | Access (organization role) | Description |
|---|---|---|---|
| POST | `/jobs` | ORGANIZATION_ADMIN, RECRUITER, HR | Create a DRAFT job. Required: `title` (3-180), `employmentType` (FULL_TIME/PART_TIME/CONTRACT/INTERNSHIP/TEMPORARY), `workplaceType` (ONSITE/REMOTE/HYBRID), `experienceLevel` (ENTRY/JUNIOR/MID/SENIOR/LEAD/EXECUTIVE). Optional: `departmentId`, `hiringManagerId`, `slug` (auto from title), `jobCode` (auto `JOB-xxxx`), `description`, `responsibilities`, `requirements`, `qualifications`, `experienceMin`/`experienceMax` (min <= max), `educationLevel`, `vacancies`, `country`, `city`, `address`, `salaryMin`/`salaryMax` (min <= max), `salaryCurrency` (default USD), `salaryPeriod` (default YEAR), `isSalaryDisclosed`, `applicationDeadline`, `expiresAt`. |
| GET | `/jobs` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | List organization jobs. Query: `page`, `limit`, `search` (title), `departmentId`, `employmentType`, `workplaceType`, `experienceLevel`, `country`, `city`, `salaryMin`, `salaryMax`, `status` (DRAFT/PUBLISHED/PAUSED/EXPIRED/CLOSED/ARCHIVED), `publishedFrom`, `publishedTo`, `sortBy` (createdAt/updatedAt/publishedAt/title/salaryMax), `sortOrder` (asc/desc). Lazily expires due PUBLISHED jobs. |
| GET | `/jobs/:id` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | Get job with department, hiringManager, createdBy. |
| PATCH | `/jobs/:id` | ORGANIZATION_ADMIN, RECRUITER, HR | Update non-closed/non-archived job fields; validates relations and salary/experience ranges (400/409). |
| DELETE | `/jobs/:id` | ORGANIZATION_ADMIN | Delete job (hard delete with cascade history). |
| POST | `/jobs/:id/publish` | ORGANIZATION_ADMIN, RECRUITER, HR | Change status to PUBLISHED from allowed state; sets publishedAt/expiresAt (default +30 days, or body `expiresAt`/deadline), appends history. Body: `reason?`, `expiresAt?`. |
| POST | `/jobs/:id/unpublish` | ORGANIZATION_ADMIN, RECRUITER, HR | PUBLISHED/PAUSED -> DRAFT (body `reason?`). |
| POST | `/jobs/:id/pause` | ORGANIZATION_ADMIN, RECRUITER, HR | PUBLISHED -> PAUSED (body `reason?`). |
| POST | `/jobs/:id/close` | ORGANIZATION_ADMIN | Allowed status -> CLOSED; sets closedAt; body `reason?`. |
| POST | `/jobs/:id/archive` | ORGANIZATION_ADMIN | Allowed status -> ARCHIVED; body `reason?`. |
| GET | `/jobs/:id/history` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | Append-only status history ordered newest first (`previousStatus`, `newStatus`, `changedById`, `reason`). |
| GET | `/jobs/statistics` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | Counts: `totalJobs`, `draftJobs`, `publishedJobs`, `expiredJobs`, `closedJobs`, `activeVacancies` (lazy expiry applied). |
| GET | `/public/jobs` | Public | List PUBLISHED jobs only (not expired/deadline passed); query `page`, `limit`, `search`, `departmentId`, `employmentType`, `workplaceType`, `experienceLevel`, `country`, `city`, `salaryMin`, `salaryMax`, `sortBy`, `sortOrder`. |
| GET | `/public/jobs/:slug` | Public | Get one PUBLISHED job by slug; hidden if paused/closed/archived/expired (404). |

Job status lifecycle: `DRAFT`, `PUBLISHED`, `PAUSED`, `EXPIRED`, `CLOSED`, `ARCHIVED`. The expiry scheduler (`src/modules/job/job.scheduler.ts`, started in `src/server.ts`) and lazy expiry checks on list/stats/public reads move due PUBLISHED jobs to EXPIRED and append a history row (`reason: "Automatic expiry"`). History rows are append-only (`JobStatusHistory` stores `previousStatus`, `newStatus`, `reason`, `changedById`; no organizationId column in the canonical dev schema).

Job responses: create/get/update/publish/unpublish/pause/close/archive return `{ job }`; list returns `{ items, pagination: { page, limit, total, totalPages } }`; history returns `{ history }`; statistics returns counts directly in `data`; delete returns `{}`.

## Candidate Management & Resumes

All candidate endpoints require authentication and an organization context (`x-organization-id`). Candidate profiles and resumes are platform-level, user-owned records; an organization's talent pool is represented by its `OrganizationCandidate` link. Organization endpoints only read/write candidates linked to the caller's organization, and cross-tenant candidate/resume ids resolve as 404; wrong organization context resolves as 403.

| Method | Path | Access (organization role) | Description |
|---|---|---|---|
| POST | `/candidates` | ORGANIZATION_ADMIN, RECRUITER, HR | Add a candidate to the organization's talent pool. Body: `fullName`, `email` (lowercased, globally unique), optional `phone`, `location`, `headline`, `summary`, `skills` (string[]), `experienceYears`, `linkedinUrl`, `portfolioUrl`. Creates a global `CandidateProfile` when the email is new and links it to the organization. Returns 409 if the email already exists in this organization or belongs to another organization's profile. Re-submitting an email whose organization link was deleted restores that link and updates the profile. |
| GET | `/candidates` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | List non-deleted candidates linked to this organization's talent pool. Query: `page` (default 1), `limit` (1-100, default 20), `search` (fullName/email/headline), `skill` (exact skill match), `status` (ACTIVE/ARCHIVED). Returned candidates include `organizationId` and the organization-link `status`. |
| GET | `/candidates/:id` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | Get the global candidate profile with resumes visible to this organization: resumes uploaded by organization staff or attached to an application in this organization (active metadata only, never `storageKey`). |
| PATCH | `/candidates/:id` | ORGANIZATION_ADMIN, RECRUITER, HR | Update the global profile fields; nullable fields accept `null` to clear (clearing `skills` stores `[]`); `status` updates this organization's link (`ACTIVE`/`ARCHIVED`). Duplicate email returns 409. |
| DELETE | `/candidates/:id` | ORGANIZATION_ADMIN | Remove the candidate from this organization's pool (link `status: DELETED` + `deletedAt`); the global profile and resumes are kept for the candidate and other organizations. Hidden from this organization's list/get; re-adding the same email in this organization restores the link. |
| POST | `/candidates/:id/resumes` | ORGANIZATION_ADMIN, RECRUITER, HR | Upload a resume for a linked candidate as multipart/form-data field `resume`. Validates magic bytes (PDF `%PDF-`, DOC OLE signature, DOCX zip containing `word/`), max 5MB (413 over limit), rejects empty/unsupported/spoofed files with 400. Stores candidate-scoped `storageKey` (`candidates/<candidateId>/<uuid>.<ext>`), detected `mimeType`, `sizeBytes`, `checksumSha256` in DB and file via `StorageProvider` (`local` filesystem under `UPLOAD_DIR`, or `cloudinary` raw/authenticated private assets). Returns `{ resume }` (no `storageKey`). |
| GET | `/candidates/:id/resumes/:resumeId/download` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | Authenticated file stream from storage with `Content-Type`, `Content-Length`, `Content-Disposition: attachment`; never publicly static. The candidate must be linked to the organization and the resume must be visible to it (uploaded by organization staff or attached to an application in that organization). Missing/cross-tenant/unshared/soft-deleted resume returns 404. With Cloudinary, the file is fetched server-side through a short-lived signed download URL. |

Storage provider configuration: set `STORAGE_PROVIDER=local` (files under `UPLOAD_DIR`, default) or `STORAGE_PROVIDER=cloudinary` (requires a valid `CLOUDINARY_URL=cloudinary://<api_key>:<api_secret>@<cloud_name>`). When `STORAGE_PROVIDER` is omitted, Cloudinary is selected when `CLOUDINARY_URL` is present, otherwise local. Cloudinary credentials are only read from `CLOUDINARY_URL`, are never stored in the database or returned in responses, and error messages redact credentials. No API response shape changes between providers.

Candidate responses: create/update/get return `{ candidate }` (`get` includes `resumes`); list returns `{ items, pagination }`; resume upload returns `{ resume }`.

## Application Pipeline

All application endpoints require authentication and an organization context (`x-organization-id`). Cross-tenant application ids resolve as 404; wrong organization context resolves as 403.

| Method | Path | Access (organization role) | Description |
|---|---|---|---|
| POST | `/applications` | ORGANIZATION_ADMIN, RECRUITER, HR | Create an application for a PUBLISHED job (canonical Job model; rejected if status is not PUBLISHED or `expiresAt`/`applicationDeadline` has passed) and non-deleted candidate in the same organization; starts in `APPLIED` and records initial status history. Duplicate candidate+job (including soft-deleted) returns 409; invalid/foreign job or candidate returns 409. |
| GET | `/applications` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | List non-deleted applications. Query: `page` (default 1), `limit` (1-100, default 20), `status` (any stage except DELETED), `jobId`, `candidateId`. |
| GET | `/applications/pipeline` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | Kanban view for a job (`jobId` query required, job must belong to org or 404). Returns `{ stages: [{ status, count, applications }] }` in order APPLIED, SCREENING, SHORTLISTED, INTERVIEW, OFFER, HIRED, REJECTED, WITHDRAWN (empty columns included, deleted excluded). |
| GET | `/applications/:id` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | Get application with append-only `statusHistory` ordered oldest-to-newest. |
| PATCH | `/applications/:id` | ORGANIZATION_ADMIN, RECRUITER, HR | Update `notes`, `source`, `coverLetter` (nullable to clear); strict schema rejects other keys such as `status` with 400. No history row added. |
| POST | `/applications/:id/stage` | ORGANIZATION_ADMIN, RECRUITER, HR | Move stage. Body: `status` (pipeline stage, not DELETED), optional `note` (max 1000). Records history row with actor + note; sets `hiredAt`/`rejectedAt`/`withdrawnAt` for terminal stages. Invalid transitions/same stage/terminal moves return 409. |
| DELETE | `/applications/:id` | ORGANIZATION_ADMIN | Soft delete (status DELETED + deletedAt) and append `previous -> DELETED` history row; hidden from list/get/pipeline. |

Application stages: `APPLIED`, `SCREENING`, `SHORTLISTED`, `INTERVIEW`, `OFFER`, `HIRED`, `REJECTED`, `WITHDRAWN` (`DELETED` only via soft delete). Allowed moves: APPLIED -> SCREENING/SHORTLISTED/REJECTED/WITHDRAWN; SCREENING -> SHORTLISTED/REJECTED/WITHDRAWN; SHORTLISTED -> INTERVIEW/OFFER/HIRED/REJECTED/WITHDRAWN; INTERVIEW -> OFFER/HIRED/REJECTED/WITHDRAWN; OFFER -> HIRED/REJECTED/WITHDRAWN. HIRED/REJECTED/WITHDRAWN are terminal.

Application responses: create/update/stage return `{ application }`; get returns `{ application }` with `statusHistory`; list returns `{ items, pagination }`; pipeline returns `{ stages }`; delete returns `{}`. Status history rows are append-only and never rewritten.

## Interview Scheduling & Evaluation Forms

All interview/evaluation endpoints require authentication and an organization context (`x-organization-id`). Cross-tenant interview/form/evaluation ids resolve as 404; a mismatched organization context header resolves as 403; foreign application/job/candidate references return 409.

| Method | Path | Access (organization role) | Description |
|---|---|---|---|
| POST | `/interviews` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER | Schedule an interview for a non-terminal application in the same org. Body: `applicationId`, `interviewerId` (must be an org member with ORGANIZATION_ADMIN/RECRUITER/HR/HIRING_MANAGER/INTERVIEWER role), `title` (2-160), `mode` (ONSITE/VIDEO/PHONE, default VIDEO), `scheduledAt` (future ISO date), `durationMinutes` (15-480, default 60), `timezone` (default UTC), optional `location`, `notes`. Rejects overlapping SCHEDULED interviews for the same interviewer with 409. Appends initial status history `null -> SCHEDULED`. |
| GET | `/interviews` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | List org interviews ordered by `scheduledAt` ascending. Query: `page` (default 1), `limit` (1-100, default 20), `applicationId`, `interviewerId`, `status` (SCHEDULED/COMPLETED/CANCELLED/NO_SHOW), `from`, `to` (ISO dates, from <= to). |
| GET | `/interviews/:id` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | Get interview with interviewer/creator/application summaries, append-only `statusHistory` oldest-to-newest, and submitted `evaluations` with scores. |
| PATCH | `/interviews/:id` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, or the assigned INTERVIEWER | Update a SCHEDULED interview: `interviewerId`, `title`, `mode`, `scheduledAt` (future), `durationMinutes`, `timezone`, nullable `location`/`notes`. Rejects non-SCHEDULED interviews, ineligible interviewers, and overlaps with 409. Other INTERVIEWERs get 403. |
| POST | `/interviews/:id/status` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, or the assigned INTERVIEWER | Transition a SCHEDULED interview to `COMPLETED` (sets `completedAt`), `CANCELLED` (sets `cancelledAt`), or `NO_SHOW`; optional `note`. Appends a status history row; non-SCHEDULED interviews return 409. |
| POST | `/evaluation-forms` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER | Create an evaluation form template. Body: `title` (2-160), optional `description`, optional `jobId` (same-org job), `criteria` (1-20 items: unique case-insensitive `name`, optional `description`, `maxScore` 1-10 default 5, `weight` 1-10 default 1, optional `sortOrder`; default order is array index). Starts `ACTIVE`. |
| GET | `/evaluation-forms` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | List forms ordered newest first with criteria. Query: `page`, `limit`, `jobId`, `status` (ACTIVE/ARCHIVED). |
| GET | `/evaluation-forms/:id` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | Get a form with criteria ordered by `sortOrder`. |
| PATCH | `/evaluation-forms/:id` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER | Update `title`, `description`, `jobId` (nullable), `status` (ACTIVE/ARCHIVED archive), and/or replace `criteria`. Replacing criteria after any evaluation exists returns 409. |
| POST | `/interviews/:id/evaluations` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, or the assigned interviewer (INTERVIEWER role) | Submit one evaluation per evaluator per COMPLETED interview (non-assigned interviewers 403; duplicate evaluator 409; cancelled/non-completed 409). Body: `formId` (same-org ACTIVE form; if job-scoped, must match the interview application's job), `recommendation` (STRONG_HIRE/HIRE/MAYBE/NO_HIRE/STRONG_NO_HIRE), `overallRating` (1-5), optional `strengths`, `weaknesses`, `comments`, `scores` (`[{ criterionId, score 1..criterion.maxScore, comment? }]`) covering every form criterion exactly once (409 otherwise). |
| GET | `/interviews/:id/evaluations` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | List evaluations for an org interview ordered by `submittedAt` ascending, including evaluator, form summary, scores, and criterion metadata. |
| GET | `/evaluations/:id` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | Get one evaluation with form, evaluator, interview summary, scores, and criterion metadata. |

Interview lifecycle: `SCHEDULED -> COMPLETED | CANCELLED | NO_SHOW`. Rescheduling/editing is only allowed while `SCHEDULED`; `PATCH` does not append a status row. `InterviewStatusHistory` and evaluation rows are append-only/immutable (one evaluation per evaluator/interview; duplicate submissions rejected 409). Evaluation forms with submitted evaluations lock their criteria. Interview responses: create/update/status return `{ interview }`; get returns `{ interview }`; list returns `{ items, pagination }`. Evaluation responses: form create/get/update return `{ form }`, list returns `{ items, pagination }`; submit/get return `{ evaluation }`; interview evaluation list returns `{ evaluations }`. `mode`/status/recommendation enums are Prisma enums stored in `InterviewMode`, `InterviewStatus`, `EvaluationFormStatus`, `EvaluationRecommendation`.

## Dashboard Analytics

Read-only, organization-scoped recruitment analytics. All endpoints require authentication and `x-organization-id`; roles ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER (CANDIDATE gets 403). A `jobId` filter belonging to another organization resolves as 404; malformed query values return 400.

| Method | Path | Access (organization role) | Description |
|---|---|---|---|
| GET | `/dashboard/overview` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | Organization-wide counts: jobs by status (lazily expires due published jobs first) and active vacancies (sum of `vacancies` for PUBLISHED jobs), candidates (active/archived, excluding DELETED), applications total/active/byStatus (excluding DELETED), interviews by status, total evaluations, evaluation forms active/archived, plus `organizationId` and `generatedAt`. |
| GET | `/dashboard/funnel` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | Optional query `jobId`. For non-deleted org applications (optionally filtered by job), computes reached-stage counts `[APPLIED, SCREENING, SHORTLISTED, INTERVIEW, OFFER, HIRED]` from append-only status history (union of history `toStatus` and current status), `conversionRate = count / totalApplications` rounded to 4 decimals, plus `totalApplications`, `rejected`, `withdrawn`, and `currentByStatus` (all pipeline statuses). |
| GET | `/dashboard/time-in-stage` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | Optional query `jobId`. For non-deleted org applications, per stage `[APPLIED, SCREENING, SHORTLISTED, INTERVIEW, OFFER]`: completed durations (history row to next history row, hours), `completedCount`, `averageHours` (2 decimals), `medianHours`, current-stage `currentCount` and `oldestCurrentHours` (age of the longest-waiting application still in that stage, compared to `generatedAt`). Empty metrics are `null`. |

Responses return `{ organizationId, generatedAt, ... }` for overview and `{ filters: { jobId }, generatedAt, ... }` for funnel/time-in-stage; all numbers are computed from live org-scoped rows (no cached/global aggregates).

## RBAC & Tenant Isolation

Cross-cutting authorization hardening (no endpoint shape changes):

- `authenticate` authorizes against the persisted `User.role` and `User.status` from the database, so a stale access-token role claim cannot retain revoked platform privileges.
- Organization context (`x-organization-id`): missing or malformed UUID resolves as 403 `Invalid organization context` / `Organization context is required`. A member of a `DELETED` organization resolves as 404 `Organization not found`. `SUPER_ADMIN` without a membership row resolves as `ORGANIZATION_ADMIN` only when the organization exists and is not `DELETED` (otherwise 404); non-members resolve as 403. Organization-scoped queries and references are filtered by the resolved `organizationId`.
- Organization path binding: all `/organizations/:id*` routes require the path `:id` to equal the resolved `x-organization-id` organization context, otherwise 403 `Organization context does not match requested organization`. Affected routes: `GET/PATCH/DELETE /organizations/:id`, `GET /organizations/:id/members`, `GET /organizations/:id/stats`, `PATCH/DELETE /organizations/:id/members/:memberId`.
- Last-administrator protection: demoting or removing the only `ORGANIZATION_ADMIN` member returns 409 `Organization must retain at least one administrator`.
- Invitations: accepting or rejecting an invitation requires the authenticated user's email to match the invited email (case-insensitive; 403 otherwise); unknown/invalid tokens return 401; accepting for a `DELETED` organization returns 409 `Organization is no longer active`.
- Tenant isolation suite (`tests/rbac-tenancy.test.ts`): route access matrix across ORGANIZATION_ADMIN/RECRUITER/HR/HIRING_MANAGER/INTERVIEWER/CANDIDATE, organization path-mismatch exploit checks, last-admin protection, SUPER_ADMIN fallback edge cases, cross-tenant resource access (404) and cross-tenant reference rejection (409) across departments, teams, invitations, jobs, candidates/resumes, applications, interviews, evaluation forms, evaluations, and dashboard filters, plus list isolation and invitation token/email binding.
- Candidate identity isolation: candidate pool links are organization-scoped (foreign list/get/update/delete/download → 404/403); resumes are candidate-owned and only listed/downloaded by an organization when uploaded by its staff or attached to an application in that organization; the candidate portal exposes one cross-organization profile and resume set (tests in `tests/candidate-portal.test.ts` and `tests/candidate.test.ts`).

## Organization Lifecycle Status

Platform administrators can manage organization availability without editing organization profile fields.

| Method | Path | Access | Description |
|---|---|---|---|
| PATCH | `/organizations/:id/status` | SUPER_ADMIN | Set status to `ACTIVE`, `INACTIVE`, or `SUSPENDED`. `DELETED` is not accepted here (use DELETE); deleted organizations return 404. Non-super-admins receive 403. Non-active organizations are blocked from organization-scoped routes with 403. |

Responses return `{ organization }`.

## Offers

Organization-scoped offer lifecycle for applications in `SHORTLISTED`, `INTERVIEW`, or `OFFER` stage. All routes require authentication and `x-organization-id`; foreign offer ids return 404, mismatched context returns 403, and foreign application references return 409.

| Method | Path | Access (organization role) | Description |
|---|---|---|---|
| POST | `/offers` | ORGANIZATION_ADMIN, RECRUITER, HR | Create a DRAFT offer for a non-deleted same-org application in SHORTLISTED/INTERVIEW/OFFER. Body: `applicationId`, optional `title`, `salary`, optional `currency` (3-letter, defaults from job), optional `salaryPeriod`, `startDate`, optional `expiresAt` (future, default +7 days), optional `benefits`, `terms`. Rejects terminal/applied applications 409, duplicate active (DRAFT/SENT) offer 409. Appends initial `null -> DRAFT` event. |
| GET | `/offers` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER | List org offers; lazily expires due SENT offers first. Query: `page`, `limit`, `status`, `applicationId`, `jobId`, `candidateId`. |
| GET | `/offers/:id` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER | Get offer with candidate/job/application summaries, creator, and append-only `events` oldest-to-newest. |
| PATCH | `/offers/:id` | ORGANIZATION_ADMIN, RECRUITER, HR | Update DRAFT offer fields (`title`, `salary`, `currency`, `salaryPeriod`, `startDate`, `expiresAt`, nullable `benefits`/`terms`). Non-draft returns 409; strict schema rejects status changes. |
| POST | `/offers/:id/send` | ORGANIZATION_ADMIN, RECRUITER, HR | Send DRAFT offer (must not be expired; application must still be SHORTLISTED/INTERVIEW/OFFER). Sets SENT + sentAt, appends event, and moves the application to OFFER with an append-only status history row if not already OFFER. |
| POST | `/offers/:id/withdraw` | ORGANIZATION_ADMIN, RECRUITER, HR | Withdraw DRAFT or SENT offer (sets WITHDRAWN + withdrawnAt, appends event). Settled offers return 409. |

Offer statuses: `DRAFT`, `SENT`, `ACCEPTED`, `DECLINED`, `WITHDRAWN`, `EXPIRED`. SENT offers past `expiresAt` lazily transition to EXPIRED with an event (actor null). Moving an application to HIRED/REJECTED/WITHDRAWN, or a candidate withdrawing it, settles active DRAFT/SENT offers as WITHDRAWN. Responses: create/update/send/withdraw/get return `{ offer }`; list returns `{ items, pagination }`. Offer events are append-only.

## Candidate Portal

Self-service routes for authenticated candidate accounts (typically `CANDIDATE` platform role). Each user has one platform-wide, organization-independent candidate profile that is provisioned automatically on their first portal request (or linked by email to an existing unclaimed profile). Profiles and resumes belong to the candidate, not to any organization; organization access is granted only through talent-pool links and applications. All queries are scoped to the authenticated user's own profile and resources; other candidates' resources resolve as 404.

| Method | Path | Description |
|---|---|---|
| GET | `/candidate/profiles` | List the authenticated candidate's single platform profile (includes all active own resumes metadata, structured `experiences`/`education`, and the pending `parseDraft` if any). Query: `page`, `limit`. No organization object or organization tabs. |
| GET | `/candidate/profiles/:id` | Get own profile with active resumes metadata, `experiences`, `education`, and pending `parseDraft` (or `null`). |
| PATCH | `/candidate/profiles/:id` | Update own profile (`fullName`, nullable `phone`, `location`, `headline`, `summary`, `skills`, `experienceYears`, `linkedinUrl`, `portfolioUrl`). Strict schema rejects email/status changes. |
| POST | `/candidate/profiles/:id/resumes` | Upload own resume (multipart field `resume`; magic-byte PDF/DOC/DOCX; 5MB max). Stored under candidate-scoped key `candidates/<candidateId>/<uuid>.<ext>`. Text is extracted and parsed best-effort; response is `{ resume, parseDraft, parseMessage }`. A parse draft is a suggestion only — profile fields are never modified on upload. Earlier pending drafts become `SUPERSEDED`. Unreadable/scanned files still upload with `parseDraft: null` and a helpful `parseMessage`. |
| GET | `/candidate/profiles/:id/resumes/:resumeId/download` | Authenticated stream of own resume. |
| POST | `/candidate/profiles/:id/experiences` | Add work experience (`company`, `title`, optional nullable `location`, `startDate`, `endDate` as `YYYY-MM`, `isCurrent`, `description`). `endDate` must be on/after `startDate`; current roles clear `endDate`. Returns `{ experience }` (201). |
| PATCH | `/candidate/profiles/:id/experiences/:experienceId` | Partially update own work experience; validates merged date range and forces `endDate: null` when `isCurrent: true`. Returns `{ experience }`. |
| DELETE | `/candidate/profiles/:id/experiences/:experienceId` | Soft-delete own work experience (`deletedAt`). Hidden from profile and recruiter views. |
| POST | `/candidate/profiles/:id/education` | Add education (`institution`, optional nullable `degree`, `fieldOfStudy`, `startDate`, `endDate` as `YYYY-MM`, `description`). `endDate` must be on/after `startDate`. Returns `{ education }` (201). |
| PATCH | `/candidate/profiles/:id/education/:educationId` | Partially update own education entry; validates merged date range. Returns `{ education }`. |
| DELETE | `/candidate/profiles/:id/education/:educationId` | Soft-delete own education entry (`deletedAt`). |
| POST | `/candidate/profiles/:id/parse-drafts/:draftId/apply` | Apply only the selected suggestions from a `PENDING_REVIEW` draft: body `{ profileFields?: [...] (subset of fullName, phone, location, headline, summary, skills, experienceYears, linkedinUrl, portfolioUrl), experienceIndices?: number[], educationIndices?: number[] }`, at least one selection. Unselected profile fields/entries stay untouched; duplicate experience/education rows are skipped and counted. Marks draft `APPLIED` atomically. Returns `{ profile, applied: { profileFields, experiences, education, skippedExperiences, skippedEducation } }`. Empty/invalid selection 400; already resolved/superseded 409. |
| POST | `/candidate/profiles/:id/parse-drafts/:draftId/dismiss` | Dismiss a `PENDING_REVIEW` draft without touching the profile (marks `DISMISSED`). Returns `{ profile }`. Already resolved 409. |
| POST | `/candidate/applications` | Apply to a PUBLISHED, non-expired, non-deadline-passed job in an ACTIVE organization. Body: `jobId`, optional `coverLetter`, optional `source` (default `CANDIDATE_PORTAL`), optional `resumeId` (must belong to own profile; defaults to latest active resume). Reuses the single user profile, creates/upserts the organization's talent-pool link, and records initial `APPLIED` history. Duplicate or closed/expired job 409. |
| GET | `/candidate/applications` | List own non-deleted applications with job summary, resume metadata, and status. Query: `page`, `limit`, `status`. |
| GET | `/candidate/applications/:id` | Get own application with job detail, resume metadata, append-only status history, interviews (including `candidateResponse`), and non-draft offers. Internal notes/createdBy are omitted. |
| POST | `/candidate/applications/:id/withdraw` | Withdraw own non-terminal application (moves to WITHDRAWN + withdrawnAt, appends history, withdraws active offers). Optional `note` (max 1000). Terminal status 409. |
| GET | `/candidate/interviews` | List own interviews with application/job/organization summary. Query: `page`, `limit`, `status`. |
| POST | `/candidate/interviews/:id/respond` | Confirm or decline own SCHEDULED interview: `response` (`CONFIRMED`/`DECLINED`), optional `note`. Records `candidateResponse`, `candidateRespondedAt`, `candidateResponseNote`. Non-scheduled 409, foreign 404. |
| GET | `/candidate/offers` | List own non-draft offers (DRAFT hidden), with job/organization summary and public offer events. Query: `page`, `limit`, `status` (SENT/ACCEPTED/DECLINED/WITHDRAWN/EXPIRED). |
| GET | `/candidate/offers/:id` | Get own non-draft offer (DRAFT/foreign 404). |
| POST | `/candidate/offers/:id/accept` | Accept own SENT non-expired offer while application is OFFER: sets ACCEPTED + acceptedAt/respondedAt, appends event, moves application OFFER -> HIRED with history. Settled/expired 409. |
| POST | `/candidate/offers/:id/decline` | Decline own SENT non-expired offer (optional `reason`): sets DECLINED + declineReason/respondedAt, appends event, moves application OFFER -> REJECTED with history. Settled/expired 409. |

Candidate portal responses follow existing shapes: profile get/update return `{ profile }`, profile list `{ items, pagination }`, resume upload `{ resume, parseDraft, parseMessage }`, application create/get/withdraw `{ application }`, application list `{ items, pagination }`, interview respond `{ interview }`, interviews list `{ items, pagination }`, offer get/accept/decline `{ offer }`, offers list `{ items, pagination }`. Interviews now also expose `candidateResponse`, `candidateRespondedAt`, and `candidateResponseNote`; organization application detail exposes linked resume metadata and `candidateResponse` on interviews.

### Resume Parsing & Structured Profile Sections

Resume uploads (candidate portal and recruiter `POST /candidates/:id/resumes`) run a hybrid parser: text extraction (`unpdf` for PDF, `mammoth` for DOCX, `word-extractor` for DOC), a deterministic rule-based parser, and — when `GEMINI_API_KEY` is configured — optional Google Gemini refinement (`GEMINI_API_KEY`, `GEMINI_MODEL` default `gemini-2.5-flash`, free AI Studio key supported) merged over the rule-based result (contact fields (phone, URLs) keep deterministic values). Without a key (or if the AI call fails) parsing falls back to deterministic suggestions and records a warning. Parsing is best-effort and never blocks or fails the upload.

- Structured profile sections live on `CandidateExperience` and `CandidateEducation` (soft-deleted via `deletedAt`), scoped to the candidate profile. API dates use `YYYY-MM` month strings (`YYYY-MM-01` stored as `@db.Date`).
- Each successful parse persists a `ResumeParseDraft` (`PENDING_REVIEW`) visible to the candidate as `parseDraft` in profile responses; a new parse supersedes any older pending draft. Recruiter uploads produce the same candidate-visible draft; recruiters cannot apply it.
- Parsed draft payload fields: `fullName`, `phone`, `location`, `headline`, `summary`, `skills`, `experienceYears`, `linkedinUrl`, `portfolioUrl`, `experiences[]`, `education[]`. All are suggestions until the candidate explicitly applies selected items via the apply endpoint; applying never overwrites unselected profile values and skips duplicate section entries (matched by company/title/start month/isCurrent or institution/degree/start month).
- Draft lifecycle: `PENDING_REVIEW` → `APPLIED` | `DISMISSED` | `SUPERSEDED`; resolved drafts reject re-apply/dismiss with 409.
- Recruiter `GET /candidates/:id` and organization `GET /applications/:id` now include the candidate's `experiences` and `education` arrays (sorted, soft-deleted rows excluded) alongside existing profile fields. Tenant isolation is unchanged: foreign-org candidate/application reads return 404.

## Screening, Tags & Structured Rejection

Organization-scoped screening review routes require authentication and `x-organization-id`. Reviews are append-only rows; the application stores the latest screening summary fields and normalized tag list.

| Method | Path | Access (organization role) | Description |
|---|---|---|---|
| POST | `/applications/:id/screening-reviews` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | Append a screening review: `verdict` (`ADVANCE`/`HOLD`/`REJECT`), optional `rating` (1-5), optional `notes` (max 2000), optional `tags` (max 20, each 1-40 chars, case-insensitive dedupe preserving first casing). Updates application `screeningVerdict`, `screeningRating`, and `tags`. Terminal applications return 409. Response returns `{ application, review }`. |
| GET | `/applications/:id/screening` | same viewers | Return `{ screening }` with latest summary fields, structured rejection fields, and append-only `screeningReviews` (newest first) with reviewer summary. |
| GET | `/applications?tag=...` | same viewers | Optional exact tag filter (40 chars max) on application list; combined with existing status/jobId/candidateId filters. |

`POST /applications/:id/stage` now accepts optional `rejectionReason` (`NOT_QUALIFIED`, `SKILL_MISMATCH`, `EXPERIENCE_MISMATCH`, `SALARY_MISMATCH`, `LOCATION_MISMATCH`, `POSITION_FILLED`, `OTHER`) and `rejectionNote` (max 1000) only when `status` is `REJECTED`; supplying either for another status returns 400. Rejection fields are stored on the application and included in application responses. Application detail now also includes `screeningReviews` and richer interview data (`panelists`, `rescheduleRequests`).

## Notifications

Notifications are persisted rows created by workflow events and dispatched through the `NotificationProvider` adapter (default adapter delegates to the existing SMTP email helper; failures are logged without failing the business transaction). Recipient matching supports explicit user id or case-insensitive email fallback.

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/notifications` | Authenticated user | List own notifications across organizations. Query: `page`, `limit`, `unreadOnly` (`true`/`false`). Returns `{ items, pagination }`. |
| POST | `/notifications/:id/read` | Authenticated user | Mark own notification read (idempotent). Foreign ids return 404. Returns `{ notification }`. |
| GET | `/notifications/organization` | Authenticated org member (viewer roles incl. CANDIDATE) | List notifications for the current `x-organization-id` addressed to the authenticated user. Same query options. Returns `{ items, pagination }`. |
| POST | `/notifications/organization/:id/read` | same | Mark an organization-scoped notification for the authenticated user read. Foreign org/user ids return 404. Returns `{ notification }`. |

Notification types: `APPLICATION_SUBMITTED`, `APPLICATION_STAGE_CHANGED`, `OFFER_SENT`, `OFFER_ACCEPTED`, `OFFER_DECLINED`, `OFFER_WITHDRAWN`, `INTERVIEW_SCHEDULED`, `INTERVIEW_RESPONDED`, `INTERVIEW_RESCHEDULE_REQUESTED`, `INTERVIEW_RESCHEDULED`, `INTERVIEW_RESCHEDULE_REJECTED`. Notification records include `subject`, `body`, optional `metadata`, and `readAt`.

Workflow triggers:
- Application created (recruiter or candidate portal) -> candidate `APPLICATION_SUBMITTED`.
- Application stage changed -> candidate `APPLICATION_STAGE_CHANGED` (body includes rejection reason/note when present).
- Candidate withdraws -> application creator `APPLICATION_STAGE_CHANGED`.
- Offer sent / withdrawn / expired -> candidate `OFFER_SENT` / `OFFER_WITHDRAWN`.
- Candidate accepts / declines offer -> offer creator `OFFER_ACCEPTED` / `OFFER_DECLINED`.
- Interview scheduled -> candidate `INTERVIEW_SCHEDULED`.
- Candidate confirms/declines interview -> assigned interviewer, creator, and panelists `INTERVIEW_RESPONDED`.
- Candidate requests reschedule -> interviewer, creator, panelists `INTERVIEW_RESCHEDULE_REQUESTED`.
- Reschedule approved/rejected -> candidate `INTERVIEW_RESCHEDULED` / `INTERVIEW_RESCHEDULE_REJECTED`.

## Interview Panels & Reschedule Requests

Interviews support multiple panelists in addition to the primary interviewer. `POST /interviews` and `PATCH /interviews/:id` accept optional `panelistIds` (1-20 UUIDs); the primary `interviewerId` is always included in the panel. Every panelist must be an organization member with an interviewer-capable role and must have no overlapping SCHEDULED interview; overlap checks cover both primary interviewers and panelists. Panelists may update or change status of their assigned interview. Scheduling an interview auto-moves the application to `INTERVIEW` (with append-only status history) when it is in `APPLIED`, `SCREENING`, or `SHORTLISTED`.

| Method | Path | Access | Description |
|---|---|---|---|
| POST | `/interviews` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER | Schedule an interview with optional `panelistIds`; validates panel eligibility/overlap and auto-syncs application to INTERVIEW. Response `{ interview }` includes `panelists`. |
| PATCH | `/interviews/:id` | managers or assigned interviewer/panelist | Update scheduled interview fields including optional `panelistIds` replacement. Response includes `panelists`. |
| GET | `/interviews?interviewerId=...` | viewers | Matches interviews where the user is primary interviewer or a panelist. |
| GET | `/interviews/:id/reschedule-requests` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | List candidate reschedule requests (newest first) with requester/responder summaries. Returns `{ items }`. Foreign interview ids 404. |
| POST | `/interviews/:id/reschedule-requests/:requestId/respond` | managers or assigned interviewer/panelist | Body: `status` (`APPROVED`/`REJECTED`), optional `responseNote` (max 1000). Approval validates the proposed time is future and panel conflict-free, updates interview `scheduledAt`/`durationMinutes`, and appends a SCHEDULED -> SCHEDULED history row noting the new time. Resolved requests 409; foreign ids 404. Returns `{ rescheduleRequest }`. |
| POST | `/candidate/interviews/:id/reschedule-requests` | Authenticated candidate (own interview) | Body: `proposedAt` (future), optional `durationMinutes` (15-480), optional `reason` (max 1000). Only SCHEDULED interviews; one PENDING request per interview (409 duplicate). Foreign interviews 404. Returns `{ rescheduleRequest }` (201). |

Interview detail responses include `panelists` and `rescheduleRequests` with requester/responder summaries; candidate interview responses include `panelists` and `rescheduleRequests` summaries.

## Reminders

Due interviews and offers can be reminded via an explicit SUPER_ADMIN endpoint and a background scheduler started with the server (15-minute interval). Each item is claimed once by setting `reminderSentAt` before notification dispatch, so repeated runs are idempotent.

| Method | Path | Access | Description |
|---|---|---|---|
| POST | `/reminders/dispatch` | SUPER_ADMIN (platform admin) | Dispatch due reminders. Body (all optional, strict): `organizationId` (UUID scopes dispatch to one tenant), `interviewWindowHours` (1-168, default 24), `offerWindowHours` (1-168, default 48). Returns `{ dispatch: { organizationId, interviewReminders, offerReminders, total, checkedAt } }`. |

Dispatch rules:
- SENT offers whose `expiresAt` has passed are first transitioned to EXPIRED (existing offer expiry service, emitting `OFFER_WITHDRAWN` notifications and events).
- Interview reminders: `SCHEDULED` interviews with no `reminderSentAt`, not declined by the candidate, scheduled in the next window (default 24h), on non-deleted applications. Sends candidate `INTERVIEW_REMINDER` with interview/job metadata.
- Offer reminders: `SENT` offers with no `reminderSentAt`, expiring in the next window (default 48h), on active `OFFER` applications. Sends candidate `OFFER_REMINDER` with offer/job/expiry metadata.
- New notification types: `INTERVIEW_REMINDER`, `OFFER_REMINDER`. Reminder notifications appear in the recipient's own and organization notification feeds.

## Per-Interview Feedback Summary

Aggregates submitted evaluations for a single interview into a hiring feedback summary.

| Method | Path | Access (organization role) | Description |
|---|---|---|---|
| GET | `/interviews/:id/evaluations/summary` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | Returns `{ summary }`. Foreign tenant interview ids return 404; CANDIDATE role is forbidden (403). |

Response `summary` includes:
- `interview`: `id`, `organizationId`, `applicationId`, `title`, `status`, `scheduledAt`, `completedAt`, primary `interviewer`, and `application` (`id`, `status`, `job`, `candidate`).
- `evaluationCount`: number of submitted evaluations (all evaluators, including managers outside the panel).
- `averageOverallRating`: mean of `overallRating` rounded to 2 decimals, or `null` when no evaluations exist.
- `recommendationCounts`: counts for every recommendation value (`STRONG_HIRE`, `HIRE`, `MAYBE`, `NO_HIRE`, `STRONG_NO_HIRE`), zero-filled.
- `consensusRecommendation`: unique most-common recommendation, or `null` when there are no evaluations or a tie for most common.
- `criteria`: per-criterion aggregates from submitted scores, ordered by criterion sort order then name: `criterionId`, `criterionName`, `formId`, `formTitle`, `maxScore`, `weight`, `scoreCount`, `averageScore`, `highestScore`, `lowestScore`, `averagePercent` (average score as percentage of maxScore, rounded to 2 decimals).
- `panel`: `{ total, submitted, pending, members }` where `members` lists interview panel members (primary interviewer + panelists; falls back to the primary interviewer for legacy interviews without panel rows) with `userId`, `user`, `submitted`, `evaluationId`, `submittedAt`, and `recommendation`.

Panel evaluation permission: interview panelists (INTERVIEWER role in the interview's `InterviewPanelist` rows) can now submit evaluations alongside managers and the primary interviewer. Unassigned interviewers still receive 403.

`GET /interviews/:id/evaluations` and the interview detail endpoint are unchanged.

## Hiring Manager Stage Permissions

`POST /applications/:id/stage` now also permits organization members with the `HIRING_MANAGER` role, scoped to jobs where they are the assigned hiring manager (`Job.hiringManagerId === authenticated userId`).

| Method | Path | Access | Policy |
|---|---|---|---|
| POST | `/applications/:id/stage` | ORGANIZATION_ADMIN, RECRUITER, HR (any job in org); HIRING_MANAGER (assigned job only); INTERVIEWER/CANDIDATE forbidden | HIRING_MANAGER requests for applications on jobs assigned to another user or with no hiring manager return 403. Foreign-tenant application ids return 404. Stage transitions, append-only history (`changedById` = hiring manager), structured rejection, offer settlement, and candidate notifications are unchanged. |

Hiring managers still cannot create, update (notes/source/cover letter), or delete applications; those remain restricted to ORGANIZATION_ADMIN, RECRUITER, and HR (delete remains ORGANIZATION_ADMIN only). Viewing, screening, and interview/evaluation permissions are unchanged.

## Maintenance Hardening (Quick Fixes)

Cross-cutting fixes; existing endpoint shapes are unchanged:

- `POST /organizations`: `CANDIDATE` accounts now receive `403`; allowed organization roles remain `SUPER_ADMIN`, `ORGANIZATION_ADMIN`, `RECRUITER`, `HR`, `HIRING_MANAGER`, and `INTERVIEWER`.
- `GET /public/jobs` and `GET /public/jobs/:slug`: only jobs from organizations with `status = ACTIVE` are returned. Jobs belonging to `INACTIVE`, `SUSPENDED`, or `DELETED` organizations are hidden (list omits them; slug detail returns `404`) even when the job itself is `PUBLISHED` and unexpired.
- Validation errors: `validateParams` now maps Zod issues to `{ field, message }` (field falls back to `"params"`), matching body/query validation; `400` responses have a consistent `errors` array shape.
- Build/start: `package.json` `start` now runs `node dist/src/server.js`, matching the `tsconfig.json` `rootDir: "."` emit path from `npm run build`.

## Job Soft Delete & Tenant-Scoped History

Data-integrity hardening; `DELETE /jobs/:id` no longer hard-deletes rows:

- `DELETE /jobs/:id` (ORGANIZATION_ADMIN) now performs a soft delete: sets `status = DELETED`, sets `deletedAt`, and appends a `JobStatusHistory` row (`previousStatus`, `newStatus = DELETED`, `changedById` = acting user, `reason = "Job deleted"`). Response remains `200 {}`. Deleting an already-deleted or foreign-tenant job returns `404`.
- Soft-deleted jobs are excluded from organization job list/get/update/status actions/history, public job list/detail, job statistics (`totalJobs`), and dashboard overview job counts. Related applications and all history rows remain stored for audit and referential integrity. `DELETED` is internal to the `JobStatus` enum and is not accepted by `GET /jobs?status=`.
- `JobStatusHistory` now has a required `organizationId` (indexed with `createdAt`, FK to `Organization`). All history writes (`publish`/`pause`/`unpublish`/`close`/`archive`, automatic expiry, and soft delete) persist the job's organization; history reads are filtered by both `jobId` and `organizationId`. History responses include `organizationId`.
- Migration: `20261223220000_job_soft_delete_history_organization` adds `JobStatus.DELETED`, `Job.deletedAt`, and backfills `JobStatusHistory.organizationId` from the parent job before enforcing `NOT NULL`.

## User Administration

Platform account administration under `/api/v1/users`. All endpoints require authentication. Read endpoints allow `SUPER_ADMIN` (every non-deleted user) and `ORGANIZATION_ADMIN` (read-only, scoped to users who are members of non-deleted organizations where the caller holds the `ORGANIZATION_ADMIN` organization role). Mutations are `SUPER_ADMIN` only; organization admins receive `403`. Responses never include `passwordHash` or token data.

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/users` | SUPER_ADMIN; ORGANIZATION_ADMIN (read-only, scoped) | List users ordered by `createdAt` asc. Query: `page` (default 1), `limit` (1-100, default 20), `search` (name/email, case-insensitive), `role` (any platform role), `status` (`ACTIVE`/`BLOCKED`/`DELETED`). Without `status`, `DELETED` users are excluded. Returns `{ items, pagination }` with safe fields: `id`, `name`, `email`, `role`, `status`, `emailVerifiedAt`, `createdAt`, `updatedAt`. |
| GET | `/users/stats` | SUPER_ADMIN; ORGANIZATION_ADMIN (scoped) | Counts for the caller's visible users: `total` (non-deleted), `staff` (non-deleted `SUPER_ADMIN`/`ORGANIZATION_ADMIN`), `suspended` (`BLOCKED`). |
| PATCH | `/users/:id/role` | SUPER_ADMIN | Body `{ role }` (any platform role, strict schema). Changes `User.role` only (not organization memberships). Takes effect on the target's next request because access tokens are authorized against the persisted `User.role`. A super admin cannot change their own role (`403` "You cannot change your own role"), even to the same role; super admins may change other super admins. Missing or `DELETED` target returns `404`. Returns `{ user }`. |
| PATCH | `/users/:id/status` | SUPER_ADMIN | Body `{ status }` (`ACTIVE` or `BLOCKED`, strict schema). A super admin cannot change their own status (`403`). `BLOCKED` takes effect immediately on access tokens and revokes all active `RefreshToken` sessions in the same transaction; `ACTIVE` reactivates. Missing or `DELETED` target returns `404`. Returns `{ user }`. |
| DELETE | `/users/:id` | SUPER_ADMIN | Soft delete: sets `status = DELETED` and revokes active refresh sessions in one transaction; row and history remain for referential integrity. Self-deletion returns `403` "You cannot delete your own account"; missing or already-`DELETED` target returns `404`. Returns `{}`. |

Role/status IDs are validated as UUIDs (`400` on invalid ids, roles, statuses, unknown body keys, or out-of-range pagination). Existing sessions need no explicit access-token revocation: `authenticate` reloads the user and rejects non-`ACTIVE` accounts (`403` "Account is not active"), and refresh rejects deleted/blocked users. Organization admins' scope is fixed to organizations where they hold `ORGANIZATION_ADMIN` membership; deleted organizations and their members are excluded from that read-only scope. No schema or migration changes were needed.
