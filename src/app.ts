// import express from "express";
// import helmet from "helmet";
// import cors from "cors";
// import cookieParser from "cookie-parser";
// import { pinoHttp } from "pino-http";
// import swaggerUi from "swagger-ui-express";
// import { env } from "./config/env.js";
// import { logger } from "./config/logger.js";
// import authRoutes from "./routes/auth.routes.js";
// import userRoutes from "./modules/user/user.route.js";
// import organizationRoutes from "./modules/organization/organization.route.js";
// import departmentRoutes from "./modules/department/department.route.js";
// import teamRoutes from "./modules/team/team.route.js";
// import invitationRoutes from "./modules/invitation/invitation.route.js";
// import jobRoutes, { publicJobRouter } from "./modules/job/job.route.js";
// import candidateRoutes from "./modules/candidate/candidate.route.js";
// import applicationRoutes from "./modules/application/application.route.js";
// import interviewRoutes from "./modules/interview/interview.route.js";
// import {
//   evaluationFormRouter,
//   interviewEvaluationRouter,
//   evaluationRouter,
// } from "./modules/evaluation/evaluation.route.js";
// import dashboardRoutes from "./modules/dashboard/dashboard.route.js";
// import offerRoutes from "./modules/offer/offer.route.js";
// import candidatePortalRoutes from "./modules/candidate-portal/candidate-portal.route.js";
// import notificationRoutes, {
//   ownNotificationRouter,
// } from "./modules/notification/notification.route.js";
// import reminderRoutes from "./modules/reminder/reminder.route.js";
// import paymentRoutes, {
//   paymentWebhookRouter,
// } from "./modules/payment/payment.route.js";
// import { errorHandler } from "./middlewares/error.js";
// import { notFound } from "./middlewares/notFound.js";

// export const app = express();

// app.disable("x-powered-by");
// app.use(helmet());
// app.use(
//   cors({
//     origin: env.FRONTEND_URL,
//     credentials: true,
//     methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
//   }),
// );
// app.use(pinoHttp({ logger }));
// // Stripe webhook needs raw body for signature verification (must be before express.json)
// app.use(
//   "/api/v1/payments/webhook",
//   express.raw({ type: "application/json" }),
//   paymentWebhookRouter,
// );
// app.use(express.json({ limit: "100kb" }));
// app.use(express.urlencoded({ extended: true }));
// app.use(cookieParser(env.STRIPE_SECRET_KEY));

