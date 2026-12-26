import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { signAccessToken } from "../src/utils/jwt.js";
import { detectResumeFileType } from "../src/utils/file-signature.js";
import {
  createCandidateSchema,
  updateCandidateSchema,
  candidateQuerySchema
} from "../src/modules/candidate/candidate.validation.js";

const SESSION_ID = "00000000-0000-4000-8000-000000000098";

type OrgRole = "ORGANIZATION_ADMIN" | "RECRUITER" | "HR" | "HIRING_MANAGER" | "INTERVIEWER" | "CANDIDATE";

function pdfBuffer(content = "Candidate resume content"): Buffer {
  return Buffer.from(`%PDF-1.7\n${content}\n%%EOF`);
}

function docxBuffer(content = "Candidate resume content"): Buffer {
  return Buffer.concat([
    Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    Buffer.from("word/document.xml"),
    Buffer.from(content)
  ]);
}

function docBuffer(): Buffer {
  return Buffer.concat([
    Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
    Buffer.from("legacy doc resume")
  ]);
}

function sha256(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

function binaryParser(res: unknown, callback: (error: Error | null, body: Buffer) => void) {
  const stream = res as NodeJS.ReadableStream;
  const chunks: Buffer[] = [];
  stream.on("data", (chunk: Buffer) => chunks.push(chunk));
  stream.on("end", () => callback(null, Buffer.concat(chunks)));
  stream.on("error", (error: Error) => callback(error, Buffer.alloc(0)));
}

async function createUser(prefix: string, role: OrgRole = "ORGANIZATION_ADMIN") {
  const user = await prisma.user.create({
    data: {
      name: `${prefix} User`,
      email: `${prefix}@example.com`,
      passwordHash: "not-used-in-tests",
      role,
      status: "ACTIVE",
      emailVerifiedAt: new Date()
    }
  });
  return { user, token: signAccessToken(user.id, user.role, SESSION_ID) };
}

async function setupOrg(prefix: string, role: OrgRole = "ORGANIZATION_ADMIN") {
  const { user, token } = await createUser(prefix, role);
  const org = await prisma.organization.create({
    data: { name: `${prefix} Org`, slug: `${prefix}-org`, createdById: user.id }
  });
  await prisma.organizationMember.create({
    data: { organizationId: org.id, userId: user.id, role }
  });
  return { user, token, org };
}

async function addMember(organizationId: string, userId: string, role: OrgRole) {
  return prisma.organizationMember.create({ data: { organizationId, userId, role } });
}

async function seedCandidate(
  organizationId: string,
  overrides: {
    fullName?: string;
    email?: string;
    skills?: string[];
    headline?: string;
    status?: "ACTIVE" | "ARCHIVED" | "DELETED";
  } = {}
) {
  const candidate = await prisma.candidateProfile.create({
    data: {
      fullName: overrides.fullName ?? "Ada Candidate",
      email: overrides.email ?? "ada@example.com",
      ...(overrides.skills ? { skills: overrides.skills } : {}),
      ...(overrides.headline !== undefined ? { headline: overrides.headline } : {})
    }
  });
  await prisma.organizationCandidate.create({
    data: {
      organizationId,
      candidateId: candidate.id,
      ...(overrides.status ? { status: overrides.status } : {}),
      ...(overrides.status === "DELETED" ? { deletedAt: new Date() } : {})
    }
  });
  return candidate;
}

function authed(token: string, organizationId?: string) {
  return {
    Authorization: `Bearer ${token}`,
    ...(organizationId ? { "x-organization-id": organizationId } : {})
  };
}

describe("candidate validation schemas and file signatures", () => {
  it("accepts valid candidate payloads and normalizes fields", () => {
    const created = createCandidateSchema.safeParse({
      fullName: "  Ada Lovelace  ",
      email: "  ADA@Example.com  ",
      phone: "+8801700000000",
      skills: ["TypeScript", "PostgreSQL"],
      experienceYears: "5",
      linkedinUrl: "https://linkedin.com/in/ada"
    });
    expect(created.success).toBe(true);
    if (created.success) {
      expect(created.data.fullName).toBe("Ada Lovelace");
      expect(created.data.email).toBe("ada@example.com");
      expect(created.data.experienceYears).toBe(5);
    }

    expect(createCandidateSchema.safeParse({ fullName: "A", email: "ada@example.com" }).success).toBe(false);
    expect(createCandidateSchema.safeParse({ fullName: "Ada", email: "not-an-email" }).success).toBe(false);
    expect(
      createCandidateSchema.safeParse({
        fullName: "Ada",
        email: "ada@example.com",
        experienceYears: -1
      }).success
    ).toBe(false);
    expect(
      createCandidateSchema.safeParse({
        fullName: "Ada",
        email: "ada@example.com",
        linkedinUrl: "not-a-url"
      }).success
    ).toBe(false);
  });

  it("validates partial updates, null clearing, and query defaults", () => {
    expect(updateCandidateSchema.safeParse({ headline: "Senior Engineer" }).success).toBe(true);
    expect(updateCandidateSchema.safeParse({ phone: null, skills: null, experienceYears: null }).success).toBe(true);
    expect(updateCandidateSchema.safeParse({ status: "DELETED" }).success).toBe(false);

    const defaults = candidateQuerySchema.safeParse({});
    expect(defaults.success).toBe(true);
    if (defaults.success) {
      expect(defaults.data.page).toBe(1);
      expect(defaults.data.limit).toBe(20);
    }
    expect(candidateQuerySchema.safeParse({ page: "2", limit: "10" }).success).toBe(true);
    expect(candidateQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
  });

  it("detects resume file types by magic bytes, not extension", () => {
    expect(detectResumeFileType(pdfBuffer())).toEqual({ mimeType: "application/pdf", extension: "pdf" });
    expect(detectResumeFileType(docBuffer())).toEqual({ mimeType: "application/msword", extension: "doc" });
    expect(detectResumeFileType(docxBuffer())).toEqual({
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      extension: "docx"
    });
    expect(detectResumeFileType(Buffer.from("plain text pretending to be pdf"))).toBeNull();
    expect(detectResumeFileType(Buffer.from([0x4d, 0x5a, 0x90, 0x00]))).toBeNull();
    expect(detectResumeFileType(Buffer.alloc(0))).toBeNull();
  });
});

describe("candidate management API", () => {
  it("creates and fetches an organization-scoped candidate profile", async () => {
    const { token, org } = await setupOrg("cand-create");

    const created = await request(app)
      .post("/api/v1/candidates")
      .set(authed(token, org.id))
      .send({
        fullName: "Ada Lovelace",
        email: "ADA@Example.com",
        phone: "+8801700000000",
        location: "Dhaka",
        headline: "Backend Engineer",
        summary: "Builds reliable APIs.",
        skills: ["TypeScript", "PostgreSQL"],
        experienceYears: 5
      });
    expect(created.status).toBe(201);
    expect(created.body.data.candidate).toMatchObject({
      organizationId: org.id,
      fullName: "Ada Lovelace",
      email: "ada@example.com",
      skills: ["TypeScript", "PostgreSQL"],
      experienceYears: 5,
      status: "ACTIVE"
    });

    const candidateId = created.body.data.candidate.id as string;
    const fetched = await request(app)
      .get(`/api/v1/candidates/${candidateId}`)
      .set(authed(token, org.id));
    expect(fetched.status).toBe(200);
    expect(fetched.body.data.candidate.id).toBe(candidateId);
    expect(fetched.body.data.candidate.resumes).toEqual([]);

    const duplicate = await request(app)
      .post("/api/v1/candidates")
      .set(authed(token, org.id))
      .send({ fullName: "Another Name", email: "ada@example.com" });
    expect(duplicate.status).toBe(409);
  });

  it("enforces authentication, organization context, and role permissions", async () => {
    const { token, org } = await setupOrg("cand-rbac");
    const candidateMember = await createUser("cand-rbac-member", "CANDIDATE");
    await addMember(org.id, candidateMember.user.id, "CANDIDATE");

    const unauth = await request(app).get("/api/v1/candidates").set("x-organization-id", org.id);
    expect(unauth.status).toBe(401);

    const missingContext = await request(app)
      .get("/api/v1/candidates")
      .set("Authorization", `Bearer ${token}`);
    expect(missingContext.status).toBe(403);

    const forbiddenCreate = await request(app)
      .post("/api/v1/candidates")
      .set(authed(candidateMember.token, org.id))
      .send({ fullName: "Ada Lovelace", email: "ada@example.com" });
    expect(forbiddenCreate.status).toBe(403);

    const forbiddenList = await request(app)
      .get("/api/v1/candidates")
      .set(authed(candidateMember.token, org.id));
    expect(forbiddenList.status).toBe(403);
  });

  it("lists, searches, filters, and paginates candidate profiles", async () => {
    const { token, org } = await setupOrg("cand-list");
    await seedCandidate(org.id, {
      fullName: "Ada Lovelace",
      email: "ada@example.com",
      skills: ["TypeScript", "PostgreSQL"],
      headline: "Backend Engineer"
    });
    await seedCandidate(org.id, {
      fullName: "Grace Hopper",
      email: "grace@example.com",
      skills: ["COBOL"],
      headline: "Compiler Designer"
    });
    await seedCandidate(org.id, {
      fullName: "Deleted User",
      email: "deleted@example.com",
      status: "DELETED"
    });

    const all = await request(app).get("/api/v1/candidates?page=1&limit=1").set(authed(token, org.id));
    expect(all.status).toBe(200);
    expect(all.body.data.items).toHaveLength(1);
    expect(all.body.data.pagination).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });

    const searched = await request(app)
      .get("/api/v1/candidates?search=grace")
      .set(authed(token, org.id));
    expect(searched.status).toBe(200);
    expect(searched.body.data.items).toHaveLength(1);
    expect(searched.body.data.items[0].fullName).toBe("Grace Hopper");

    const bySkill = await request(app)
      .get("/api/v1/candidates?skill=PostgreSQL")
      .set(authed(token, org.id));
    expect(bySkill.status).toBe(200);
    expect(bySkill.body.data.items).toHaveLength(1);
    expect(bySkill.body.data.items[0].fullName).toBe("Ada Lovelace");

    const byStatus = await request(app)
      .get("/api/v1/candidates?status=ARCHIVED")
      .set(authed(token, org.id));
    expect(byStatus.status).toBe(200);
    expect(byStatus.body.data.items).toHaveLength(0);
  });

  it("updates candidate profiles, supports clearing fields, and handles duplicate emails", async () => {
    const { token, org } = await setupOrg("cand-update");
    const candidate = await seedCandidate(org.id, { email: "ada@example.com" });
    await seedCandidate(org.id, { fullName: "Grace", email: "grace@example.com" });

    const updated = await request(app)
      .patch(`/api/v1/candidates/${candidate.id}`)
      .set(authed(token, org.id))
      .send({
        fullName: "Ada Byron",
        phone: "+1234",
        skills: ["TypeScript"],
        experienceYears: 6
      });
    expect(updated.status).toBe(200);
    expect(updated.body.data.candidate).toMatchObject({
      fullName: "Ada Byron",
      phone: "+1234",
      skills: ["TypeScript"],
      experienceYears: 6
    });

    const cleared = await request(app)
      .patch(`/api/v1/candidates/${candidate.id}`)
      .set(authed(token, org.id))
      .send({ phone: null, headline: null, skills: null, experienceYears: null, status: "ARCHIVED" });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.candidate.phone).toBeNull();
    expect(cleared.body.data.candidate.skills).toEqual([]);
    expect(cleared.body.data.candidate.experienceYears).toBeNull();
    expect(cleared.body.data.candidate.status).toBe("ARCHIVED");

    const conflict = await request(app)
      .patch(`/api/v1/candidates/${candidate.id}`)
      .set(authed(token, org.id))
      .send({ email: "grace@example.com" });
    expect(conflict.status).toBe(409);
  });

  it("removes candidates from an organization pool for admins only without deleting their global profile or resumes", async () => {
    const { user, token, org } = await setupOrg("cand-delete");
    const recruiter = await createUser("cand-delete-recruiter", "RECRUITER");
    await addMember(org.id, recruiter.user.id, "RECRUITER");
    const candidate = await seedCandidate(org.id);
    await prisma.resume.create({
      data: {
        candidateId: candidate.id,
        uploadedById: user.id,
        storageKey: `candidates/${candidate.id}/placeholder.pdf`,
        originalName: "cv.pdf",
        mimeType: "application/pdf",
        sizeBytes: 100,
        checksumSha256: "a".repeat(64)
      }
    });

    const forbidden = await request(app)
      .delete(`/api/v1/candidates/${candidate.id}`)
      .set(authed(recruiter.token, org.id));
    expect(forbidden.status).toBe(403);

    const deleted = await request(app)
      .delete(`/api/v1/candidates/${candidate.id}`)
      .set(authed(token, org.id));
    expect(deleted.status).toBe(200);

    const stored = await prisma.candidateProfile.findUnique({ where: { id: candidate.id } });
    expect(stored?.status).toBe("ACTIVE");
    expect(stored?.deletedAt).toBeNull();

    const link = await prisma.organizationCandidate.findUnique({
      where: { organizationId_candidateId: { organizationId: org.id, candidateId: candidate.id } }
    });
    expect(link?.status).toBe("DELETED");
    expect(link?.deletedAt).toBeTruthy();

    const resumes = await prisma.resume.findMany({ where: { candidateId: candidate.id } });
    expect(resumes).toHaveLength(1);
    expect(resumes[0]?.deletedAt).toBeNull();

    const fetched = await request(app)
      .get(`/api/v1/candidates/${candidate.id}`)
      .set(authed(token, org.id));
    expect(fetched.status).toBe(404);

    const list = await request(app).get("/api/v1/candidates").set(authed(token, org.id));
    expect(list.status).toBe(200);
    expect(list.body.data.items).toHaveLength(0);

    const restored = await request(app)
      .post("/api/v1/candidates")
      .set(authed(token, org.id))
      .send({ fullName: "Ada Restored", email: "ada@example.com" });
    expect(restored.status).toBe(201);
    expect(restored.body.data.candidate.id).toBe(candidate.id);
    expect(restored.body.data.candidate.status).toBe("ACTIVE");
    const activeLink = await prisma.organizationCandidate.findUnique({
      where: { organizationId_candidateId: { organizationId: org.id, candidateId: candidate.id } }
    });
    expect(activeLink?.status).toBe("ACTIVE");
    expect(activeLink?.deletedAt).toBeNull();
    expect(await prisma.resume.count({ where: { candidateId: candidate.id } })).toBe(1);
  });
});

