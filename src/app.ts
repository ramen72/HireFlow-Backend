import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import { pinoHttp } from "pino-http";
import swaggerUi from "swagger-ui-express";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";
import authRoutes from "./routes/auth.routes.js";
import organizationRoutes from "./modules/organization/organization.route.js";
import departmentRoutes from "./modules/department/department.route.js";
import teamRoutes from "./modules/team/team.route.js";
import invitationRoutes from "./modules/invitation/invitation.route.js";
import jobRoutes, { publicJobRouter } from "./modules/job/job.route.js";
import { errorHandler } from "./middlewares/error.js";
import { notFound } from "./middlewares/notFound.js";

export const app = express();

app.disable("x-powered-by");
app.use(helmet());
app.use(cors({
  origin: env.FRONTEND_URL,
  credentials: true,
  methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"]
}));
app.use(pinoHttp({ logger }));
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser(env.COOKIE_SECRET));

const openApi = {
  openapi: "3.0.3",
  info: { title: "HireFlow API", version: "1.0.0" },
  servers: [{ url: "/api/v1" }],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" }
    }
  },
  paths: {
    "/auth/register": {
      post: {
        summary: "Register a candidate",
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["name", "email", "password"], properties: { name: { type: "string" }, email: { type: "string", format: "email" }, password: { type: "string" } } } } } },
        responses: { "201": { description: "Registered" } }
      }
    },
    "/auth/login": {
      post: {
        summary: "Log in",
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["email", "password"], properties: { email: { type: "string" }, password: { type: "string" } } } } } },
        responses: { "200": { description: "Authenticated" } }
      }
    },
    "/auth/me": { get: { summary: "Get current user", security: [{ bearerAuth: [] }], responses: { "200": { description: "Current user" } } } },
    "/organizations": {
      get: { summary: "List organizations", security: [{ bearerAuth: [] }], responses: { "200": { description: "Organization list" } } },
      post: { summary: "Create organization", security: [{ bearerAuth: [] }], responses: { "201": { description: "Organization created" } } }
    },
    "/organizations/{id}": {
      get: { summary: "Get organization", security: [{ bearerAuth: [] }], responses: { "200": { description: "Organization" } } },
      patch: { summary: "Update organization", security: [{ bearerAuth: [] }], responses: { "200": { description: "Organization updated" } } },
      delete: { summary: "Soft delete organization", security: [{ bearerAuth: [] }], responses: { "200": { description: "Organization deleted" } } }
    },
    "/departments": {
      get: { summary: "List departments", security: [{ bearerAuth: [] }], parameters: [{ name: "x-organization-id", in: "header", required: true, schema: { type: "string", format: "uuid" } }], responses: { "200": { description: "Department list" } } },
      post: { summary: "Create department", security: [{ bearerAuth: [] }], parameters: [{ name: "x-organization-id", in: "header", required: true, schema: { type: "string", format: "uuid" } }], responses: { "201": { description: "Department created" } } }
    },
    "/teams": {
      get: { summary: "List teams", security: [{ bearerAuth: [] }], parameters: [{ name: "x-organization-id", in: "header", required: true, schema: { type: "string", format: "uuid" } }], responses: { "200": { description: "Team list" } } },
      post: { summary: "Create team", security: [{ bearerAuth: [] }], parameters: [{ name: "x-organization-id", in: "header", required: true, schema: { type: "string", format: "uuid" } }], responses: { "201": { description: "Team created" } } }
    },
    "/invitations": {
      get: { summary: "List invitations", security: [{ bearerAuth: [] }], parameters: [{ name: "x-organization-id", in: "header", required: true, schema: { type: "string", format: "uuid" } }], responses: { "200": { description: "Invitation list" } } },
      post: { summary: "Send invitation", security: [{ bearerAuth: [] }], parameters: [{ name: "x-organization-id", in: "header", required: true, schema: { type: "string", format: "uuid" } }], responses: { "201": { description: "Invitation sent" } } }
    },
    "/invitations/accept": { post: { summary: "Accept invitation", security: [{ bearerAuth: [] }], responses: { "200": { description: "Invitation accepted" } } } },
    "/invitations/reject": { post: { summary: "Reject invitation", security: [{ bearerAuth: [] }], responses: { "200": { description: "Invitation rejected" } } } },
    "/jobs": {
      get: { summary: "List organization jobs", security: [{ bearerAuth: [] }], parameters: [{ name: "x-organization-id", in: "header", required: true, schema: { type: "string", format: "uuid" } }], responses: { "200": { description: "Job list" } } },
      post: { summary: "Create job", security: [{ bearerAuth: [] }], parameters: [{ name: "x-organization-id", in: "header", required: true, schema: { type: "string", format: "uuid" } }], responses: { "201": { description: "Job created" } } }
    },
    "/jobs/{id}": {
      get: { summary: "Get organization job", security: [{ bearerAuth: [] }], responses: { "200": { description: "Job" } } },
      patch: { summary: "Update job", security: [{ bearerAuth: [] }], responses: { "200": { description: "Job updated" } } },
      delete: { summary: "Delete job", security: [{ bearerAuth: [] }], responses: { "200": { description: "Job deleted" } } }
    },
    "/jobs/{id}/publish": { post: { summary: "Publish job", security: [{ bearerAuth: [] }], responses: { "200": { description: "Job published" } } } },
    "/jobs/{id}/unpublish": { post: { summary: "Unpublish job", security: [{ bearerAuth: [] }], responses: { "200": { description: "Job unpublished" } } } },
    "/jobs/{id}/pause": { post: { summary: "Pause job", security: [{ bearerAuth: [] }], responses: { "200": { description: "Job paused" } } } },
    "/jobs/{id}/close": { post: { summary: "Close job", security: [{ bearerAuth: [] }], responses: { "200": { description: "Job closed" } } } },
    "/jobs/{id}/archive": { post: { summary: "Archive job", security: [{ bearerAuth: [] }], responses: { "200": { description: "Job archived" } } } },
    "/jobs/{id}/history": { get: { summary: "Get job status history", security: [{ bearerAuth: [] }], responses: { "200": { description: "Status history" } } } },
    "/jobs/statistics": { get: { summary: "Get organization job statistics", security: [{ bearerAuth: [] }], responses: { "200": { description: "Job statistics" } } } },
    "/public/jobs": { get: { summary: "List public published jobs", responses: { "200": { description: "Public job list" } } } },
    "/public/jobs/{slug}": { get: { summary: "Get public job by slug", responses: { "200": { description: "Public job" } } } }
  }
};

app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(openApi));
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/organizations", organizationRoutes);
app.use("/api/v1/departments", departmentRoutes);
app.use("/api/v1/teams", teamRoutes);
app.use("/api/v1/invitations", invitationRoutes);
app.use("/api/v1/jobs", jobRoutes);
app.use("/api/v1/public", publicJobRouter);
app.use(notFound);
app.use(errorHandler);
