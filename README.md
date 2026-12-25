# HireFlow — Recruitment & Applicant Tracking System (Backend)

HireFlow is a multi-tenant Applicant Tracking System (ATS) API for recruitment teams. It covers the hiring workflow from job creation and candidate applications through interviews, evaluations, offers, and hiring analytics.

This repository is the **backend only** (REST API, PostgreSQL schema, background schedulers, tests, and docs). There is no frontend application in this repo.

## Tech stack

- **Runtime:** Node.js, TypeScript (ESM), Express 5
- **Database:** PostgreSQL + Prisma 7
- **Validation:** Zod 4
- **Auth:** JWT access/refresh tokens in HTTP-only cookies (Bearer tokens also accepted), bcrypt password hashing
- **Files:** `StorageProvider` interface with `LocalStorageProvider` (local disk) and `CloudinaryStorageProvider` (`cloudinary` SDK, private raw assets)
- **Email/notifications:** persisted notifications + SMTP adapter (`nodemailer`)
- **Docs:** Swagger UI at `/api-docs`, OpenAPI paths in `src/app.ts`, `docs/API.md`, Postman collection
- **Tests:** Vitest + Supertest against a real PostgreSQL test database (`hireflow_test`)

## What HireFlow can do

### Authentication and account security
- Register, login, logout, logout-all, refresh tokens, current user (`/me`), session list and per-session revoke.
- Email verification and resend verification; forgot/reset password and change password.
- Refresh tokens rotate; token reuse revokes the whole token family. Only SHA-256 hashes of refresh/reset/verification tokens are stored.
- Password change/reset revokes active sessions. Auth and recovery routes are rate-limited.
- Platform and organization roles: `SUPER_ADMIN`, `ORGANIZATION_ADMIN`, `RECRUITER`, `HR`, `HIRING_MANAGER`, `INTERVIEWER`, `CANDIDATE`.
- Platform user administration (`/api/v1/users`): paginated searchable user list and counts. `SUPER_ADMIN` can change any other account's platform role (including other super admins), block/reactivate accounts, and soft-delete users; self role/status changes and self-deletion are rejected server-side. `ORGANIZATION_ADMIN` gets a read-only list scoped to members of organizations they administer. Blocking and deletion revoke active refresh sessions immediately; password hashes are never returned.

### Organizations, departments, teams, and invitations
- Create/read/update/delete organizations, manage members and roles, organization stats, and platform-admin organization lifecycle status (`ACTIVE`, `INACTIVE`, `SUSPENDED`, `DELETED`). Organization creation requires an authenticated non-`CANDIDATE` account (`SUPER_ADMIN` or another authorized platform role).
- Last-administrator protection prevents removing/demoting the only organization admin.
- CRUD for departments and teams, team membership management, and department members listing.
- Invitations: create, bulk invite, list, get, resend, cancel, accept, reject. Invitations are bound to the invited email and expire automatically; accepting for a deleted organization is rejected.
- Organization context is resolved from `x-organization-id`, verified against `OrganizationMember` membership, and all tenant data is scoped by `organizationId`. Cross-tenant requests return `403` or `404`.

### Job management
- Create/edit jobs with structured fields (employment/workplace type, experience level, salary range, location, deadlines, expiry, department, hiring manager, etc.).
- Full job status lifecycle: `DRAFT`, `PUBLISHED`, `PAUSED`, `EXPIRED`, `CLOSED`, `ARCHIVED`, with publish/unpublish/pause/close/archive actions and append-only status history (history rows carry `organizationId` for tenant-scoped auditing).
- `DELETE /api/v1/jobs/:id` soft-deletes jobs (`status = DELETED`, `deletedAt` set) and appends a deletion history row; soft-deleted jobs are hidden from organization/public reads and dashboard counts while preserving history and related records.
- Automatic and lazy expiry of published jobs based on `expiresAt`.
- Job list with pagination, search, filters, and sorting; job statistics; append-only status history endpoint.
- Public job browsing: `GET /api/v1/public/jobs` and `GET /api/v1/public/jobs/:slug` expose published, non-expired jobs belonging to `ACTIVE` organizations only.

### Candidate profiles and resumes
- Organization-scoped candidate profiles with search, skill filter, pagination, and soft delete.
- Resume upload (multipart) with magic-byte validation for PDF/DOC/DOCX, 5 MB size cap, SHA-256 checksum, stored metadata, and file storage behind `StorageProvider` (`LocalStorageProvider` on disk or `CloudinaryStorageProvider` using raw, authenticated Cloudinary assets).
- Resumes are never publicly served; downloads use an authenticated streaming endpoint and cross-tenant/soft-deleted resumes return `404`. Cloudinary downloads are fetched server-side through short-lived signed download URLs.

