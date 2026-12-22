import jwt, { type SignOptions } from "jsonwebtoken";
import { env } from "../config/env.js";
import type { JwtPayload, Role } from "../types/index.js";

export function signAccessToken(userId: string, role: Role, sessionId: string): string {
  return jwt.sign(
    { sub: userId, role, sid: sessionId, type: "access" } satisfies JwtPayload,
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_EXPIRES_IN } as SignOptions
  );
}

export function signRefreshToken(userId: string, role: Role, sessionId: string): string {
  return jwt.sign(
    { sub: userId, role, sid: sessionId, type: "refresh" } satisfies JwtPayload,
    env.JWT_REFRESH_SECRET,
    { expiresIn: env.JWT_REFRESH_EXPIRES_IN } as SignOptions
  );
}

export function verifyAccessToken(token: string): JwtPayload {
  return jwt.verify(token, env.JWT_ACCESS_SECRET) as JwtPayload;
}

export function verifyRefreshToken(token: string): JwtPayload {
  return jwt.verify(token, env.JWT_REFRESH_SECRET) as JwtPayload;
}