// const openApi = {
//   openapi: "3.0.3",
//   info: { title: "HireFlow API", version: "1.0.0" },
//   servers: [{ url: "/api/v1" }],
//   components: {
//     securitySchemes: {
//       bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
//     },
//   },
//   paths: {
//     "/auth/register": {
//       post: {
//         summary: "Register a candidate",
//         requestBody: {
//           required: true,
//           content: {
//             "application/json": {
//               schema: {
//                 type: "object",
//                 required: ["name", "email", "password"],
//                 properties: {
//                   name: { type: "string" },
//                   email: { type: "string", format: "email" },
//                   password: { type: "string" },
//                 },
//               },
//             },
//           },
//         },
//         responses: { "201": { description: "Registered" } },
//       },
//     },
//     "/auth/login": {
//       post: {
//         summary: "Log in",
//         requestBody: {
//           required: true,
//           content: {
//             "application/json": {
//               schema: {
//                 type: "object",
//                 required: ["email", "password"],
//                 properties: {
//                   email: { type: "string" },
//                   password: { type: "string" },
//                 },
//               },
//             },
//           },
//         },
//         responses: { "200": { description: "Authenticated" } },
//       },
//     },
//     "/auth/me": {
//       get: {
//         summary: "Get current user",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Current user" } },
//       },
//     },
//     "/organizations": {
//       get: {
//         summary: "List organizations",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Organization list" } },
//       },
//       post: {
//         summary: "Create organization",
//         security: [{ bearerAuth: [] }],
//         responses: { "201": { description: "Organization created" } },
//       },
//     },
//     "/organizations/{id}": {
//       get: {
//         summary: "Get organization",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Organization" } },
//       },
//       patch: {
//         summary: "Update organization",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Organization updated" } },
//       },
//       delete: {
//         summary: "Soft delete organization",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Organization deleted" } },
//       },
//     },
//     "/departments": {
//       get: {
//         summary: "List departments",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Department list" } },
//       },
//       post: {
//         summary: "Create department",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "201": { description: "Department created" } },
//       },
//     },
//     "/teams": {
//       get: {
//         summary: "List teams",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Team list" } },
//       },
//       post: {
//         summary: "Create team",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "201": { description: "Team created" } },
//       },
//     },
//     "/invitations": {
//       get: {
//         summary: "List invitations",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Invitation list" } },
//       },
//       post: {
//         summary: "Send invitation",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "201": { description: "Invitation sent" } },
//       },
//     },
//     "/invitations/accept": {
//       post: {
//         summary: "Accept invitation",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Invitation accepted" } },
//       },
//     },
//     "/invitations/reject": {
//       post: {
//         summary: "Reject invitation",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Invitation rejected" } },
//       },
//     },
//     "/jobs": {
//       get: {
//         summary: "List organization jobs",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Job list" } },
//       },
//       post: {
//         summary: "Create job",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "201": { description: "Job created" } },
//       },
//     },
//     "/jobs/{id}": {
//       get: {
//         summary: "Get organization job",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Job" } },
//       },
//       patch: {
//         summary: "Update job",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Job updated" } },
//       },
//       delete: {
//         summary: "Delete job",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Job deleted" } },
//       },
//     },
//     "/jobs/{id}/publish": {
//       post: {
//         summary: "Publish job",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Job published" } },
//       },
//     },
//     "/jobs/{id}/unpublish": {
//       post: {
//         summary: "Unpublish job",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Job unpublished" } },
//       },
//     },
//     "/jobs/{id}/pause": {
//       post: {
//         summary: "Pause job",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Job paused" } },
//       },
//     },
//     "/jobs/{id}/close": {
//       post: {
//         summary: "Close job",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Job closed" } },
//       },
//     },
//     "/jobs/{id}/archive": {
//       post: {
//         summary: "Archive job",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Job archived" } },
//       },
//     },
//     "/jobs/{id}/history": {
//       get: {
//         summary: "Get job status history",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Status history" } },
//       },
//     },
//     "/jobs/statistics": {
//       get: {
//         summary: "Get organization job statistics",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Job statistics" } },
//       },
//     },
//     "/public/jobs": {
//       get: {
//         summary: "List public published jobs",
//         responses: { "200": { description: "Public job list" } },
//       },
//     },
//     "/public/jobs/{slug}": {
//       get: {
//         summary: "Get public job by slug",
//         responses: { "200": { description: "Public job" } },
//       },
//     },
//     "/candidates": {
//       get: {
//         summary: "List candidates",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Candidate list" } },
//       },
//       post: {
//         summary: "Create candidate profile",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "201": { description: "Candidate created" } },
//       },
//     },
//     "/candidates/{id}": {
//       get: {
//         summary: "Get candidate profile with resumes",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Candidate detail" } },
//       },
//       patch: {
//         summary: "Update candidate profile",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Candidate updated" } },
//       },
//       delete: {
//         summary: "Soft delete candidate",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Candidate deleted" } },
//       },
//     },
//     "/candidates/{id}/resumes": {
//       post: {
//         summary:
//           "Upload candidate resume (multipart field 'resume'; PDF/DOC/DOCX; 5MB max)",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "201": { description: "Resume uploaded" },
//           "400": { description: "Invalid file" },
//           "413": { description: "File too large" },
//         },
//       },
//     },
//     "/candidates/{id}/resumes/{resumeId}/download": {
//       get: {
//         summary: "Download candidate resume via authenticated stream",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "resumeId",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Resume file stream" } },
//       },
//     },
//     "/applications": {
//       get: {
//         summary: "List applications",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Application list" } },
//       },
//       post: {
//         summary: "Create application",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "201": { description: "Application created" },
//           "409": { description: "Job/candidate invalid or duplicate" },
//         },
//       },
//     },
//     "/applications/pipeline": {
//       get: {
//         summary: "Kanban pipeline grouped by stage for a job",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "jobId",
//             in: "query",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Pipeline stages" } },
//       },
//     },
//     "/applications/{id}": {
//       get: {
//         summary: "Get application with status history",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Application detail" } },
//       },
//       patch: {
//         summary: "Update application notes/source/cover letter",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Application updated" } },
//       },
//       delete: {
//         summary: "Soft delete application",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Application deleted" } },
//       },
//     },
//     "/applications/{id}/stage": {
//       post: {
//         summary:
//           "Change application pipeline stage (optional structured rejection reason); HIRING_MANAGER allowed only for jobs assigned to them",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "200": { description: "Application stage updated" },
//           "403": { description: "Hiring manager not assigned to this job" },
//           "409": { description: "Invalid stage transition" },
//         },
//       },
//     },
//     "/applications/{id}/screening": {
//       get: {
//         summary:
//           "Get screening summary, tags, rejection reason, and append-only screening reviews",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Screening summary" } },
//       },
//     },
//     "/applications/{id}/screening-reviews": {
//       post: {
//         summary:
//           "Append a screening review (verdict, optional rating/notes/tags)",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "201": { description: "Screening review recorded" },
//           "409": { description: "Application terminal" },
//         },
//       },
//     },
//     "/interviews": {
//       get: {
//         summary: "List interviews",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Interview list" } },
//       },
//       post: {
//         summary: "Schedule interview",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "201": { description: "Interview scheduled" },
//           "409": {
//             description:
//               "Invalid reference, terminal application, or interviewer overlap",
//           },
//         },
//       },
//     },
//     "/interviews/{id}": {
//       get: {
//         summary: "Get interview with status history and evaluations",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Interview detail" } },
//       },
//       patch: {
//         summary: "Update scheduled interview",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "200": { description: "Interview updated" },
//           "409": { description: "Interview not scheduled or overlap" },
//         },
//       },
//     },
//     "/interviews/{id}/status": {
//       post: {
//         summary: "Change interview status (COMPLETED/CANCELLED/NO_SHOW)",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "200": { description: "Interview status updated" },
//           "409": { description: "Invalid status transition" },
//         },
//       },
//     },
//     "/interviews/{id}/reschedule-requests": {
//       get: {
//         summary: "List candidate reschedule requests for an interview",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Reschedule requests" } },
//       },
//     },
//     "/interviews/{id}/reschedule-requests/{requestId}/respond": {
//       post: {
//         summary:
//           "Approve or reject a reschedule request (approval updates schedule)",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "requestId",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "200": { description: "Reschedule request updated" },
//           "409": {
//             description:
//               "Already resolved, interview not scheduled, or conflict",
//           },
//         },
//       },
//     },
//     "/interviews/{id}/evaluations": {
//       get: {
//         summary: "List evaluations for an interview",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Evaluation list" } },
//       },
//       post: {
//         summary: "Submit structured interview evaluation",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "201": { description: "Evaluation submitted" },
//           "409": {
//             description:
//               "Interview not completed, duplicate, or invalid form/scores",
//           },
//         },
//       },
//     },
//     "/interviews/{id}/evaluations/summary": {
//       get: {
//         summary:
//           "Per-interview feedback summary: recommendation counts, consensus, averages, criterion breakdown, and panel submission progress",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "200": { description: "Evaluation summary" },
//           "404": { description: "Interview not found in organization" },
//         },
//       },
//     },
//     "/evaluation-forms": {
//       get: {
//         summary: "List evaluation forms",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Evaluation form list" } },
//       },
//       post: {
//         summary: "Create evaluation form with criteria",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "201": { description: "Evaluation form created" } },
//       },
//     },
//     "/evaluation-forms/{id}": {
//       get: {
//         summary: "Get evaluation form with criteria",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Evaluation form detail" } },
//       },
//       patch: {
//         summary: "Update or archive evaluation form",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "200": { description: "Evaluation form updated" },
//           "409": { description: "Criteria locked after evaluations" },
//         },
//       },
//     },
//     "/evaluations/{id}": {
//       get: {
//         summary: "Get submitted evaluation with scores",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Evaluation detail" } },
//       },
//     },
//     "/organizations/{id}/status": {
//       patch: {
//         summary: "Activate, deactivate or suspend organization (SUPER_ADMIN)",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "200": { description: "Organization status updated" },
//           "403": { description: "Super admin required" },
//         },
//       },
//     },
//     "/offers": {
//       get: {
//         summary: "List organization offers",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Offer list" } },
//       },
//       post: {
//         summary:
//           "Create offer draft for shortlisted/interview/offer application",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "201": { description: "Offer draft created" },
//           "409": { description: "Invalid application or active offer exists" },
//         },
//       },
//     },
//     "/offers/{id}": {
//       get: {
//         summary: "Get offer with append-only events",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "200": { description: "Offer detail" },
//           "404": { description: "Offer not found" },
//         },
//       },
//       patch: {
//         summary: "Update draft offer",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "200": { description: "Offer updated" },
//           "409": { description: "Only draft offers can be updated" },
//         },
//       },
//     },
//     "/offers/{id}/send": {
//       post: {
//         summary: "Send offer and move application to OFFER",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "200": { description: "Offer sent" },
//           "409": {
//             description: "Offer not draft/expired or application terminal",
//           },
//         },
//       },
//     },
//     "/offers/{id}/withdraw": {
//       post: {
//         summary: "Withdraw draft or sent offer",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "200": { description: "Offer withdrawn" },
//           "409": { description: "Offer already settled" },
//         },
//       },
//     },
//     "/candidate/profiles": {
//       get: {
//         summary: "List candidate's own profiles across organizations",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Owned candidate profiles" } },
//       },
//     },
//     "/candidate/profiles/{id}": {
//       get: {
//         summary: "Get own candidate profile",
//         security: [{ bearerAuth: [] }],
//         responses: {
//           "200": { description: "Candidate profile" },
//           "404": { description: "Profile not owned or not found" },
//         },
//       },
//       patch: {
//         summary: "Update own candidate profile",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Candidate profile updated" } },
//       },
//     },
//     "/candidate/profiles/{id}/resumes": {
//       post: {
//         summary:
//           "Upload own resume (multipart field 'resume'; PDF/DOC/DOCX; 5MB max)",
//         security: [{ bearerAuth: [] }],
//         responses: {
//           "201": { description: "Resume uploaded" },
//           "400": { description: "Invalid file" },
//           "413": { description: "File too large" },
//         },
//       },
//     },
//     "/candidate/profiles/{id}/resumes/{resumeId}/download": {
//       get: {
//         summary: "Download own resume via authenticated stream",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Resume file stream" } },
//       },
//     },
//     "/candidate/applications": {
//       get: {
//         summary: "List own applications",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Own applications" } },
//       },
//       post: {
//         summary: "Apply to a published job",
//         security: [{ bearerAuth: [] }],
//         responses: {
//           "201": { description: "Application submitted" },
//           "409": { description: "Job not accepting applications or duplicate" },
//         },
//       },
//     },
//     "/candidate/applications/{id}": {
//       get: {
//         summary: "Get own application with history, interviews and offers",
//         security: [{ bearerAuth: [] }],
//         responses: {
//           "200": { description: "Application detail" },
//           "404": { description: "Application not found" },
//         },
//       },
//     },
//     "/candidate/applications/{id}/withdraw": {
//       post: {
//         summary: "Withdraw own application",
//         security: [{ bearerAuth: [] }],
//         responses: {
//           "200": { description: "Application withdrawn" },
//           "409": { description: "Application terminal" },
//         },
//       },
//     },
//     "/candidate/interviews": {
//       get: {
//         summary: "List own interviews",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Own interviews" } },
//       },
//     },
//     "/candidate/interviews/{id}/respond": {
//       post: {
//         summary: "Confirm or decline own scheduled interview",
//         security: [{ bearerAuth: [] }],
//         responses: {
//           "200": { description: "Interview response recorded" },
//           "409": { description: "Interview not scheduled" },
//         },
//       },
//     },
//     "/candidate/interviews/{id}/reschedule-requests": {
//       post: {
//         summary: "Request a new interview time",
//         security: [{ bearerAuth: [] }],
//         responses: {
//           "201": { description: "Reschedule request submitted" },
//           "409": {
//             description: "Interview not scheduled or request already pending",
//           },
//         },
//       },
//     },
//     "/notifications": {
//       get: {
//         summary:
//           "List own notifications across organizations (optional unreadOnly)",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Notification list" } },
//       },
//     },
//     "/notifications/{id}/read": {
//       post: {
//         summary: "Mark own notification as read",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Notification marked as read" } },
//       },
//     },
//     "/notifications/organization": {
//       get: {
//         summary:
//           "List notifications for the current organization and authenticated user",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Organization notification list" } },
//       },
//     },
//     "/notifications/organization/{id}/read": {
//       post: {
//         summary: "Mark organization notification as read",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Notification marked as read" } },
//       },
//     },
//     "/reminders/dispatch": {
//       post: {
//         summary:
//           "Dispatch due interview and offer reminders (SUPER_ADMIN; optional organizationId/window overrides)",
//         security: [{ bearerAuth: [] }],
//         responses: {
//           "200": { description: "Reminder dispatch counts" },
//           "403": { description: "Super admin required" },
//         },
//       },
//     },
//     "/candidate/offers": {
//       get: {
//         summary: "List own non-draft offers",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "Own offers" } },
//       },
//     },
//     "/candidate/offers/{id}": {
//       get: {
//         summary: "Get own non-draft offer",
//         security: [{ bearerAuth: [] }],
//         responses: {
//           "200": { description: "Offer detail" },
//           "404": { description: "Offer not found" },
//         },
//       },
//     },
//     "/candidate/offers/{id}/accept": {
//       post: {
//         summary: "Accept sent offer (moves application to HIRED)",
//         security: [{ bearerAuth: [] }],
//         responses: {
//           "200": { description: "Offer accepted" },
//           "409": { description: "Offer expired or settled" },
//         },
//       },
//     },
//     "/candidate/offers/{id}/decline": {
//       post: {
//         summary: "Decline sent offer (moves application to REJECTED)",
//         security: [{ bearerAuth: [] }],
//         responses: {
//           "200": { description: "Offer declined" },
//           "409": { description: "Offer expired or settled" },
//         },
//       },
//     },
//     "/dashboard/overview": {
//       get: {
//         summary: "Organization recruitment counts overview",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: { "200": { description: "Dashboard overview counts" } },
//       },
//     },
//     "/dashboard/funnel": {
//       get: {
//         summary:
//           "Application funnel reached-stage counts and conversion rates (optional jobId filter)",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "jobId",
//             in: "query",
//             required: false,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "200": { description: "Recruitment funnel" },
//           "404": { description: "Job not found in organization" },
//         },
//       },
//     },
//     "/dashboard/time-in-stage": {
//       get: {
//         summary:
//           "Average/median completed and current time-in-stage hours (optional jobId filter)",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "x-organization-id",
//             in: "header",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//           {
//             name: "jobId",
//             in: "query",
//             required: false,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "200": { description: "Time-in-stage analytics" },
//           "404": { description: "Job not found in organization" },
//         },
//       },
//     },
//     "/users": {
//       get: {
//         summary:
//           "List users without password hashes (SUPER_ADMIN: all non-deleted users; ORGANIZATION_ADMIN: read-only members of administered organizations); query page, limit, search, role, status",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "page",
//             in: "query",
//             schema: { type: "integer", minimum: 1, default: 1 },
//           },
//           {
//             name: "limit",
//             in: "query",
//             schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
//           },
//           { name: "search", in: "query", schema: { type: "string" } },
//           {
//             name: "role",
//             in: "query",
//             schema: {
//               type: "string",
//               enum: [
//                 "SUPER_ADMIN",
//                 "ORGANIZATION_ADMIN",
//                 "RECRUITER",
//                 "HR",
//                 "HIRING_MANAGER",
//                 "INTERVIEWER",
//                 "CANDIDATE",
//               ],
//             },
//           },
//           {
//             name: "status",
//             in: "query",
//             schema: { type: "string", enum: ["ACTIVE", "BLOCKED", "DELETED"] },
//           },
//         ],
//         responses: {
//           "200": {
//             description:
//               "Paginated users (DELETED excluded unless status=DELETED)",
//           },
//           "403": { description: "Platform admin role required" },
//         },
//       },
//     },
//     "/users/stats": {
//       get: {
//         summary:
//           "User counts scoped to the caller (total non-deleted, platform staff, blocked)",
//         security: [{ bearerAuth: [] }],
//         responses: { "200": { description: "User statistics" } },
//       },
//     },
//     "/users/{id}/role": {
//       patch: {
//         summary:
//           "Change a user's platform role (SUPER_ADMIN; own role forbidden)",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "200": { description: "User role updated" },
//           "400": { description: "Invalid role" },
//           "403": { description: "Self change or non-super-admin forbidden" },
//           "404": { description: "User not found" },
//         },
//       },
//     },
//     "/users/{id}/status": {
//       patch: {
//         summary:
//           "Block or reactivate a user (SUPER_ADMIN; own status forbidden; blocking revokes refresh sessions)",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "200": { description: "User status updated" },
//           "400": { description: "Invalid status" },
//           "403": { description: "Self change or non-super-admin forbidden" },
//           "404": { description: "User not found" },
//         },
//       },
//     },
//     "/users/{id}": {
//       delete: {
//         summary:
//           "Soft-delete a user (SUPER_ADMIN; self-deletion forbidden; revokes refresh sessions)",
//         security: [{ bearerAuth: [] }],
//         parameters: [
//           {
//             name: "id",
//             in: "path",
//             required: true,
//             schema: { type: "string", format: "uuid" },
//           },
//         ],
//         responses: {
//           "200": { description: "User soft-deleted" },
//           "403": { description: "Self deletion or non-super-admin forbidden" },
//           "404": { description: "User not found" },
//         },
//       },
//     },
//   },
// };

