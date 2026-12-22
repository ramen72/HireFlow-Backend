import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { registerSchema, loginSchema } from "../src/validations/auth.validation.js";
import { signAccessToken, verifyAccessToken } from "../src/utils/jwt.js";
import jwt from "jsonwebtoken";
import { env } from "../src/config/env.js";

describe("authentication validation", () => {
  it("rejects weak registration passwords", () => {
    const result = registerSchema.safeParse({
      name: "Test User",
      email: "test@example.com",
      password: "weak"
    });
    expect(result.success).toBe(false);
  });

  it("accepts valid login payload", () => {
    expect(loginSchema.safeParse({
      email: "test@example.com",
      password: "password"
    }).success).toBe(true);
  });

  it("returns field-level errors for invalid registration", async () => {
    const response = await request(app)
      .post("/api/v1/auth/register")
      .send({ name: "", email: "invalid", password: "weak" });
    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
    expect(response.body.errors.length).toBeGreaterThan(0);
  });

  it("rejects expired access tokens", () => {
    const token = jwt.sign(
      { sub: "00000000-0000-4000-8000-000000000000", role: "CANDIDATE", type: "access" },
      env.JWT_ACCESS_SECRET,
      { expiresIn: -1 }
    );
    expect(() => verifyAccessToken(token)).toThrow();
  });

  it("creates and verifies an access token", () => {
    const token = signAccessToken("00000000-0000-4000-8000-000000000000", "CANDIDATE", "00000000-0000-4000-8000-000000000001");
    const payload = verifyAccessToken(token);
    expect(payload.sub).toBe("00000000-0000-4000-8000-000000000000");
  });
});