### Applications, pipeline, and screening
- Create applications for published jobs and candidates in the same organization.
- Kanban pipeline view by stage and append-only application status history.
- Stages: `APPLIED`, `SCREENING`, `SHORTLISTED`, `INTERVIEW`, `OFFER`, `HIRED`, `REJECTED`, `WITHDRAWN`, with validated transitions and terminal stages.
- Screening reviews with verdict, rating, notes, normalized tags, and structured rejection reasons/notes.
- Hiring managers can move stages only for jobs assigned to them (`Job.hiringManagerId`); other organization roles keep their existing permissions.

### Interviews, panels, evaluation forms, and feedback
- Schedule/edit/cancel/complete/no-show interviews with duration, timezone, location, and interviewer assignment.
- Multi-person interview panels (`panelistIds`) with eligibility and overlap checks for interviewers and panelists; scheduling a qualifying interview auto-moves the application to `INTERVIEW`.
- Evaluation form templates with weighted criteria; forms lock criteria once evaluations exist.
- One evaluation per evaluator per completed interview, with recommendation, overall rating, strengths/weaknesses, comments, and per-criterion scores.
- Per-interview feedback summary: evaluation count, average rating, recommendation consensus, per-criterion aggregates, and panel submission progress.
- Candidate reschedule requests with approval/rejection, including conflict validation and history.

### Offers and candidate portal
- Organization-managed offers with lifecycle `DRAFT → SENT → ACCEPTED/DECLINED/WITHDRAWN/EXPIRED`, append-only offer events, send/withdraw actions, and automatic expiry.
- Sending an offer moves the application to `OFFER`; applicant accept/decline moves it to `HIRED`/`REJECTED`.
- Authenticated candidate portal (`/api/v1/candidate`): view/edit owned profiles, upload/download own resumes, apply to published jobs, list/detail/withdraw applications, view/respond to interviews, request reschedules, and list/detail/accept/decline non-draft offers.
- Unowned profiles are claimed automatically by matching account email (case-insensitive); portal queries only expose the authenticated user's own data.

### Notifications and reminders
- Persisted notifications with own inbox and organization inbox, read markers, and pagination.
- Notification triggers for application submission, stage changes/withdrawals, offers, interviews, candidate responses, and reschedule events.
- Delivery goes through a `NotificationProvider` adapter (currently SMTP email); delivery failures are logged without rolling back business transactions.
- One-time reminders for due interviews and expiring offers via `POST /api/v1/reminders/dispatch` (`SUPER_ADMIN`) and a 15-minute in-process scheduler.

### Dashboard analytics
- Organization-scoped overview counts for jobs, vacancies, candidates, applications, interviews, evaluations, and forms.
- Recruitment funnel reached-stage counts and conversion rates, optionally filtered by job.
- Time-in-stage average/median/oldest-current metrics, computed live from append-only status history.

### Engineering and quality
- Standard success/error response envelopes, typed `AppError` subclasses, Prisma error mapping, request logging (`pino`), `helmet`, CORS, and rate limiting on sensitive routes. Validation errors for body, params, and query all use the `{ field, message }` shape.
- `npm run build` emits `dist/src/server.js` and `npm start` runs `node dist/src/server.js`.
- Real PostgreSQL integration tests with Supertest, schema validation unit tests, tenant RBAC/isolation matrix, and per-feature test suites.
- Test config fails fast unless `DATABASE_URL` contains `_test`; tables are truncated between tests.

## What HireFlow can't do (yet / out of scope)

### Payments
- No plans, subscriptions, invoices, payment events, or `PaymentProvider` implementation.
- No SSLCommerz/bKash/Nagad or other payment gateway integration. Payments are deferred to a later phase.

### AI features
- No AI resume parsing, candidate-job matching, interview question generation, candidate summaries, skill-gap analysis, or explainable AI insights.
- No ranking or automated hiring decisions.

### Public/anonymous applications
- Public job browsing is available, but there is no anonymous apply endpoint. Applying requires an authenticated candidate portal account (or an authorized organization user creating an application internally).
- Public applicants cannot upload a resume during an anonymous application because anonymous apply is not implemented.