// app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(openApi));
// app.use("/api/v1/auth", authRoutes);
// app.use("/api/v1/users", userRoutes);
// app.use("/api/v1/organizations", organizationRoutes);
// app.use("/api/v1/departments", departmentRoutes);
// app.use("/api/v1/teams", teamRoutes);
// app.use("/api/v1/invitations", invitationRoutes);
// app.use("/api/v1/jobs", jobRoutes);
// app.use("/api/v1/public", publicJobRouter);
// app.use("/api/v1/candidates", candidateRoutes);
// app.use("/api/v1/applications", applicationRoutes);
// app.use("/api/v1/interviews", interviewRoutes);
// app.use(
//   "/api/v1/interviews/:interviewId/evaluations",
//   interviewEvaluationRouter,
// );
// app.use("/api/v1/evaluation-forms", evaluationFormRouter);
// app.use("/api/v1/evaluations", evaluationRouter);
// app.use("/api/v1/dashboard", dashboardRoutes);
// app.use("/api/v1/offers", offerRoutes);
// app.use("/api/v1/candidate", candidatePortalRoutes);
// app.use("/api/v1/notifications/organization", notificationRoutes);
// app.use("/api/v1/notifications", ownNotificationRouter);
// app.use("/api/v1/reminders", reminderRoutes);
// app.use("/api/v1/payments", paymentRoutes);
// app.use(notFound);
// app.use(errorHandler);

