import type { NextFunction, Request, Response } from "express";
import { authService } from "../services/auth.service.js";
import { success } from "../utils/response.js";
import { clearAuthCookies, setAuthCookies, getRefreshToken } from "../utils/cookies.js";

export async function register(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await authService.register(req.body);
    success(res, "Registration successful", result, 201);
  } catch (error) { next(error); }
}

export async function login(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await authService.login(req.body, { ip: req.ip ?? null, get: (name) => req.get(name) });
    setAuthCookies(res, result.accessToken, result.refreshToken);
    success(res, "Login successful", { user: result.user, accessToken: result.accessToken });
  } catch (error) { next(error); }
}

export async function refreshToken(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await authService.refresh(getRefreshToken(req) ?? req.body.refreshToken, { ip: req.ip ?? null, get: (name) => req.get(name) });
    setAuthCookies(res, result.accessToken, result.refreshToken);
    success(res, "Token refreshed", { accessToken: result.accessToken });
  } catch (error) { next(error); }
}

export async function logout(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await authService.logout(getRefreshToken(req));
    clearAuthCookies(res);
    success(res, "Logout successful", {});
  } catch (error) { next(error); }
}

export async function logoutAll(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.auth?.sub) throw new Error("Missing authenticated user");
    await authService.logoutAll(req.auth.sub);
    clearAuthCookies(res);
    success(res, "Logged out from all devices", {});
  } catch (error) { next(error); }
}

export async function me(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await authService.me(req.auth?.sub ?? "");
    success(res, "User profile retrieved", { user });
  } catch (error) { next(error); }
}

export async function forgotPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await authService.forgotPassword(req.body.email);
    success(res, "If the email exists, a password reset link has been sent", {});
  } catch (error) { next(error); }
}

export async function resetPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await authService.resetPassword(req.body.token, req.body.password);
    success(res, "Password reset successful", {});
  } catch (error) { next(error); }
}

export async function changePassword(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await authService.changePassword(
      req.auth?.sub ?? "",
      req.body.currentPassword,
      req.body.newPassword,
      req.auth?.sid
    );
    clearAuthCookies(res);
    success(res, "Password changed successfully", {});
  } catch (error) { next(error); }
}

export async function verifyEmail(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await authService.verifyEmail(req.body.token);
    success(res, "Email verified successfully", {});
  } catch (error) { next(error); }
}

export async function resendVerification(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await authService.resendVerification(req.body.email);
    success(res, "If the account exists, a verification email has been sent", {});
  } catch (error) { next(error); }
}

export async function sessions(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await authService.sessions(req.auth?.sub ?? "");
    success(res, "Active sessions retrieved", { sessions: data });
  } catch (error) { next(error); }
}

export async function revokeSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const sessionId = req.params.sessionId;
    if (typeof sessionId !== "string" || !sessionId) throw new Error("Missing session id");
    await authService.revokeSession(req.auth?.sub ?? "", sessionId);
    success(res, "Session revoked", {});
  } catch (error) { next(error); }
}
