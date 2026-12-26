import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { signAccessToken } from "../src/utils/jwt.js";

type StoredCloudObject = { buffer: Buffer };

const cloud = vi.hoisted(() => {
  const objects = new Map<string, StoredCloudObject>();
  const uploads: Array<{ publicId: string; options: Record<string, unknown> }> = [];
  const sdk = {
    uploader: {
      async upload(buffer: Buffer, options: Record<string, unknown>) {
        const publicId = String(options.public_id);
        if (objects.has(publicId)) {
          throw Object.assign(new Error("Resource already exists"), { http_code: 409 });
        }
        objects.set(publicId, { buffer: Buffer.from(buffer) });
        uploads.push({ publicId, options });
        return { public_id: publicId, bytes: buffer.length };
      },
      async destroy(publicId: string) {
        objects.delete(publicId);
        return { result: "ok" };
      }
    },
    api: {
      async resource(publicId: string) {
        if (!objects.has(publicId)) {
          throw Object.assign(new Error("Resource not found"), { http_code: 404 });
        }
        return { public_id: publicId };
      }
    },
    utils: {
      private_download_url(publicId: string, format: string, options: Record<string, unknown>) {
        const query = new URLSearchParams({
          public_id: publicId,
          format,
          signature: "fake-signed-url",
          expires_at: String(options.expires_at)
        });
        return `https://res.cloudinary.test/private-download?${query.toString()}`;
      }
    }
  };

  const fetchImpl = async (input: string | URL | Request) => {
    const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(rawUrl);
    const publicId = url.searchParams.get("public_id") ?? "";
    const stored = objects.get(publicId);
    if (!stored) {
      return new Response(JSON.stringify({ error: "not found" }), { status: 404 });
    }
    return new Response(new Uint8Array(stored.buffer), { status: 200 });
  };

  return { objects, uploads, sdk, fetchImpl };
});

vi.mock("../src/services/storage/storage.service.js", async () => {
  const { CloudinaryStorageProvider } = await import(
    "../src/services/storage/cloudinary-storage.provider.js"
  );
  return {
    storageProvider: new CloudinaryStorageProvider({
      cloudinaryUrl: "cloudinary://test-key:test-secret@demo-cloud",
      sdk: cloud.sdk as never,
      fetchImpl: cloud.fetchImpl as unknown as typeof fetch
    })
  };
});

const SESSION_ID = "00000000-0000-4000-8000-000000000097";

function pdfBuffer(content = "Cloudinary-backed resume content"): Buffer {
  return Buffer.from(`%PDF-1.7\n${content}\n%%EOF`);
}

function binaryParser(res: unknown, callback: (error: Error | null, body: Buffer) => void) {
  const stream = res as NodeJS.ReadableStream;
  const chunks: Buffer[] = [];
  stream.on("data", (chunk: Buffer) => chunks.push(chunk));
  stream.on("end", () => callback(null, Buffer.concat(chunks)));
  stream.on("error", (error: Error) => callback(error, Buffer.alloc(0)));
}

async function setupOrg(prefix: string) {
  const user = await prisma.user.create({
    data: {
      name: `${prefix} User`,
      email: `${prefix}@example.com`,
      passwordHash: "not-used-in-tests",
      role: "ORGANIZATION_ADMIN",
      status: "ACTIVE",
      emailVerifiedAt: new Date()
    }
  });
  const org = await prisma.organization.create({
    data: { name: `${prefix} Org`, slug: `${prefix}-org`, createdById: user.id }
  });
  await prisma.organizationMember.create({
    data: { organizationId: org.id, userId: user.id, role: "ORGANIZATION_ADMIN" }
  });
  const token = signAccessToken(user.id, user.role, SESSION_ID);
  return { user, token, org };
}

async function seedCandidate(organizationId: string, email: string) {
  const candidate = await prisma.candidateProfile.create({
    data: { fullName: "Cloud Candidate", email }
  });
  await prisma.organizationCandidate.create({
    data: { organizationId, candidateId: candidate.id, status: "ACTIVE" }
  });
  return candidate;
}

