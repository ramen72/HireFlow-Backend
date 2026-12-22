import bcrypt from "bcrypt";
import { prisma } from "../config/prisma.js";
import { env } from "../config/env.js";
import { EMAIL_VERIFICATION_TTL_MS, PASSWORD_RESET_TTL_MS } from "../constants/index.js";
import { createSecureToken, createUuid, hashToken } from "../utils/crypto.js";
import { signAccessToken, signRefreshToken, verifyRefreshToken } from "../utils/jwt.js";
import { ConflictError, ForbiddenError, UnauthorizedError } from "../utils/errors.js";
import { sendEmail } from "./email.service.js";
import type { RegisterInput, LoginInput } from "../validations/auth.validation.js";
import type { AccountStatus, Role, SafeUser } from "../types/index.js";

function safeUser(user: {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: AccountStatus;
  emailVerifiedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): SafeUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    emailVerifiedAt: user.emailVerifiedAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt
  };
}

function expiryFromDuration(duration: string): Date {
  const match = /^(\d+)([smhd])$/.exec(duration);
  if (!match) return new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const value = Number(match[1]);
  const unit = match[2];
  const multipliers: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
  return new Date(Date.now() + value * (multipliers[unit ?? "d"] ?? 86_400_000));
}

export class AuthService {
  async register(input: RegisterInput): Promise<{ user: SafeUser }> {
    const existing = await prisma.user.findUnique({ where: { email: input.email } });
    if (existing) throw new ConflictError("Email is already registered");

    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await prisma.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash,
        role: "CANDIDATE",
        status: "ACTIVE"
      }
    });

    await this.createAndSendVerification(user.id, user.email);
    return { user: safeUser(user) };
  }

  async login(input: LoginInput, req: { ip: string | null; get(name: string): string | undefined }): Promise<{ user: SafeUser; accessToken: string; refreshToken: string }> {
    const user = await prisma.user.findUnique({ where: { email: input.email } });
    if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
      throw new UnauthorizedError("Invalid email or password");
    }
    if (user.status !== "ACTIVE") throw new ForbiddenError("Account is not active");

    const familyId = createUuid();
    const sessionId = createUuid();
    const accessToken = signAccessToken(user.id, user.role, sessionId);
    const refreshToken = signRefreshToken(user.id, user.role, sessionId);
    await prisma.refreshToken.create({
      data: {
        id: sessionId,
        familyId,
        userId: user.id,
        tokenHash: hashToken(refreshToken),
        expiresAt: expiryFromDuration(env.JWT_REFRESH_EXPIRES_IN),
        ipAddress: req.ip,
        userAgent: req.get("user-agent") ?? null
      }
    });

    return { user: safeUser(user), accessToken, refreshToken };
  }

  async refresh(rawToken: string | undefined, req: { ip: string | null; get(name: string): string | undefined }): Promise<{ accessToken: string; refreshToken: string }> {
    if (!rawToken) throw new UnauthorizedError("Refresh token is missing");

    let payload: ReturnType<typeof verifyRefreshToken>;
    try {
      payload = verifyRefreshToken(rawToken);
    } catch {
      throw new UnauthorizedError("Refresh token is invalid or expired");
    }
    if (payload.type !== "refresh" || !payload.sub) throw new UnauthorizedError("Refresh token is invalid");

    const oldHash = hashToken(rawToken);
    const existing = await prisma.refreshToken.findUnique({ where: { tokenHash: oldHash } });
    if (!existing) throw new UnauthorizedError("Refresh session is no longer active");

    if (existing.revokedAt) {
      await prisma.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: new Date() }
      });
      throw new UnauthorizedError("Refresh token reuse detected; affected sessions revoked");
    }
    if (existing.expiresAt <= new Date()) throw new UnauthorizedError("Refresh token is expired");

    const user = await prisma.user.findUnique({ where: { id: existing.userId } });
    if (!user || user.status !== "ACTIVE") throw new ForbiddenError("Account is not active");

    const sessionId = createUuid();
    const newAccess = signAccessToken(user.id, user.role, sessionId);
    const newRefresh = signRefreshToken(user.id, user.role, sessionId);
    const newHash = hashToken(newRefresh);

    await prisma.$transaction([
      prisma.refreshToken.update({
        where: { id: existing.id },
        data: {
          revokedAt: new Date(),
          replacedByHash: newHash
        }
      }),
      prisma.refreshToken.create({
        data: {
          id: sessionId,
          familyId: existing.familyId,
          userId: user.id,
          tokenHash: newHash,
          expiresAt: expiryFromDuration(env.JWT_REFRESH_EXPIRES_IN),
          ipAddress: req.ip,
          userAgent: req.get("user-agent") ?? null
        }
      })
    ]);

    return { accessToken: newAccess, refreshToken: newRefresh };
  }

  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken) return;
    await prisma.refreshToken.updateMany({
      where: { tokenHash: hashToken(rawToken) },
      data: { revokedAt: new Date() }
    });
  }

  async logoutAll(userId: string): Promise<void> {
    await prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() }
    });
  }

  async forgotPassword(email: string): Promise<void> {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) return;

    const token = createSecureToken();
    await prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS) }
    });
    await sendEmail(
      user.email,
      "Reset your HireFlow password",
      `${env.FRONTEND_URL}/reset-password?token=${token}`,
      "Reset your password"
    );
  }

  async resetPassword(token: string, password: string): Promise<void> {
    const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!record || record.usedAt || record.expiresAt <= new Date()) {
      throw new UnauthorizedError("Reset token is invalid or expired");
    }
    const passwordHash = await bcrypt.hash(password, 12);
    await prisma.$transaction([
      prisma.user.update({ where: { id: record.userId }, data: { passwordHash } }),
      prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
      prisma.refreshToken.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: new Date() } })
    ]);
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string, currentSessionId?: string): Promise<void> {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
      throw new UnauthorizedError("Current password is incorrect");
    }
    if (await bcrypt.compare(newPassword, user.passwordHash)) {
      throw new ConflictError("New password must differ from the current password");
    }
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.$transaction([
      prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
      prisma.refreshToken.updateMany({
        where: {
          userId,
          revokedAt: null,
          ...(currentSessionId ? { id: { not: currentSessionId } } : {})
        },
        data: { revokedAt: new Date() }
      })
    ]);
  }

  async createAndSendVerification(userId: string, email: string): Promise<void> {
    const token = createSecureToken();
    await prisma.emailVerificationToken.create({
      data: { userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS) }
    });
    await sendEmail(
      email,
      "Verify your HireFlow email",
      `${env.FRONTEND_URL}/verify-email?token=${token}`,
      "Verify your email address"
    );
  }

  async verifyEmail(token: string): Promise<void> {
    const record = await prisma.emailVerificationToken.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!record || record.usedAt || record.expiresAt <= new Date()) {
      throw new UnauthorizedError("Verification token is invalid or expired");
    }
    await prisma.$transaction([
      prisma.emailVerificationToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
      prisma.user.update({ where: { id: record.userId }, data: { emailVerifiedAt: new Date() } })
    ]);
  }

  async resendVerification(email: string): Promise<void> {
    const user = await prisma.user.findUnique({ where: { email } });
    if (user && !user.emailVerifiedAt) await this.createAndSendVerification(user.id, user.email);
  }

  async me(userId: string): Promise<SafeUser> {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedError("User not found");
    return safeUser(user);
  }

  async sessions(userId: string): Promise<unknown[]> {
    return prisma.refreshToken.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, deviceName: true, ipAddress: true, userAgent: true, createdAt: true, expiresAt: true }
    });
  }

  async revokeSession(userId: string, sessionId: string): Promise<void> {
    const result = await prisma.refreshToken.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() }
    });
    if (result.count === 0) throw new ForbiddenError("Session not found or already revoked");
  }
}

export const authService = new AuthService();
