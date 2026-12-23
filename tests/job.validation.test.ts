import { describe, expect, it } from "vitest";
import { createJobSchema, updateJobSchema, jobQuerySchema, publicJobQuerySchema } from "../src/modules/job/job.validation.js";

describe("job module validation", () => {
  it("accepts a valid job", () => {
    expect(createJobSchema.safeParse({
      title: "Senior Backend Engineer",
      employmentType: "FULL_TIME",
      workplaceType: "REMOTE",
      experienceLevel: "SENIOR",
      experienceMin: 3,
      experienceMax: 7,
      vacancies: 2,
      salaryMin: 50000,
      salaryMax: 80000
    }).success).toBe(true);
  });

  it("rejects reversed salary range", () => {
    expect(createJobSchema.safeParse({
      title: "Backend Engineer",
      employmentType: "FULL_TIME",
      workplaceType: "ONSITE",
      experienceLevel: "MID",
      salaryMin: 90000,
      salaryMax: 60000
    }).success).toBe(false);
  });

  it("rejects reversed experience range", () => {
    expect(createJobSchema.safeParse({
      title: "Backend Engineer",
      employmentType: "FULL_TIME",
      workplaceType: "HYBRID",
      experienceLevel: "MID",
      experienceMin: 8,
      experienceMax: 3
    }).success).toBe(false);
  });

  it("accepts update and listing queries", () => {
    expect(updateJobSchema.safeParse({ vacancies: 3, salaryMin: 40000 }).success).toBe(true);
    expect(jobQuerySchema.safeParse({ page: "2", limit: "10", status: "PUBLISHED" }).success).toBe(true);
    expect(publicJobQuerySchema.safeParse({ search: "engineer", workplaceType: "REMOTE" }).success).toBe(true);
  });
});
