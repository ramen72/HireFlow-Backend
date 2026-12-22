import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import { pinoHttp } from "pino-http";
import swaggerUi from "swagger-ui-express";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";
import authRoutes from "./routes/auth.routes.js";
import { errorHandler } from "./middlewares/error.js";
import { notFound } from "./middlewares/notFound.js";

export const app = express();

app.disable("x-powered-by");
app.use(helmet());
app.use(cors({
  origin: env.FRONTEND_URL,
  credentials: true,
  methods: ["GET", "POST", "DELETE", "OPTIONS"]
}));
app.use(pinoHttp({ logger }));
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser(env.COOKIE_SECRET));

const openApi = {
  openapi: "3.0.3",
  info: { title: "HireFlow Authentication API", version: "1.0.0" },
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
    "/auth/me": { get: { summary: "Get current user", security: [{ bearerAuth: [] }], responses: { "200": { description: "Current user" } } } }
  }
};

app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(openApi));
app.use("/api/v1/auth", authRoutes);
app.use(notFound);
app.use(errorHandler);
