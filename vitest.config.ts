import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { defineConfig } from "vitest/config";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const envResult = dotenv.config({ path: path.join(rootDir, ".env.test"), override: true, quiet: true });

if (envResult.error) {
  throw new Error(`Unable to load .env.test: ${envResult.error.message}`);
}

const databaseUrl = process.env.DATABASE_URL ?? "";
if (!databaseUrl.includes("_test")) {
  throw new Error(
    "Refusing to run tests: DATABASE_URL must point to a database whose name contains \"_test\"."
  );
}

export default defineConfig({
  test: {
    fileParallelism: false,
    env: {
      ...envResult.parsed,
      NODE_ENV: "test",
      DATABASE_URL: databaseUrl
    },
    setupFiles: ["./tests/setup.ts"]
  }
});
