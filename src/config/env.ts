import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().url(),
  PORT: z.coerce.number().int().positive().default(4000),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  FRONTEND_URL: z.string().url(),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_ACCESS_EXPIRES_IN: z.string().default("15m"),
  JWT_REFRESH_EXPIRES_IN: z.string().default("30d"),
  SENDING_MAIL_ID: z.string().min(1).default(""),
  SENDING_MAIL_PASSWORD: z.string().min(6).default(""),
  SMTP_USER: z.string().optional().default(""),
  SMTP_PASS: z.string().optional().default(""),
  UPLOAD_DIR: z.string().min(1).default("uploads"),
  STORAGE_PROVIDER: z.enum(["local", "cloudinary"]).optional(),
  CLOUDINARY_URL: z.string().trim().optional(),
  PAYMENT_PROVIDER: z.enum(["mock", "stripe"]).default("stripe"),
  STRIPE_SECRET_KEY: z.string().trim().optional(),
  COOKIE_DOMAIN: z.string().trim().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().trim().optional(),
  // AI chatbot (all optional: the server starts without them, only /chat is unavailable)
  ANTHROPIC_API_KEY: z.string().trim().optional(),
  ANTHROPIC_CHAT_MODEL: z.string().trim().optional(),
  OPENROUTER_API_KEY: z.string().trim().optional(),
  OPENROUTER_BASE_URL: z.string().trim().optional(),
  OPENROUTER_CHAT_MODEL: z.string().trim().optional(),
  OPENROUTER_FALLBACK_CHAT_MODELS: z.string().trim().optional(),
  OPENROUTER_EMBEDDING_MODEL: z.string().trim().optional(),
  CHAT_MAX_DISTANCE: z.string().trim().optional(),
  // AI features (resume parsing, AI shortlist, candidate summary, interview kit)
  GEMINI_API_KEY: z.string().trim().optional().default(""),
  GEMINI_MODEL: z.string().trim().default("gemini-2.5-flash"),
  GEMINI_BASE_URL: z.string().trim().url().optional(),
});

export const env = envSchema.parse(process.env);
