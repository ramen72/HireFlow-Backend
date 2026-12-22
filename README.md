# HireFlow Authentication API

Production-oriented authentication module built with Express, TypeScript, PostgreSQL, and Prisma.

## Setup

1. Copy `.env.example` to `.env` and configure PostgreSQL, JWT, cookies, and SMTP.
2. Install dependencies: `npm install`
3. Generate Prisma: `npm run prisma:generate`
4. Apply migrations: `npm run prisma:migrate`
5. Seed a super administrator: `npm run prisma:seed`
6. Start development: `npm run dev`

Swagger UI is available at `http://localhost:4000/api-docs`.

## Authentication strategy

- Access and refresh tokens are stored in HTTP-only cookies.
- Refresh tokens are opaque to the browser but signed JWT values at the application layer.
- Only SHA-256 hashes of refresh, password-reset, and email-verification tokens are stored.
- Refresh token reuse revokes the entire token family.
- Change-password and reset-password operations revoke active sessions.
- Cross-origin deployments require `FRONTEND_URL` and matching `Secure`/`SameSite=None` production cookies.

## API

Base path: `/api/v1/auth`

| Method | Path | Access |
|---|---|---|
| POST | `/register` | Public |
| POST | `/login` | Public |
| POST | `/refresh-token` | Public |
| POST | `/logout` | Public |
| POST | `/logout-all` | Authenticated |
| GET | `/me` | Authenticated |
| POST | `/forgot-password` | Public, rate limited |
| POST | `/reset-password` | Public, rate limited |
| POST | `/change-password` | Authenticated |
| POST | `/verify-email` | Public |
| POST | `/resend-verification` | Public, rate limited |
| GET | `/sessions` | Authenticated |
| DELETE | `/sessions/:sessionId` | Authenticated |

## Tests

Run `npm test`. Add integration tests against a disposable PostgreSQL database for end-to-end account flows.
