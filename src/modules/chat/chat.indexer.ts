import { Document } from "@langchain/core/documents";
import { prisma } from "../../config/prisma.js";
import { getVectorStore } from "./chat.ai.js";

interface ApiJob {
  id: number | string;
  title: string;
  company_name?: string;
  candidate_required_location?: string;
  job_type?: string;
  salary?: string;
  category?: string;
  description?: string;
}

const MAX_JOBS = 30;

export async function reindexJobs(): Promise<number> {
  const res = await fetch(
    process.env.JOBS_API_URL || "https://remotive.com/api/remote-jobs",
  );
  if (!res.ok) throw new Error(`Jobs API ${res.status}`);
  const { jobs } = (await res.json()) as { jobs: ApiJob[] };

  const docs = jobs.slice(0, MAX_JOBS).map(
    (j) =>
      new Document({
        pageContent: [
          `Job: ${j.title}`,
          `Company: ${j.company_name ?? "Unknown"}`,
          `Location: ${j.candidate_required_location ?? "Remote"}`,
          `Type: ${j.job_type ?? "not stated"}`,
          `Category: ${j.category ?? "General"}`,
          `Salary: ${j.salary || "Not disclosed"}`,
          `Link: /jobs/${j.id}`,
          `Description: ${(j.description ?? "")
            .replace(/<[^>]*>/g, " ")
            .replace(/\s+/g, " ")
            .slice(0, 1500)}`,
        ].join("\n"),
        metadata: { jobId: String(j.id) },
      }),
  );
  if (!docs.length) return 0;

  const old = await prisma.jobEmbedding.findMany({ select: { id: true } });
  await getVectorStore().addDocuments(docs);
  await prisma.jobEmbedding.deleteMany({
    where: { id: { in: old.map((o) => o.id) } },
  });
  return docs.length;
}
