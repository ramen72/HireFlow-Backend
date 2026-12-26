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

  it("trims, dedupes and defaults job skills on create", () => {
    const parsed = createJobSchema.parse({
      title: "Backend Engineer",
      employmentType: "FULL_TIME",
      workplaceType: "REMOTE",
      experienceLevel: "MID",
      requiredSkills: [" React ", "react", "Node.js", "NODE.JS"],
      preferredSkills: [" Docker"]
    });
    expect(parsed.requiredSkills).toEqual(["React", "Node.js"]);
    expect(parsed.preferredSkills).toEqual(["Docker"]);

    const defaulted = createJobSchema.parse({
      title: "Backend Engineer",
      employmentType: "FULL_TIME",
      workplaceType: "REMOTE",
      experienceLevel: "MID"
    });
    expect(defaulted.requiredSkills).toEqual([]);
    expect(defaulted.preferredSkills).toEqual([]);
  });

  it("rejects invalid job skill lists", () => {
    const base = {
      title: "Backend Engineer",
      employmentType: "FULL_TIME",
      workplaceType: "REMOTE",
      experienceLevel: "MID"
    };
    expect(createJobSchema.safeParse({ ...base, requiredSkills: Array.from({ length: 51 }, (_, i) => `Skill ${i}`) }).success).toBe(false);
    expect(createJobSchema.safeParse({ ...base, requiredSkills: ["   "] }).success).toBe(false);
    expect(createJobSchema.safeParse({ ...base, preferredSkills: ["x".repeat(81)] }).success).toBe(false);
    expect(createJobSchema.safeParse({ ...base, requiredSkills: "React" }).success).toBe(false);
    expect(createJobSchema.safeParse({ ...base, requiredSkills: [42] }).success).toBe(false);
    expect(updateJobSchema.safeParse({ preferredSkills: Array.from({ length: 51 }, (_, i) => `Skill ${i}`) }).success).toBe(false);
  });

  it("keeps omitted skills unchanged on update and allows clearing with []", () => {
    expect(updateJobSchema.parse({ vacancies: 3 }).requiredSkills).toBeUndefined();
    expect(updateJobSchema.parse({ requiredSkills: [] }).requiredSkills).toEqual([]);
    expect(updateJobSchema.parse({ preferredSkills: [" Go ", "go", "Rust"] }).preferredSkills).toEqual(["Go", "Rust"]);
  });

  it("strips organizationId from create and update bodies", () => {
    const foreignOrganizationId = "00000000-0000-4000-8000-000000000001";
    const created = createJobSchema.parse({
      organizationId: foreignOrganizationId,
      title: "Backend Engineer",
      employmentType: "FULL_TIME",
      workplaceType: "REMOTE",
      experienceLevel: "MID"
    });
    expect(created).not.toHaveProperty("organizationId");

    const updated = updateJobSchema.parse({ organizationId: foreignOrganizationId, vacancies: 2 });
    expect(updated).not.toHaveProperty("organizationId");
  });

  it("accepts update and listing queries", () => {
    expect(updateJobSchema.safeParse({ vacancies: 3, salaryMin: 40000 }).success).toBe(true);
    expect(jobQuerySchema.safeParse({ page: "2", limit: "10", status: "PUBLISHED" }).success).toBe(true);
    expect(publicJobQuerySchema.safeParse({ search: "engineer", workplaceType: "REMOTE" }).success).toBe(true);
  });
});