function authed(token: string, organizationId: string) {
  return {
    Authorization: `Bearer ${token}`,
    "x-organization-id": organizationId
  };
}

beforeEach(() => {
  cloud.objects.clear();
  cloud.uploads.length = 0;
});

describe("Cloudinary-backed resume storage API", () => {
  it("uploads a resume through Cloudinary, stores metadata, and streams it through the authenticated endpoint", async () => {
    const { user, token, org } = await setupOrg("cloud-resume");
    const candidate = await seedCandidate(org.id, "cloud-resume@example.com");
    const buffer = pdfBuffer("Stored in Cloudinary raw authenticated storage");

    const uploaded = await request(app)
      .post(`/api/v1/candidates/${candidate.id}/resumes`)
      .set(authed(token, org.id))
      .attach("resume", buffer, { filename: "cv.pdf", contentType: "application/pdf" });
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.data.resume.storageKey).toBeUndefined();

    const resume = await prisma.resume.findUniqueOrThrow({
      where: { id: uploaded.body.data.resume.id as string }
    });
    const storageKey = resume.storageKey ?? "";
    // Resume ids are UUIDs in the storage key; the directory is candidate scoped.
    expect(storageKey).toMatch(new RegExp(`^candidates/${candidate.id}/[0-9a-f-]+\\.pdf$`));
    expect(resume.uploadedById).toBe(user.id);

    expect(cloud.uploads).toHaveLength(1);
    expect(cloud.uploads[0]?.publicId).toBe(storageKey);
    expect(cloud.uploads[0]?.options).toMatchObject({
      resource_type: "raw",
      type: "authenticated",
      overwrite: false
    });
    expect(cloud.objects.get(storageKey)?.buffer).toEqual(buffer);

    const downloaded = await request(app)
      .get(`/api/v1/candidates/${candidate.id}/resumes/${resume.id}/download`)
      .set(authed(token, org.id))
      .buffer(true)
      .parse(binaryParser);
    expect(downloaded.status).toBe(200);
    expect(downloaded.headers["content-type"]).toContain("application/pdf");
    expect(downloaded.headers["content-disposition"]).toContain("cv.pdf");
    expect(Buffer.compare(downloaded.body as Buffer, buffer)).toBe(0);
  });

  it("keeps Cloudinary resumes isolated across tenants (foreign download, upload, and org context)", async () => {
    const tenantA = await setupOrg("cloud-tenant-a");
    const tenantB = await setupOrg("cloud-tenant-b");
    const candidateA = await seedCandidate(tenantA.org.id, "cloud-only-a@example.com");
    const buffer = pdfBuffer("Tenant A only");

    const uploaded = await request(app)
      .post(`/api/v1/candidates/${candidateA.id}/resumes`)
      .set(authed(tenantA.token, tenantA.org.id))
      .attach("resume", buffer, { filename: "tenant-a.pdf", contentType: "application/pdf" });
    expect(uploaded.status).toBe(201);
    const resumeId = uploaded.body.data.resume.id as string;

    const foreignDownload = await request(app)
      .get(`/api/v1/candidates/${candidateA.id}/resumes/${resumeId}/download`)
      .set(authed(tenantB.token, tenantB.org.id));
    expect(foreignDownload.status).toBe(404);

    const mismatchedContext = await request(app)
      .get(`/api/v1/candidates/${candidateA.id}/resumes/${resumeId}/download`)
      .set(authed(tenantB.token, tenantA.org.id));
    expect(mismatchedContext.status).toBe(403);

    const foreignUpload = await request(app)
      .post(`/api/v1/candidates/${candidateA.id}/resumes`)
      .set(authed(tenantB.token, tenantB.org.id))
      .attach("resume", buffer, { filename: "tenant-b.pdf", contentType: "application/pdf" });
    expect(foreignUpload.status).toBe(404);

    const stored = await prisma.resume.findMany();
    expect(stored).toHaveLength(1);
    expect(stored[0]?.candidateId).toBe(candidateA.id);
    expect(cloud.objects.size).toBe(1);
    expect(Array.from(cloud.objects.keys())[0]?.startsWith(`candidates/${candidateA.id}/`)).toBe(
      true
    );
  });
});
