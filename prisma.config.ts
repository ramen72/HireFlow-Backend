import "dotenv/config";
import { defineConfig } from "prisma/config";

// prisma generate does not need a live database; keep build/generate working
// when DATABASE_URL is only provided at runtime (e.g. Vercel builds).
const databaseUrl = process.env.DATABASE_URL ?? "";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts"
  },
  datasource: {
    url: databaseUrl
  }
});
