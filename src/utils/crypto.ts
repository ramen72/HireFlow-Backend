import { createHash, randomBytes, randomUUID } from "node:crypto";

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createSecureToken(bytes = 32): string {
  return randomBytes(bytes).toString("hex");
}

export function createUuid(): string {
  return randomUUID();
}
