import type { CookieOptions, Request, Response } from "express";
import { env } from "../config/env.js";
import { AUTH_COOKIE, REFRESH_COOKIE } from "../constants/index.js";

export function cookieOptions(maxAge?: number): CookieOptions {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: env.NODE_ENV === "production" ? "none" : "lax",
    domain: env.COOKIE_DOMAIN || undefined,
    ...(maxAge !== undefined ? { maxAge } : {})
  };
}

export function setAuthCookies(res: Response, accessToken: string, refreshToken: string): void {
  res.cookie(AUTH_COOKIE, accessToken, cookieOptions(15 * 60 * 1000));
  res.cookie(REFRESH_COOKIE, refreshToken, cookieOptions(30 * 24 * 60 * 60 * 1000));
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie(AUTH_COOKIE, cookieOptions());
  res.clearCookie(REFRESH_COOKIE, cookieOptions());
}

export function getRefreshToken(req: Request): string | undefined {
  return req.cookies?.[REFRESH_COOKIE] as string | undefined;
}