// export default app;

import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import { pinoHttp } from "pino-http";
import swaggerUi from "swagger-ui-express";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";
import authRoutes from "./routes/auth.routes.js";
import userRoutes from "./modules/user/user.route.js";
import organizationRoutes from "./modules/organization/organization.route.js";
import departmentRoutes from "./modules/department/department.route.js";
import teamRoutes from "./modules/team/team.route.js";
import invitationRoutes from "./modules/invitation/invitation.route.js";
import jobRoutes, { publicJobRouter } from "./modules/job/job.route.js";
import candidateRoutes from "./modules/candidate/candidate.route.js";
import applicationRoutes from "./modules/application/application.route.js";
import aiShortlistingRoutes from "./modules/ai-shortlisting/ai-shortlisting.route.js";
import interviewRoutes from "./modules/interview/interview.route.js";
import {
  evaluationFormRouter,
  interviewEvaluationRouter,
  evaluationRouter,
} from "./modules/evaluation/evaluation.route.js";
import dashboardRoutes from "./modules/dashboard/dashboard.route.js";
import offerRoutes from "./modules/offer/offer.route.js";
import candidatePortalRoutes from "./modules/candidate-portal/candidate-portal.route.js";
import notificationRoutes, {
  ownNotificationRouter,
} from "./modules/notification/notification.route.js";
import reminderRoutes from "./modules/reminder/reminder.route.js";
import paymentRoutes, {
  paymentWebhookRouter,
} from "./modules/payment/payment.route.js";
import chatRoutes from "./modules/chat/chat.route.js";
import { errorHandler } from "./middlewares/error.js";
import { notFound } from "./middlewares/notFound.js";

export const app = express();

app.disable("x-powered-by");
app.use(helmet());
app.use(
  cors({
    origin: env.FRONTEND_URL,
    credentials: true,
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  }),
);
app.use(pinoHttp({ logger }));
// Stripe webhook needs raw body for signature verification (must be before express.json)
app.use(
  "/api/v1/payments/webhook",
  express.raw({ type: "application/json" }),
  paymentWebhookRouter,
);
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser(env.STRIPE_SECRET_KEY));