### Integrations and infrastructure
- No frontend in this repository.
- Storage supports local filesystem (`LocalStorageProvider`, default when no Cloudinary URL is configured) and Cloudinary (`CloudinaryStorageProvider` via `STORAGE_PROVIDER=cloudinary` and `CLOUDINARY_URL`); S3/GCS adapters are not implemented. Cloudinary resumes are uploaded as `raw`/`authenticated` assets (not public delivery URLs) with server-generated keys; existence checks use the Admin API and downloads use short-lived signed URLs fetched server-side.
- Email is SMTP only; no external provider such as Resend/SES and no email templates beyond notification content.
- No Google Calendar sync or automatic meeting-link generation.
- No Redis, job queue, or distributed workers. Job expiry and reminder schedulers are in-process timers started by `server.ts`.
- No Docker/CI/CD configuration in the repo. No real-time/WebSocket updates, bulk CSV import/export, or resume virus/malware scanning (uploads use magic-byte and size validation only).
- Notifications are event-driven; there are no user-configurable notification preferences or digest emails.

### Access and lifecycle gaps
- `CANDIDATE` accounts are rejected from organization creation (`POST /api/v1/organizations`); invitation-based organization onboarding is not a separate flow.

## Getting started

1. Copy `.env.example` to `.env` and configure PostgreSQL, JWT, cookies, SMTP, and upload settings. `STORAGE_PROVIDER` is `local` (files under `UPLOAD_DIR`) or `cloudinary` (requires a valid `CLOUDINARY_URL`; when `STORAGE_PROVIDER` is omitted, Cloudinary is selected if `CLOUDINARY_URL` is set, otherwise local).
2. Install dependencies:

   ```bash
   npm install
   ```

3. Generate Prisma client and apply migrations:

   ```bash
   npm run prisma:generate
   npm run prisma:migrate
   ```

4. Seed dev accounts for every role (optional, local development only):

   ```bash
   npm run prisma:seed
   ```

   This creates one active, email-verified account per role plus a second super admin for testing super-admin-to-super-admin actions. All seed accounts use the password `HireFlow@2026` (override the primary super admin with `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD`):

   | Role | Email |
   | --- | --- |
   | `SUPER_ADMIN` | `superadmin@hireflow.test` |
   | `SUPER_ADMIN` (peer) | `superadmin2@hireflow.test` |
   | `ORGANIZATION_ADMIN` | `orgadmin@hireflow.test` |
   | `RECRUITER` | `recruiter@hireflow.test` |
   | `HR` | `hr@hireflow.test` |
   | `HIRING_MANAGER` | `hiringmanager@hireflow.test` |
   | `INTERVIEWER` | `interviewer@hireflow.test` |
   | `CANDIDATE` | `candidate@hireflow.test` |

   Every account except the two super admins is added to a seeded **HireFlow Demo** organization (`slug: hireflow-demo`) with the matching organization role. Re-running the seed restores these passwords, roles and active/verified status. The frontend login page's **Quick sign-in** buttons (dev builds only) use the same accounts.

5. Start development:

   ```bash
   npm run dev
   ```

The API is served at `http://localhost:4000/api/v1` (or `PORT` from env). Swagger UI is at `http://localhost:4000/api-docs`.

## API documentation

- Swagger UI: `/api-docs`
- Full endpoint reference: [`docs/API.md`](docs/API.md)
- Postman collection: [`docs/postman.collection.json`](docs/postman.collection.json)
- Architecture and conventions: [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md)
- Decisions log: [`docs/DECISIONS.md`](docs/DECISIONS.md)

API responses use:

```json
{ "success": true, "message": "...", "data": {} }
```

Errors use:

```json
{ "success": false, "message": "...", "errors": [] }
```

Organization-scoped endpoints require `Authorization: Bearer <token>` (or auth cookie) and `x-organization-id`.

## Project structure

```text
src/
  app.ts                 Express app, route mounts, Swagger paths
  server.ts              Server bootstrap + schedulers
  config/                env, Prisma, logger
  middlewares/           auth, organization context, validation, upload, errors
  services/              auth boundary helpers, email, candidate identity, storage, notifications
  modules/               feature modules (route/controller/service/validation)
    organization/ department/ team/ invitation/ job/ candidate/ application/
    interview/ evaluation/ offer/ candidate-portal/ notification/ reminder/ dashboard/
  utils/                 response helpers, errors, jwt, cookies
prisma/
  schema.prisma          Data model
  migrations/            Additive migrations
tests/                   Vitest + Supertest integration and unit tests
docs/                    API reference, conventions, decisions, Postman collection
```

## Tests

Tests run against a dedicated PostgreSQL database whose name contains `_test`. The test config loads `.env.test` with override and refuses to run if `DATABASE_URL` does not contain `_test`.

```bash
npm test
```

Run a scoped suite while developing:

```bash
npx vitest run tests/<feature>.test.ts
```

Type-check the project:

```bash
npx tsc --noEmit
```
