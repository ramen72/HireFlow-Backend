# HireFlow Backend Decisions

## Iteration 1 — Job Management

- Job status lifecycle is `DRAFT -> PUBLISHED -> CLOSED`, `PUBLISHED -> EXPIRED` on `expiresAt`, and any non-deleted status -> `DELETED` for soft delete. Each transition appends a `JobStatusHistory` row (never updates past rows). Creation appends the initial `null -> DRAFT` row.
- Expiry is evaluated lazily on organization-scoped job reads/mutations (`expireDueJobs`) using conditional `updateMany` inside a transaction so concurrent requests cannot append duplicate EXPIRED history. Automatic expiry has no user actor, so `changedById` is nullable and stored as `null` for system transitions.
- Job edits are allowed in DRAFT and PUBLISHED, rejected (409) for CLOSED/EXPIRED. Publish only accepts DRAFT, close only accepts PUBLISHED; republishing closed/expired jobs is out of MVP scope.
- RBAC matches existing organization modules: job create/update/publish/close allow `ORGANIZATION_ADMIN`, `RECRUITER`, `HR`; list/get also allow `HIRING_MANAGER`, `INTERVIEWER`; soft delete is `ORGANIZATION_ADMIN` only.
- `departmentId`/`teamId` on a job must belong to the same organization and not be deleted; when both are supplied the team must belong to the selected department. Violations return 409.
- Currency is normalized to uppercase 3-letter codes; salaries are non-negative integers; `expiresAt` must be in the future on create/update/publish; `salaryMax` must be >= `salaryMin`.
- `validateQuery` fixed as a prerequisite: Express 5 makes `req.query` a getter-only property, so reassigning it threw `TypeError`. The middleware now shadows it with an own data property via `Object.defineProperty`, preserving the existing parsed-`req.query` contract for all controllers. `validateParams` untouched (assignment already works). Pinned by `tests/validate.middleware.test.ts`.