const openApi = {
  openapi: "3.0.3",
  info: { title: "HireFlow API", version: "1.0.0" },
  servers: [{ url: "/api/v1" }],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
    },
  },
  paths: {
    "/chat": {
      post: {
        summary:
          "AI assistant, streamed with Server-Sent Events (auth and x-organization-id optional)",
        responses: {
          "200": { description: "session, text, done | error events" },
        },
      },
    },
    "/chat/message": {
      post: {
        summary:
          "AI assistant, single JSON answer (auth and x-organization-id optional)",
        responses: {
          "200": { description: "Chat reply" },
          "503": { description: "AI not configured or unavailable" },
        },
      },
    },
    "/auth/register": {
      post: {
        summary: "Register a candidate",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["name", "email", "password"],
                properties: {
                  name: { type: "string" },
                  email: { type: "string", format: "email" },
                  password: { type: "string" },
                },
              },
            },
          },
        },
        responses: { "201": { description: "Registered" } },
      },
    },
    "/auth/login": {
      post: {
        summary: "Log in",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email", "password"],
                properties: {
                  email: { type: "string" },
                  password: { type: "string" },
                },
              },
            },
          },
        },
        responses: { "200": { description: "Authenticated" } },
      },
    },
    "/auth/me": {
      get: {
        summary: "Get current user",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Current user" } },
      },
    },
    "/organizations": {
      get: {
        summary: "List organizations",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Organization list" } },
      },
      post: {
        summary: "Create organization",
        security: [{ bearerAuth: [] }],
        responses: { "201": { description: "Organization created" } },
      },
    },
    "/organizations/{id}": {
      get: {
        summary: "Get organization",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Organization" } },
      },
      patch: {
        summary: "Update organization",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Organization updated" } },
      },
      delete: {
        summary: "Soft delete organization",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Organization deleted" } },
      },
    },
    "/departments": {
      get: {
        summary: "List departments",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Department list" } },
      },
      post: {
        summary: "Create department",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "201": { description: "Department created" } },
      },
    },
    "/teams": {
      get: {
        summary: "List teams",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Team list" } },
      },
      post: {
        summary: "Create team",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "201": { description: "Team created" } },
      },
    },
    "/invitations": {
      get: {
        summary: "List invitations",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Invitation list" } },
      },
      post: {
        summary: "Send invitation",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "201": { description: "Invitation sent" } },
      },
    },
    "/invitations/accept": {
      post: {
        summary: "Accept invitation",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Invitation accepted" } },
      },
    },
    "/invitations/reject": {
      post: {
        summary: "Reject invitation",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Invitation rejected" } },
      },
    },
    "/jobs": {
      get: {
        summary: "List organization jobs",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Job list" } },
      },
      post: {
        summary: "Create job",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "201": { description: "Job created" } },
      },
    },
    "/jobs/{id}": {
      get: {
        summary: "Get organization job",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Job" } },
      },
      patch: {
        summary: "Update job",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Job updated" } },
      },
      delete: {
        summary: "Delete job",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Job deleted" } },
      },
    },
    "/jobs/{id}/publish": {
      post: {
        summary: "Publish job",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Job published" } },
      },
    },
    "/jobs/{id}/unpublish": {
      post: {
        summary: "Unpublish job",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Job unpublished" } },
      },
    },
    "/jobs/{id}/pause": {
      post: {
        summary: "Pause job",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Job paused" } },
      },
    },
    "/jobs/{id}/close": {
      post: {
        summary: "Close job",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Job closed" } },
      },
    },
    "/jobs/{id}/archive": {
      post: {
        summary: "Archive job",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Job archived" } },
      },
    },
    "/jobs/{id}/history": {
      get: {
        summary: "Get job status history",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Status history" } },
      },
    },
    "/jobs/statistics": {
      get: {
        summary: "Get organization job statistics",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Job statistics" } },
      },
    },
    "/public/jobs": {
      get: {
        summary: "List public published jobs",
        responses: { "200": { description: "Public job list" } },
      },
    },
    "/public/jobs/{slug}": {
      get: {
        summary: "Get public job by slug",
        responses: { "200": { description: "Public job" } },
      },
    },
    "/candidates": {
      get: {
        summary: "List candidates linked to the organization talent pool",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Candidate list" } },
      },
      post: {
        summary:
            "Add candidate to talent pool (creates/reuses global profile; 409 if email belongs to another organization)",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
            "201": { description: "Candidate created" },
            "409": {
              description:
                "Email already exists in this or another organization",
            },
          },
      },
    },
    "/candidates/{id}": {
      get: {
        summary:
            "Get linked candidate profile with organization-visible resumes, work experience, and education",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
            "200": { description: "Candidate detail" },
            "404": {
              description: "Candidate not linked to organization",
            },
          },
      },
      patch: {
        summary:
            "Update global candidate profile and organization link status",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
            "200": { description: "Candidate updated" },
            "409": { description: "Duplicate email" },
          },
      },
      delete: {
        summary:
            "Remove candidate from organization talent pool (keeps global profile and resumes)",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
            "200": {
              description: "Candidate removed from organization pool",
            },
          },
      },
    },
    "/candidates/{id}/resumes": {
      post: {
        summary:
          "Upload candidate resume (multipart field 'resume'; PDF/DOC/DOCX; 5MB max) and prepare a candidate-visible parse draft",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "201": {
            description: "Resume uploaded with { resume, parseDraft, parseMessage }",
          },
          "400": { description: "Invalid file" },
          "413": { description: "File too large" },
        },
      },
    },
    "/candidates/{id}/resumes/{resumeId}/download": {
      get: {
        summary: "Download candidate resume via authenticated stream",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "resumeId",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Resume file stream" } },
      },
    },
    "/applications": {
      get: {
        summary: "List applications",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Application list" } },
      },
      post: {
        summary: "Create application",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "201": { description: "Application created" },
          "409": { description: "Job/candidate invalid or duplicate" },
        },
      },
    },
    "/applications/pipeline": {
      get: {
        summary: "Kanban pipeline grouped by stage for a job",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "jobId",
            in: "query",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Pipeline stages" } },
      },
    },
    "/applications/{id}": {
      get: {
        summary: "Get application with status history",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Application detail" } },
      },
      patch: {
        summary: "Update application notes/source/cover letter",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Application updated" } },
      },
      delete: {
        summary: "Soft delete application",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Application deleted" } },
      },
    },
    "/applications/{id}/stage": {
      post: {
        summary:
          "Change application pipeline stage (optional structured rejection reason); HIRING_MANAGER allowed only for jobs assigned to them",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "200": { description: "Application stage updated" },
          "403": { description: "Hiring manager not assigned to this job" },
          "409": { description: "Invalid stage transition" },
        },
      },
    },
    "/applications/{id}/screening": {
      get: {
        summary:
          "Get screening summary, tags, rejection reason, and append-only screening reviews",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Screening summary" } },
      },
    },
    "/applications/{id}/screening-reviews": {
      post: {
        summary:
          "Append a screening review (verdict, optional rating/notes/tags)",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "201": { description: "Screening review recorded" },
          "409": { description: "Application terminal" },
        },
      },
    },
    "/jobs/{id}/ai-shortlist/run": {
      post: { summary: "Run AI shortlisting for a job's active applications (samiulScoreBlend; optional applicationIds subset; never changes application stages)", security: [{ bearerAuth: [] }], parameters: [{ name: "x-organization-id", in: "header", required: true, schema: { type: "string", format: "uuid" } }, { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }], requestBody: { required: false, content: { "application/json": { schema: { type: "object", properties: { applicationIds: { type: "array", items: { type: "string", format: "uuid" } } } } } } }, responses: { "201": { description: "Scoring run completed with ranked items" }, "403": { description: "Role not allowed or hiring manager not assigned to this job" }, "404": { description: "Job not found in organization" }, "409": { description: "Invalid applicationIds subset or too many applications" } } }
    },
    "/jobs/{id}/ai-shortlist": {
      get: { summary: "Ranked AI shortlist for a job (latest score per active application, paginated)", security: [{ bearerAuth: [] }], parameters: [{ name: "x-organization-id", in: "header", required: true, schema: { type: "string", format: "uuid" } }, { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }, { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } }, { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 20 } }], responses: { "200": { description: "Ranked shortlist page" }, "403": { description: "Role not allowed or hiring manager not assigned to this job" }, "404": { description: "Job not found in organization" } } }
    },
    "/applications/{id}/ai-score": {
      get: { summary: "Latest AI score for an application (null if never scored)", security: [{ bearerAuth: [] }], parameters: [{ name: "x-organization-id", in: "header", required: true, schema: { type: "string", format: "uuid" } }, { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }], responses: { "200": { description: "AI score or null" }, "403": { description: "Role not allowed or hiring manager not assigned to this job" }, "404": { description: "Application not found in organization" } } }
    },
    "/applications/{id}/ai-score/feedback": {
      post: { summary: "Record human feedback and/or score override on the latest AI score (never changes application stage)", security: [{ bearerAuth: [] }], parameters: [{ name: "x-organization-id", in: "header", required: true, schema: { type: "string", format: "uuid" } }, { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }], requestBody: { required: true, content: { "application/json": { schema: { type: "object", properties: { feedback: { type: "string", maxLength: 2000, nullable: true }, overrideScore: { type: "number", minimum: 0, maximum: 100, nullable: true } } } } } }, responses: { "200": { description: "Feedback recorded" }, "403": { description: "Role not allowed or hiring manager not assigned to this job" }, "404": { description: "Application not found in organization" }, "409": { description: "No AI score exists yet" } } }
    },
    "/jobs/{id}/ai-shortlist/insights": {
      get: { summary: "Pipeline insights for a job (samiulPipelineInsights: stage counts, avg current age, bottleneck sample>=3, score distribution, top missing skills; rule-derived, no AI call)", security: [{ bearerAuth: [] }], parameters: [{ name: "x-organization-id", in: "header", required: true, schema: { type: "string", format: "uuid" } }, { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }], responses: { "200": { description: "Pipeline insights" }, "403": { description: "Role not allowed or hiring manager not assigned to this job" }, "404": { description: "Job not found in organization" } } }
    },
    "/applications/{id}/ai-candidate-summary": {
      post: { summary: "AI candidate summary from DB profile vs job skills (no name/email/phone sent to Gemini; rule fallback labelled by source; never changes stage)", security: [{ bearerAuth: [] }], parameters: [{ name: "x-organization-id", in: "header", required: true, schema: { type: "string", format: "uuid" } }, { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }], responses: { "200": { description: "Candidate summary with source gemini|rule|rule_fallback" }, "403": { description: "Role not allowed or hiring manager not assigned to this job" }, "404": { description: "Application not found in organization" } } }
    },
    "/interviews/{id}/ai-questions": {
      post: { summary: "AI interview questions for the interview's job/candidate (optional count 1-20; rule template fallback labelled by source)", security: [{ bearerAuth: [] }], parameters: [{ name: "x-organization-id", in: "header", required: true, schema: { type: "string", format: "uuid" } }, { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }], requestBody: { required: false, content: { "application/json": { schema: { type: "object", properties: { count: { type: "integer", minimum: 1, maximum: 20, default: 8 } } } } } }, responses: { "200": { description: "Interview questions with source" }, "403": { description: "Role not allowed or hiring manager not assigned to this job" }, "404": { description: "Interview not found in organization" } } }
    },
    "/interviews/{id}/ai-feedback-summary": {
      post: { summary: "AI summary of submitted interview evaluations (rule fallback = evaluator consensus; never changes stage)", security: [{ bearerAuth: [] }], parameters: [{ name: "x-organization-id", in: "header", required: true, schema: { type: "string", format: "uuid" } }, { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }], responses: { "200": { description: "Feedback summary with source" }, "403": { description: "Role not allowed or hiring manager not assigned to this job" }, "404": { description: "Interview not found in organization" }, "409": { description: "No evaluations submitted yet" } } }
    },
    "/interviews": {
      get: {
        summary: "List interviews",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Interview list" } },
      },
      post: {
        summary: "Schedule interview",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "201": { description: "Interview scheduled" },
          "409": {
            description:
              "Invalid reference, terminal application, or interviewer overlap",
          },
        },
      },
    },
    "/interviews/{id}": {
      get: {
        summary: "Get interview with status history and evaluations",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Interview detail" } },
      },
      patch: {
        summary: "Update scheduled interview",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "200": { description: "Interview updated" },
          "409": { description: "Interview not scheduled or overlap" },
        },
      },
    },
    "/interviews/{id}/status": {
      post: {
        summary: "Change interview status (COMPLETED/CANCELLED/NO_SHOW)",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "200": { description: "Interview status updated" },
          "409": { description: "Invalid status transition" },
        },
      },
    },
    "/interviews/{id}/reschedule-requests": {
      get: {
        summary: "List candidate reschedule requests for an interview",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Reschedule requests" } },
      },
    },
    "/interviews/{id}/reschedule-requests/{requestId}/respond": {
      post: {
        summary:
          "Approve or reject a reschedule request (approval updates schedule)",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "requestId",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "200": { description: "Reschedule request updated" },
          "409": {
            description:
              "Already resolved, interview not scheduled, or conflict",
          },
        },
      },
    },
    "/interviews/{id}/evaluations": {
      get: {
        summary: "List evaluations for an interview",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Evaluation list" } },
      },
      post: {
        summary: "Submit structured interview evaluation",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "201": { description: "Evaluation submitted" },
          "409": {
            description:
              "Interview not completed, duplicate, or invalid form/scores",
          },
        },
      },
    },
    "/interviews/{id}/evaluations/summary": {
      get: {
        summary:
          "Per-interview feedback summary: recommendation counts, consensus, averages, criterion breakdown, and panel submission progress",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "200": { description: "Evaluation summary" },
          "404": { description: "Interview not found in organization" },
        },
      },
    },
    "/evaluation-forms": {
      get: {
        summary: "List evaluation forms",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Evaluation form list" } },
      },
      post: {
        summary: "Create evaluation form with criteria",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "201": { description: "Evaluation form created" } },
      },
    },
    "/evaluation-forms/{id}": {
      get: {
        summary: "Get evaluation form with criteria",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Evaluation form detail" } },
      },
      patch: {
        summary: "Update or archive evaluation form",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "200": { description: "Evaluation form updated" },
          "409": { description: "Criteria locked after evaluations" },
        },
      },
    },
    "/evaluations/{id}": {
      get: {
        summary: "Get submitted evaluation with scores",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Evaluation detail" } },
      },
    },
    "/organizations/{id}/status": {
      patch: {
        summary: "Activate, deactivate or suspend organization (SUPER_ADMIN)",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "200": { description: "Organization status updated" },
          "403": { description: "Super admin required" },
        },
      },
    },
    "/offers": {
      get: {
        summary: "List organization offers",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Offer list" } },
      },
      post: {
        summary:
          "Create offer draft for shortlisted/interview/offer application",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "201": { description: "Offer draft created" },
          "409": { description: "Invalid application or active offer exists" },
        },
      },
    },
    "/offers/{id}": {
      get: {
        summary: "Get offer with append-only events",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "200": { description: "Offer detail" },
          "404": { description: "Offer not found" },
        },
      },
      patch: {
        summary: "Update draft offer",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "200": { description: "Offer updated" },
          "409": { description: "Only draft offers can be updated" },
        },
      },
    },
    "/offers/{id}/send": {
      post: {
        summary: "Send offer and move application to OFFER",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "200": { description: "Offer sent" },
          "409": {
            description: "Offer not draft/expired or application terminal",
          },
        },
      },
    },
    "/offers/{id}/withdraw": {
      post: {
        summary: "Withdraw draft or sent offer",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "200": { description: "Offer withdrawn" },
          "409": { description: "Offer already settled" },
        },
      },
    },
    "/candidate/profiles": {
      get: {
        summary: "List candidate's own profiles across organizations",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Owned candidate profiles" } },
      },
    },
    "/candidate/profiles/{id}": {
      get: {
        summary: "Get own candidate profile",
        security: [{ bearerAuth: [] }],
        responses: {
          "200": { description: "Candidate profile" },
          "404": { description: "Profile not owned or not found" },
        },
      },
      patch: {
        summary: "Update own candidate profile",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Candidate profile updated" } },
      },
    },
    "/candidate/profiles/{id}/resumes": {
      post: {
        summary:
          "Upload own resume (multipart field 'resume'; PDF/DOC/DOCX; 5MB max)",
        security: [{ bearerAuth: [] }],
        responses: {
          "201": { description: "Resume uploaded" },
          "400": { description: "Invalid file" },
          "413": { description: "File too large" },
        },
      },
    },
    "/candidate/profiles/{id}/resumes/{resumeId}/download": {
      get: {
        summary: "Download own resume via authenticated stream",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Resume file stream" } },
      },
    },
    "/candidate/profiles/{id}/experiences": { post: { summary: "Add own work experience (month strings YYYY-MM)", security: [{ bearerAuth: [] }], responses: { "201": { description: "Experience created" }, "400": { description: "Invalid dates or payload" }, "404": { description: "Profile not owned" } } } },
    "/candidate/profiles/{id}/experiences/{experienceId}": {
      patch: { summary: "Update own work experience", security: [{ bearerAuth: [] }], responses: { "200": { description: "Experience updated" }, "400": { description: "Invalid dates or payload" }, "404": { description: "Experience not found" } } },
      delete: { summary: "Soft-delete own work experience", security: [{ bearerAuth: [] }], responses: { "200": { description: "Experience removed" }, "404": { description: "Experience not found" } } }
    },
    "/candidate/profiles/{id}/education": { post: { summary: "Add own education entry (month strings YYYY-MM)", security: [{ bearerAuth: [] }], responses: { "201": { description: "Education created" }, "400": { description: "Invalid dates or payload" }, "404": { description: "Profile not owned" } } } },
    "/candidate/profiles/{id}/education/{educationId}": {
      patch: { summary: "Update own education entry", security: [{ bearerAuth: [] }], responses: { "200": { description: "Education updated" }, "400": { description: "Invalid dates or payload" }, "404": { description: "Education not found" } } },
      delete: { summary: "Soft-delete own education entry", security: [{ bearerAuth: [] }], responses: { "200": { description: "Education removed" }, "404": { description: "Education not found" } } }
    },
    "/candidate/profiles/{id}/parse-drafts/{draftId}/apply": { post: { summary: "Apply selected resume-parse suggestions (never overwrites unselected fields; skips duplicates)", security: [{ bearerAuth: [] }], responses: { "200": { description: "Applied suggestions with updated profile" }, "400": { description: "Empty or out-of-range selection" }, "404": { description: "Draft not found" }, "409": { description: "Draft already resolved or superseded" } } } },
    "/candidate/profiles/{id}/parse-drafts/{draftId}/dismiss": { post: { summary: "Dismiss a pending resume-parse draft without changing the profile", security: [{ bearerAuth: [] }], responses: { "200": { description: "Draft dismissed with updated profile" }, "404": { description: "Draft not found" }, "409": { description: "Draft already resolved or superseded" } } } },
    "/candidate/applications": {
      get: {
        summary: "List own applications",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Own applications" } },
      },
      post: {
        summary: "Apply to a published job (links candidate to organization talent pool)",
        security: [{ bearerAuth: [] }],
        responses: {
          "201": { description: "Application submitted" },
          "409": { description: "Job not accepting applications or duplicate" },
        },
      },
    },
    "/candidate/applications/{id}": {
      get: {
        summary: "Get own application with history, interviews and offers",
        security: [{ bearerAuth: [] }],
        responses: {
          "200": { description: "Application detail" },
          "404": { description: "Application not found" },
        },
      },
    },
    "/candidate/applications/{id}/withdraw": {
      post: {
        summary: "Withdraw own application",
        security: [{ bearerAuth: [] }],
        responses: {
          "200": { description: "Application withdrawn" },
          "409": { description: "Application terminal" },
        },
      },
    },
    "/candidate/interviews": {
      get: {
        summary: "List own interviews",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Own interviews" } },
      },
    },
    "/candidate/interviews/{id}/respond": {
      post: {
        summary: "Confirm or decline own scheduled interview",
        security: [{ bearerAuth: [] }],
        responses: {
          "200": { description: "Interview response recorded" },
          "409": { description: "Interview not scheduled" },
        },
      },
    },
    "/candidate/interviews/{id}/reschedule-requests": {
      post: {
        summary: "Request a new interview time",
        security: [{ bearerAuth: [] }],
        responses: {
          "201": { description: "Reschedule request submitted" },
          "409": {
            description: "Interview not scheduled or request already pending",
          },
        },
      },
    },
    "/notifications": {
      get: {
        summary:
          "List own notifications across organizations (optional unreadOnly)",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Notification list" } },
      },
    },
    "/notifications/{id}/read": {
      post: {
        summary: "Mark own notification as read",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Notification marked as read" } },
      },
    },
    "/notifications/organization": {
      get: {
        summary:
          "List notifications for the current organization and authenticated user",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Organization notification list" } },
      },
    },
    "/notifications/organization/{id}/read": {
      post: {
        summary: "Mark organization notification as read",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Notification marked as read" } },
      },
    },
    "/reminders/dispatch": {
      post: {
        summary:
          "Dispatch due interview and offer reminders (SUPER_ADMIN; optional organizationId/window overrides)",
        security: [{ bearerAuth: [] }],
        responses: {
          "200": { description: "Reminder dispatch counts" },
          "403": { description: "Super admin required" },
        },
      },
    },
    "/candidate/offers": {
      get: {
        summary: "List own non-draft offers",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Own offers" } },
      },
    },
    "/candidate/offers/{id}": {
      get: {
        summary: "Get own non-draft offer",
        security: [{ bearerAuth: [] }],
        responses: {
          "200": { description: "Offer detail" },
          "404": { description: "Offer not found" },
        },
      },
    },
    "/candidate/offers/{id}/accept": {
      post: {
        summary: "Accept sent offer (moves application to HIRED)",
        security: [{ bearerAuth: [] }],
        responses: {
          "200": { description: "Offer accepted" },
          "409": { description: "Offer expired or settled" },
        },
      },
    },
    "/candidate/offers/{id}/decline": {
      post: {
        summary: "Decline sent offer (moves application to REJECTED)",
        security: [{ bearerAuth: [] }],
        responses: {
          "200": { description: "Offer declined" },
          "409": { description: "Offer expired or settled" },
        },
      },
    },
    "/dashboard/overview": {
      get: {
        summary: "Organization recruitment counts overview",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: { "200": { description: "Dashboard overview counts" } },
      },
    },
    "/dashboard/funnel": {
      get: {
        summary:
          "Application funnel reached-stage counts and conversion rates (optional jobId filter)",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "jobId",
            in: "query",
            required: false,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "200": { description: "Recruitment funnel" },
          "404": { description: "Job not found in organization" },
        },
      },
    },
    "/dashboard/time-in-stage": {
      get: {
        summary:
          "Average/median completed and current time-in-stage hours (optional jobId filter)",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "x-organization-id",
            in: "header",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "jobId",
            in: "query",
            required: false,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "200": { description: "Time-in-stage analytics" },
          "404": { description: "Job not found in organization" },
        },
      },
    },
    "/users": {
      get: {
        summary:
          "List users without password hashes (SUPER_ADMIN: all non-deleted users; ORGANIZATION_ADMIN: read-only members of administered organizations); query page, limit, search, role, status",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "page",
            in: "query",
            schema: { type: "integer", minimum: 1, default: 1 },
          },
          {
            name: "limit",
            in: "query",
            schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
          },
          { name: "search", in: "query", schema: { type: "string" } },
          {
            name: "role",
            in: "query",
            schema: {
              type: "string",
              enum: [
                "SUPER_ADMIN",
                "ORGANIZATION_ADMIN",
                "RECRUITER",
                "HR",
                "HIRING_MANAGER",
                "INTERVIEWER",
                "CANDIDATE",
              ],
            },
          },
          {
            name: "status",
            in: "query",
            schema: { type: "string", enum: ["ACTIVE", "BLOCKED", "DELETED"] },
          },
        ],
        responses: {
          "200": {
            description:
              "Paginated users (DELETED excluded unless status=DELETED)",
          },
          "403": { description: "Platform admin role required" },
        },
      },
    },
    "/users/stats": {
      get: {
        summary:
          "User counts scoped to the caller (total non-deleted, platform staff, blocked)",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "User statistics" } },
      },
    },
    "/users/{id}/role": {
      patch: {
        summary:
          "Change a user's platform role (SUPER_ADMIN; own role forbidden)",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "200": { description: "User role updated" },
          "400": { description: "Invalid role" },
          "403": { description: "Self change or non-super-admin forbidden" },
          "404": { description: "User not found" },
        },
      },
    },
    "/users/{id}/status": {
      patch: {
        summary:
          "Block or reactivate a user (SUPER_ADMIN; own status forbidden; blocking revokes refresh sessions)",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "200": { description: "User status updated" },
          "400": { description: "Invalid status" },
          "403": { description: "Self change or non-super-admin forbidden" },
          "404": { description: "User not found" },
        },
      },
    },
    "/users/{id}": {
      delete: {
        summary:
          "Soft-delete a user (SUPER_ADMIN; self-deletion forbidden; revokes refresh sessions)",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "200": { description: "User soft-deleted" },
          "403": { description: "Self deletion or non-super-admin forbidden" },
          "404": { description: "User not found" },
        },
      },
    },
  },
};

