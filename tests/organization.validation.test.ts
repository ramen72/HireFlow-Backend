import { describe, expect, it } from "vitest";
import { createOrganizationSchema, updateMemberSchema } from "../src/modules/organization/organization.validation.js";
import { createDepartmentSchema } from "../src/modules/department/department.validation.js";
import { createTeamSchema } from "../src/modules/team/team.validation.js";
import { sendInvitationSchema, acceptInvitationSchema } from "../src/modules/invitation/invitation.validation.js";

describe("organization module validation", () => {
  it("accepts a valid organization", () => {
    expect(createOrganizationSchema.safeParse({
      name: "HireFlow Labs",
      slug: "hireflow-labs",
      email: "hello@hireflow.com"
    }).success).toBe(true);
  });

  it("rejects an invalid organization slug", () => {
    expect(createOrganizationSchema.safeParse({
      name: "HireFlow",
      slug: "Invalid Slug"
    }).success).toBe(false);
  });

  it("validates department, team, and invitation payloads", () => {
    expect(createDepartmentSchema.safeParse({
      name: "Engineering",
      code: "eng"
    }).success).toBe(true);
    expect(createTeamSchema.safeParse({
      name: "Backend",
      departmentId: "00000000-0000-4000-8000-000000000001"
    }).success).toBe(true);
    expect(sendInvitationSchema.safeParse({
      email: "engineer@example.com",
      role: "RECRUITER"
    }).success).toBe(true);
  });

  it("rejects invalid member roles and invitation tokens", () => {
    expect(updateMemberSchema.safeParse({ role: "UNKNOWN" }).success).toBe(false);
    expect(acceptInvitationSchema.safeParse({ token: "short" }).success).toBe(false);
  });
});
