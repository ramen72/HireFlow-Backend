# HireFlow Backend API

Base path: `/api/v1`. Authenticated routes accept `Authorization: Bearer <accessToken>` (or the auth cookie). Organization-scoped routes read `x-organization-id` and require `OrganizationMember` membership. Success envelope: `{ "success": true, "message": "...", "data": ... }`; error envelope: `{ "success": false, "message": "...", "errors": [...] }`.

## Job Management

All job endpoints require authentication and an organization context (`x-organization-id` header). Cross-tenant job ids resolve as 404.

| Method | Path | Access (organization role) | Description |
|---|---|---|---|
| POST | `/jobs` | ORGANIZATION_ADMIN, RECRUITER, HR | Create a DRAFT job; records initial status history. Body: `title`, `description`, optional `departmentId`, `teamId`, `location`, `employmentType` (FULL_TIME/PART_TIME/CONTRACT/INTERN/TEMPORARY), `workMode` (ONSITE/REMOTE/HYBRID), `salaryMin`, `salaryMax`, `currency`, `vacancies` (default 1), `expiresAt` (ISO date, future). |
| GET | `/jobs` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | List non-deleted jobs. Query: `page` (default 1), `limit` (1-100, default 20), `search` (title/location), `status` (DRAFT/PUBLISHED/CLOSED/EXPIRED), `departmentId`, `teamId`. Lazily marks due PUBLISHED jobs EXPIRED with history. |
| GET | `/jobs/:id` | ORGANIZATION_ADMIN, RECRUITER, HR, HIRING_MANAGER, INTERVIEWER | Get job detail including append-only `statusHistory` ordered oldest-to-newest. |
| PATCH | `/jobs/:id` | ORGANIZATION_ADMIN, RECRUITER, HR | Edit DRAFT or PUBLISHED job; nullable fields accept `null` to clear. CLOSED/EXPIRED jobs return 409. |
| POST | `/jobs/:id/publish` | ORGANIZATION_ADMIN, RECRUITER, HR | Publish a DRAFT job; optional body `expiresAt` (future). Records DRAFT -> PUBLISHED history. Non-draft returns 409. |
| POST | `/jobs/:id/close` | ORGANIZATION_ADMIN, RECRUITER, HR | Close a PUBLISHED job; records PUBLISHED -> CLOSED history. Non-published returns 409. |
| DELETE | `/jobs/:id` | ORGANIZATION_ADMIN | Soft delete (status DELETED + deletedAt); records status -> DELETED history. Hidden from list/get. |

Status lifecycle: `DRAFT -> PUBLISHED -> CLOSED`, `PUBLISHED -> EXPIRED` (automatic when `expiresAt` passes), any non-deleted status -> `DELETED` (soft delete). Status history rows are append-only; automatic expiry stores `changedById: null`.

Job responses: create/update/publish/close return `{ job }`; list returns `{ items, pagination: { page, limit, total, totalPages } }`; get returns `{ job }` with `statusHistory`.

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