app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(openApi));
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/users", userRoutes);
app.use("/api/v1/organizations", organizationRoutes);
app.use("/api/v1/departments", departmentRoutes);
app.use("/api/v1/teams", teamRoutes);
app.use("/api/v1/invitations", invitationRoutes);
// AI shortlisting spans /jobs/:id/... and /applications/:id/..., so its
// router carries full paths and mounts at /api/v1 (before jobs/applications).
app.use("/api/v1", aiShortlistingRoutes);
app.use("/api/v1/jobs", jobRoutes);
app.use("/api/v1/public", publicJobRouter);
app.use("/api/v1/candidates", candidateRoutes);
app.use("/api/v1/applications", applicationRoutes);
app.use("/api/v1/interviews", interviewRoutes);
app.use(
  "/api/v1/interviews/:interviewId/evaluations",
  interviewEvaluationRouter,
);
app.use("/api/v1/evaluation-forms", evaluationFormRouter);
app.use("/api/v1/evaluations", evaluationRouter);
app.use("/api/v1/dashboard", dashboardRoutes);
app.use("/api/v1/offers", offerRoutes);
app.use("/api/v1/candidate", candidatePortalRoutes);
app.use("/api/v1/notifications/organization", notificationRoutes);
app.use("/api/v1/notifications", ownNotificationRouter);
app.use("/api/v1/reminders", reminderRoutes);
app.use("/api/v1/payments", paymentRoutes);
app.use("/api/v1/chat", chatRoutes);
app.use(notFound);
app.use(errorHandler);

export default app;
