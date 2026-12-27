import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { afterAll, beforeAll, beforeEach, vi } from "vitest";

// Tests persist Notification rows and assert on them; never make real SMTP
// connections (they can stall the suite for seconds when the test host is down).
vi.mock("../src/services/email.service.js", () => ({
  sendEmail: vi.fn(async () => undefined)
}));

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envResult = dotenv.config({ path: path.join(rootDir, ".env.test"), override: true, quiet: true });

if (envResult.error) {
  throw new Error(`Unable to load .env.test: ${envResult.error.message}`);
}

if (!process.env.DATABASE_URL?.includes("_test")) {
  throw new Error(
    "Refusing to run tests: DATABASE_URL must point to a database whose name contains \"_test\"."
  );
}

// Keep the suite offline/deterministic: never call the real Gemini API even if
// a key is present in .env or .env.test. The adapter is tested with an injected fetch.
process.env.GEMINI_API_KEY = "";

type PrismaClientInstance = Awaited<typeof import("../src/config/prisma.js")>["prisma"];
let prisma: PrismaClientInstance;

async function truncateTables(): Promise<void> {
  const tables = await prisma.$queryRawUnsafe<Array<{ tablename: string }>>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'"
  );
  if (tables.length === 0) return;

  const tableList = tables
    .map(({ tablename }) => `"${tablename.replace(/"/g, '""')}"`)
    .join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tableList} RESTART IDENTITY CASCADE`);
}

beforeAll(async () => {
  const { prisma: client } = await import("../src/config/prisma.js");
  prisma = client;
});

beforeEach(async () => {
  await truncateTables();
});

afterAll(async () => {
  if (prisma) await prisma.$disconnect();
});
