import os from "node:os";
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
      DATABASE_URL: databaseUrl,
      UPLOAD_DIR: envResult.parsed?.UPLOAD_DIR ?? path.join(os.tmpdir(), "hireflow-test-uploads"),
      // Keep the suite deterministic and offline even when .env.test supplies
      // CLOUDINARY_URL; Cloudinary behavior is covered with an injected fake SDK.
      STORAGE_PROVIDER: "local",
      // Never call the real Gemini API from tests even when the developer's .env
      // has GEMINI_API_KEY; the adapter is tested with an injected fetch.
      GEMINI_API_KEY: ""
    },
    setupFiles: ["./tests/setup.ts"]
  }
});