describe("candidate resume upload and authenticated streaming", () => {
  it("uploads a PDF resume, stores storage metadata, and streams it back through an authenticated endpoint", async () => {
    const { user, token, org } = await setupOrg("resume-upload");
    const candidate = await seedCandidate(org.id);
    const buffer = pdfBuffer("Experienced backend engineer");

    const uploaded = await request(app)
      .post(`/api/v1/candidates/${candidate.id}/resumes`)
      .set(authed(token, org.id))
      .attach("resume", buffer, { filename: "cv.pdf", contentType: "application/pdf" });
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.data.resume).toMatchObject({
      candidateId: candidate.id,
      originalName: "cv.pdf",
      mimeType: "application/pdf",
      sizeBytes: buffer.length,
      checksumSha256: sha256(buffer)
    });
    expect(uploaded.body.data.resume.storageKey).toBeUndefined();

    const resumeId = uploaded.body.data.resume.id as string;
    const stored = await prisma.resume.findUnique({ where: { id: resumeId } });
    expect(stored).toMatchObject({
      candidateId: candidate.id,
      uploadedById: user.id,
      originalName: "cv.pdf",
      mimeType: "application/pdf",
      sizeBytes: buffer.length,
      checksumSha256: sha256(buffer)
    });
    expect(stored?.storageKey).toMatch(new RegExp(`^candidates/${candidate.id}/.+\\.pdf$`));

    const detail = await request(app)
      .get(`/api/v1/candidates/${candidate.id}`)
      .set(authed(token, org.id));
    expect(detail.status).toBe(200);
    expect(detail.body.data.candidate.resumes).toHaveLength(1);
    expect(detail.body.data.candidate.resumes[0].storageKey).toBeUndefined();

    const download = await request(app)
      .get(`/api/v1/candidates/${candidate.id}/resumes/${resumeId}/download`)
      .set(authed(token, org.id))
      .buffer(true)
      .parse(binaryParser);
    expect(download.status).toBe(200);
    expect(download.headers["content-type"]).toContain("application/pdf");
    expect(download.headers["content-disposition"]).toContain("cv.pdf");
    expect(Buffer.compare(download.body as Buffer, buffer)).toBe(0);
  });

  it("accepts DOC and DOCX magic bytes and rejects spoofed or unsupported files", async () => {
    const { token, org } = await setupOrg("resume-magic");
    const candidate = await seedCandidate(org.id);

    const docx = await request(app)
      .post(`/api/v1/candidates/${candidate.id}/resumes`)
      .set(authed(token, org.id))
      .attach("resume", docxBuffer(), { filename: "cv.docx", contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    expect(docx.status).toBe(201);
    expect(docx.body.data.resume.mimeType).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");

    const doc = await request(app)
      .post(`/api/v1/candidates/${candidate.id}/resumes`)
      .set(authed(token, org.id))
      .attach("resume", docBuffer(), { filename: "cv.doc", contentType: "application/msword" });
    expect(doc.status).toBe(201);
    expect(doc.body.data.resume.mimeType).toBe("application/msword");

    const fakePdf = await request(app)
      .post(`/api/v1/candidates/${candidate.id}/resumes`)
      .set(authed(token, org.id))
      .attach("resume", Buffer.from("plain text disguised as pdf"), "fake.pdf");
    expect(fakePdf.status).toBe(400);
    expect(fakePdf.body.success).toBe(false);

    const exe = await request(app)
      .post(`/api/v1/candidates/${candidate.id}/resumes`)
      .set(authed(token, org.id))
      .attach("resume", Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03]), "virus.exe");
    expect(exe.status).toBe(400);

    const empty = await request(app)
      .post(`/api/v1/candidates/${candidate.id}/resumes`)
      .set(authed(token, org.id))
      .attach("resume", Buffer.alloc(0), "empty.pdf");
    expect(empty.status).toBe(400);

    const missing = await request(app)
      .post(`/api/v1/candidates/${candidate.id}/resumes`)
      .set(authed(token, org.id));
    expect(missing.status).toBe(400);

    const rows = await prisma.resume.findMany({ where: { candidateId: candidate.id } });
    expect(rows).toHaveLength(2);
  });

  it("rejects resume uploads larger than 5MB", async () => {
    const { token, org } = await setupOrg("resume-large");
    const candidate = await seedCandidate(org.id);
    const tooLarge = Buffer.alloc(5 * 1024 * 1024 + 1, 0x41);
    tooLarge.write("%PDF-", 0, "ascii");

    const response = await request(app)
      .post(`/api/v1/candidates/${candidate.id}/resumes`)
      .set(authed(token, org.id))
      .attach("resume", tooLarge, { filename: "large.pdf", contentType: "application/pdf" });
    expect(response.status).toBe(413);
    expect(await prisma.resume.count()).toBe(0);
  });

  it("requires a matching tenant context and rejects resume downloads across tenants", async () => {
    const tenantA = await setupOrg("resume-tenant-a");
    const tenantB = await setupOrg("resume-tenant-b");
    const candidateA = await seedCandidate(tenantA.org.id, { email: "ada@tenant-a.com" });

    const uploaded = await request(app)
      .post(`/api/v1/candidates/${candidateA.id}/resumes`)
      .set(authed(tenantA.token, tenantA.org.id))
      .attach("resume", pdfBuffer(), { filename: "cv.pdf", contentType: "application/pdf" });
    expect(uploaded.status).toBe(201);
    const resumeId = uploaded.body.data.resume.id as string;

    const foreignDownload = await request(app)
      .get(`/api/v1/candidates/${candidateA.id}/resumes/${resumeId}/download`)
      .set(authed(tenantB.token, tenantB.org.id));
    expect(foreignDownload.status).toBe(404);

    const foreignContextDownload = await request(app)
      .get(`/api/v1/candidates/${candidateA.id}/resumes/${resumeId}/download`)
      .set(authed(tenantB.token, tenantA.org.id));
    expect(foreignContextDownload.status).toBe(403);

    const foreignUpload = await request(app)
      .post(`/api/v1/candidates/${candidateA.id}/resumes`)
      .set(authed(tenantB.token, tenantB.org.id))
      .attach("resume", pdfBuffer(), { filename: "cv.pdf", contentType: "application/pdf" });
    expect(foreignUpload.status).toBe(404);

    const unauthDownload = await request(app)
      .get(`/api/v1/candidates/${candidateA.id}/resumes/${resumeId}/download`)
      .set("x-organization-id", tenantA.org.id);
    expect(unauthDownload.status).toBe(401);
  });

  it("prevents cross-tenant candidate profile access and verifies candidate isolation", async () => {
    const tenantA = await setupOrg("cand-tenant-a");
    const tenantB = await setupOrg("cand-tenant-b");
    const candidateA = await seedCandidate(tenantA.org.id, {
      fullName: "Tenant A Candidate",
      email: "only-a@example.com"
    });

    const sameEmailInB = await request(app)
      .post("/api/v1/candidates")
      .set(authed(tenantB.token, tenantB.org.id))
      .send({ fullName: "Tenant B Candidate", email: "only-a@example.com" });
    expect(sameEmailInB.status).toBe(409);

    const ownB = await request(app)
      .post("/api/v1/candidates")
      .set(authed(tenantB.token, tenantB.org.id))
      .send({ fullName: "Tenant B Candidate", email: "only-b@example.com" });
    expect(ownB.status).toBe(201);

    const foreignList = await request(app)
      .get("/api/v1/candidates")
      .set(authed(tenantB.token, tenantA.org.id));
    expect(foreignList.status).toBe(403);

    const foreignGet = await request(app)
      .get(`/api/v1/candidates/${candidateA.id}`)
      .set(authed(tenantB.token, tenantB.org.id));
    expect(foreignGet.status).toBe(404);

    const foreignUpdate = await request(app)
      .patch(`/api/v1/candidates/${candidateA.id}`)
      .set(authed(tenantB.token, tenantB.org.id))
      .send({ fullName: "Hijacked Name" });
    expect(foreignUpdate.status).toBe(404);

    const foreignDelete = await request(app)
      .delete(`/api/v1/candidates/${candidateA.id}`)
      .set(authed(tenantB.token, tenantB.org.id));
    expect(foreignDelete.status).toBe(404);

    const listB = await request(app)
      .get("/api/v1/candidates")
      .set(authed(tenantB.token, tenantB.org.id));
    expect(listB.status).toBe(200);
    expect(listB.body.data.items).toHaveLength(1);
    expect(listB.body.data.items[0].email).toBe("only-b@example.com");
    expect(listB.body.data.items[0].organizationId).toBe(tenantB.org.id);
  });
});
