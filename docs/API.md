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

All candidate endpoints require authentication and an organization context (`x-organization-id`). Cross-tenant candidate/resume ids resolve as 404; wrong organization context resolves as 403.

| Method | Path | Access (organization role) | Description |
|---|---|---|---|
| POST | `/candidates` | ORGANIZATION_ADMIN, RECRUITER, HR | Create a candidate profile. Body: `fullName`, `email` (lowercased, unique per organization), optional `phone`, `location`, `headline`, `summary`, `skills` (string[]), `experienceYears`, `linkedinUrl`, `portfolioUrl`. Returns 409 on duplicate email in the org. |
| GET | `/candidates` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | List non-deleted candidates. Query: `page` (default 1), `limit` (1-100, default 20), `search` (fullName/email/headline), `skill` (exact skill match), `status` (ACTIVE/ARCHIVED). |
| GET | `/candidates/:id` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | Get candidate profile including active `resumes` metadata (never `storageKey`). |
| PATCH | `/candidates/:id` | ORGANIZATION_ADMIN, RECRUITER, HR | Update profile fields; nullable fields accept `null` to clear (clearing `skills` stores `[]`); `status` accepts ACTIVE/ARCHIVED. Duplicate email returns 409. |
| DELETE | `/candidates/:id` | ORGANIZATION_ADMIN | Soft delete candidate (status DELETED + deletedAt) and mark resumes deletedAt; hidden from list/get. |
| POST | `/candidates/:id/resumes` | ORGANIZATION_ADMIN, RECRUITER, HR | Upload resume as multipart/form-data field `resume`. Validates magic bytes (PDF `%PDF-`, DOC OLE signature, DOCX zip containing `word/`), max 5MB (413 over limit), rejects empty/unsupported/spoofed files with 400. Stores `storageKey`, detected `mimeType`, `sizeBytes`, `checksumSha256` in DB and file via `StorageProvider` (LocalStorage by default under `UPLOAD_DIR`). Returns `{ resume }` (no `storageKey`). |
| GET | `/candidates/:id/resumes/:resumeId/download` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | Authenticated file stream from storage with `Content-Type`, `Content-Length`, `Content-Disposition: attachment`; never publicly static. Missing/cross-tenant/soft-deleted resume returns 404. |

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
