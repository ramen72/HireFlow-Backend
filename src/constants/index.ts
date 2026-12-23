import type { Role } from "../types/index.js";

export const AUTH_COOKIE = "access_token";
export const REFRESH_COOKIE = "refresh_token";
export const DEFAULT_ROLE: Role = "CANDIDATE";
export const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
export const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_RESUME_SIZE_BYTES = 5 * 1024 * 1024;
