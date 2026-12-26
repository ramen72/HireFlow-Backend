import { randomUUID } from "node:crypto";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { signAccessToken } from "../src/utils/jwt.js";
import { parseResumeDeterministically } from "../src/services/resume-parser/deterministic.parser.js";
import {
  createGeminiResumeParser,
  extractGeminiResponseText,
  sanitizeAiDraft,
  type GeminiFetch
} from "../src/services/resume-parser/ai.parser.js";
import { ResumeParserService } from "../src/services/resume-parser/resume-parser.service.js";
import type {
  AiResumeParser,
  ParsedResumeDraft,
  ResumeTextExtractor
} from "../src/services/resume-parser/types.js";
import {
  applyPortalParseDraftSchema,
  createPortalEducationSchema,
  createPortalExperienceSchema
} from "../src/modules/candidate-portal/candidate-portal.validation.js";

const SESSION_ID = "00000000-0000-4000-8000-000000000094";

const SAMPLE_RESUME_LINES = [
  "Jane Doe",
  "Senior Backend Engineer",
  "jane@example.com | +1 555 123 4567",
  "San Francisco, CA",
  "linkedin.com/in/janedoe | github.com/janedoe",
  "",
  "Summary",
  "Backend engineer with 6 years of experience building APIs.",
  "",
  "Skills",
  "TypeScript, Node.js, PostgreSQL, Docker",
  "",
  "Experience",
  "Senior Backend Engineer",
  "Acme Corp",
  "Jan 2021 - Present",
  "- Built APIs at scale",
  "Backend Engineer",
  "Beta Labs",
  "Jun 2018 - Dec 2020",
  "- Built internal services",
  "",
  "Education",
  "Bachelor of Science in Computer Science",
  "State University",
  "2014 - 2018"
];

const SAMPLE_RESUME_TEXT = SAMPLE_RESUME_LINES.join("\n");

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function docxBuffer(lines: string[] = SAMPLE_RESUME_LINES): Promise<Buffer> {
  const zip = new JSZip();
  const paragraphs = lines
    .map((line) =>
      line
        ? `<w:p><w:r><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`
        : "<w:p/>"
    )
    .join("");
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}</w:body></w:document>`;
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`
  );
  zip.folder("word")?.file("document.xml", documentXml);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

type OrgRole =
  | "ORGANIZATION_ADMIN"
  | "RECRUITER"
  | "HR"
  | "HIRING_MANAGER"
  | "INTERVIEWER"
  | "CANDIDATE";

async function createUser(prefix: string, role: OrgRole) {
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

async function setupOrg(prefix: string) {
  const { user, token } = await createUser(prefix, "ORGANIZATION_ADMIN");
  const org = await prisma.organization.create({
    data: { name: `${prefix} Org`, slug: `${prefix}-org`, createdById: user.id }
  });
  await prisma.organizationMember.create({
    data: { organizationId: org.id, userId: user.id, role: "ORGANIZATION_ADMIN" }
  });
  return { user, token, org };
}

async function seedJob(organizationId: string, createdById: string) {
  const suffix = randomUUID();
  return prisma.job.create({
    data: {
      organizationId,
      createdById,
      title: "Backend Engineer",
      slug: `parse-job-${suffix}`,
      jobCode: `JOB-${suffix}`,
      description: "Build backend services.",
      employmentType: "FULL_TIME",
      workplaceType: "REMOTE",
      experienceLevel: "MID",
      status: "PUBLISHED",
      publishedAt: new Date()
    }
  });
}

function authed(token: string, organizationId?: string) {
  return {
    Authorization: `Bearer ${token}`,
    ...(organizationId ? { "x-organization-id": organizationId } : {})
  };
}

async function getCandidateProfileId(token: string): Promise<string> {
  const profiles = await request(app).get("/api/v1/candidate/profiles").set(authed(token));
  expect(profiles.status).toBe(200);
  const id = profiles.body.data.items[0]?.id as string | undefined;
  expect(id).toBeTruthy();
  return id as string;
}

async function uploadDocx(token: string, profileId: string, lines?: string[]) {
  const buffer = await docxBuffer(lines);
  return request(app)
    .post(`/api/v1/candidate/profiles/${profileId}/resumes`)
    .set(authed(token))
    .attach("resume", buffer, {
      filename: "resume.docx",
      contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    });
}

describe("resume parser service", () => {
  it("extracts profile fields, sections, and normalized month dates deterministically", () => {
    const result = parseResumeDeterministically(SAMPLE_RESUME_TEXT, new Date("2026-12-27T00:00:00.000Z"));

    expect(result.parser).toBe("DETERMINISTIC");
    expect(result.warnings).toEqual([]);
    expect(result.draft).toEqual({
      fullName: "Jane Doe",
      phone: "+1 555 123 4567",
      location: "San Francisco, CA",
      headline: "Senior Backend Engineer",
      summary: "Backend engineer with 6 years of experience building APIs.",
      skills: ["TypeScript", "Node.js", "PostgreSQL", "Docker"],
      experienceYears: 9,
      linkedinUrl: "https://linkedin.com/in/janedoe",
      portfolioUrl: "https://github.com/janedoe",
      experiences: [
        {
          title: "Senior Backend Engineer",
          company: "Acme Corp",
          startDate: "2021-01",
          endDate: null,
          isCurrent: true,
          description: "Built APIs at scale"
        },
        {
          title: "Backend Engineer",
          company: "Beta Labs",
          startDate: "2018-06",
          endDate: "2020-12",
          isCurrent: false,
          description: "Built internal services"
        }
      ],
      education: [
        {
          institution: "State University",
          degree: "Bachelor of Science",
          fieldOfStudy: "Computer Science",
          startDate: "2014-01",
          endDate: "2018-01"
        }
      ]
    });
  });

  it("sanitizes untrusted AI JSON into the validated draft shape", () => {
    const draft = sanitizeAiDraft({
      fullName: "  Jane   Doe  ",
      skills: ["React", "react", "", "TypeScript"],
      experienceYears: "5",
      linkedinUrl: "linkedin.com/in/janedoe",
      summary: " Line one\nLine two ",
      unknownField: "ignored",
      experiences: [
        {
          company: " Acme Corp ",
          title: " Senior Engineer ",
          startDate: "Jan 2022",
          endDate: "2021-01",
          isCurrent: false,
          description: "Built things"
        },
        { company: "", title: "Skipped" }
      ],
      education: [
        {
          institution: " State University ",
          degree: " BSc ",
          fieldOfStudy: "Computer Science",
          startDate: "2018-09",
          endDate: "2022-06"
        }
      ]
    });

    expect(draft).toEqual({
      fullName: "Jane Doe",
      skills: ["React", "TypeScript"],
      experienceYears: 5,
      linkedinUrl: "https://linkedin.com/in/janedoe",
      summary: "Line one\nLine two",
      experiences: [
        {
          company: "Acme Corp",
          title: "Senior Engineer",
          startDate: "2022-01",
          endDate: null,
          isCurrent: false,
          description: "Built things"
        }
      ],
      education: [
        {
          institution: "State University",
          degree: "BSc",
          fieldOfStudy: "Computer Science",
          startDate: "2018-09",
          endDate: "2022-06"
        }
      ]
    });
    expect(sanitizeAiDraft({ fullName: ["not", "a", "string"], experiences: "nope" })).toEqual({});
    expect(sanitizeAiDraft("not an object")).toBeNull();
  });

  it("hybrid-merges AI refinements, preserves deterministic contact data, and falls back gracefully", async () => {
    const extractor: ResumeTextExtractor = {
      extract: async () => SAMPLE_RESUME_TEXT
    };
    const aiDraft: ParsedResumeDraft = {
      fullName: "Jane A. Doe",
      summary: "AI-refined summary",
      skills: ["GraphQL", "TypeScript"],
      experiences: [
        {
          company: "Acme Corporation",
          title: "Staff Backend Engineer",
          startDate: "2021-01",
          endDate: null,
          isCurrent: true
        }
      ]
    };
    const aiParser: AiResumeParser = {
      parse: async () => aiDraft
    };

    const hybrid = await new ResumeParserService({ extractor, aiParser }).parse(
      Buffer.from("unused"),
      "application/pdf"
    );
    expect(hybrid.parser).toBe("HYBRID");
    expect(hybrid.message).toBeNull();
    expect(hybrid.warnings).toEqual([]);
    expect(hybrid.draft?.fullName).toBe("Jane A. Doe");
    expect(hybrid.draft?.summary).toBe("AI-refined summary");
    expect(hybrid.draft?.phone).toBe("+1 555 123 4567");
    expect(hybrid.draft?.linkedinUrl).toBe("https://linkedin.com/in/janedoe");
    expect(hybrid.draft?.skills).toEqual(["TypeScript", "Node.js", "PostgreSQL", "Docker", "GraphQL"]);
    expect(hybrid.draft?.experiences?.[0]?.company).toBe("Acme Corporation");

    const failedAi = await new ResumeParserService({
      extractor,
      aiParser: { parse: async () => null }
    }).parse(Buffer.from("unused"), "application/pdf");
    expect(failedAi.parser).toBe("DETERMINISTIC");
    expect(failedAi.draft?.fullName).toBe("Jane Doe");
    expect(failedAi.warnings).toContain("AI refinement was unavailable; showing rule-based suggestions.");

    const unreadable = await new ResumeParserService({
      extractor: {
        extract: async () => {
          throw new Error("corrupt file");
        }
      }
    }).parse(Buffer.from("unused"), "application/pdf");
    expect(unreadable.draft).toBeNull();
    expect(unreadable.message).toContain("couldn't read text");

    const empty = await new ResumeParserService({
      extractor: { extract: async () => "   " }
    }).parse(Buffer.from("unused"), "application/pdf");
    expect(empty.draft).toBeNull();
    expect(empty.message).toContain("couldn't read text");
  });
});

describe("gemini resume parser adapter", () => {
  it("returns null without an API key", () => {
    expect(createGeminiResumeParser({ apiKey: "   " })).toBeNull();
  });

  it("sends resume text to Gemini with the API key header and sanitizes the JSON reply", async () => {
    const calls: { url: string; init: Parameters<GeminiFetch>[1] }[] = [];
    const fetchImpl: GeminiFetch = async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      fullName: "Jane Doe",
                      skills: ["TypeScript"],
                      experiences: [
                        { company: "Acme Corp", title: "Engineer", startDate: "2021-01", isCurrent: true }
                      ]
                    })
                  }
                ]
              }
            }
          ]
        })
      };
    };

    const parser = createGeminiResumeParser({
      apiKey: "test-gemini-key",
      model: "gemini-2.5-flash",
      fetchImpl
    });
    expect(parser).not.toBeNull();
    const result = await parser?.parse("Jane Doe resume text", { fullName: "Jane" });

    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call?.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent"
    );
    expect(call?.init.method).toBe("POST");
    expect(call?.init.headers["x-goog-api-key"]).toBe("test-gemini-key");
    expect(call?.init.headers["Content-Type"]).toBe("application/json");

    const body = JSON.parse(call?.init.body ?? "{}") as {
      systemInstruction: { parts: { text: string }[] };
      contents: { parts: { text: string }[] }[];
      generationConfig: { temperature: number; responseMimeType: string };
    };
    expect(body.systemInstruction.parts[0]?.text).toContain("resume");
    expect(body.contents[0]?.parts[0]?.text).toContain("Jane Doe resume text");
    expect(body.contents[0]?.parts[0]?.text).toContain('"fullName":"Jane"');
    expect(body.generationConfig).toEqual({ temperature: 0, responseMimeType: "application/json" });

    expect(result).toEqual({
      fullName: "Jane Doe",
      skills: ["TypeScript"],
      experiences: [
        {
          company: "Acme Corp",
          title: "Engineer",
          startDate: "2021-01",
          endDate: null,
          isCurrent: true
        }
      ]
    });
  });

  it("supports a custom base URL and models/ prefix", async () => {
    let seenUrl = "";
    const fetchImpl: GeminiFetch = async (url) => {
      seenUrl = url;
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: "{\"fullName\":\"Jane\"}" }] } }]
        })
      };
    };
    const parser = createGeminiResumeParser({
      apiKey: "k",
      model: "models/gemini-2.0-flash",
      baseURL: "https://gemini.example.test/",
      fetchImpl
    });
    expect(await parser?.parse("resume text", {})).toEqual({ fullName: "Jane" });
    expect(seenUrl).toBe("https://gemini.example.test/v1beta/models/gemini-2.0-flash:generateContent");
  });

  it("falls back to null on HTTP errors, blocked responses, malformed JSON, and network failures", async () => {
    const parserFor = (fetchImpl: GeminiFetch) =>
      createGeminiResumeParser({ apiKey: "k", fetchImpl });

    const errorParser = parserFor(async () => ({ ok: false, json: async () => ({}) }));
    expect(await errorParser?.parse("resume text", {})).toBeNull();

    const blockedParser = parserFor(async () => ({
      ok: true,
      json: async () => ({ promptFeedback: { blockReason: "SAFETY" } })
    }));
    expect(await blockedParser?.parse("resume text", {})).toBeNull();

    const malformedParser = parserFor(async () => ({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: "not json" }] } }] })
    }));
    expect(await malformedParser?.parse("resume text", {})).toBeNull();

    const throwingParser = parserFor(async () => {
      throw new Error("network down");
    });
    expect(await throwingParser?.parse("resume text", {})).toBeNull();

    expect(
      extractGeminiResponseText({ candidates: [{ content: { parts: [{ text: "a" }, { text: "b" }] } }] })
    ).toBe("ab");
    expect(extractGeminiResponseText({ candidates: [] })).toBeNull();
    expect(extractGeminiResponseText("not an object")).toBeNull();
  });
});

describe("resume parsing validation schemas", () => {
  it("validates experience, education, and draft apply payloads", () => {
    expect(
      createPortalExperienceSchema.safeParse({
        company: "Acme Corp",
        title: "Engineer",
        startDate: "2021-01",
        endDate: null,
        isCurrent: true
      }).success
    ).toBe(true);
    expect(
      createPortalExperienceSchema.safeParse({
        company: "Acme Corp",
        title: "Engineer",
        startDate: "2021-13"
      }).success
    ).toBe(false);
    expect(
      createPortalEducationSchema.safeParse({
        institution: "State University",
        degree: "BSc",
        fieldOfStudy: "CS",
        startDate: "2018-09",
        endDate: "2022-06",
        description: null
      }).success
    ).toBe(true);
    expect(createPortalEducationSchema.safeParse({ institution: "X", startDate: "2022-00" }).success).toBe(
      false
    );

    expect(applyPortalParseDraftSchema.safeParse({}).success).toBe(false);
    expect(
      applyPortalParseDraftSchema.safeParse({
        profileFields: ["headline", "skills"],
        experienceIndices: [0],
        educationIndices: [0]
      }).success
    ).toBe(true);
    expect(applyPortalParseDraftSchema.safeParse({ profileFields: ["email"] }).success).toBe(false);
    expect(
      applyPortalParseDraftSchema.safeParse({ profileFields: ["headline"], unexpected: true }).success
    ).toBe(false);
  });
});

describe("resume parsing and structured profile API", () => {
  it("uploads a resume, suggests parsed fields without overwriting, applies selected suggestions, and prevents re-apply", async () => {
    const candidate = await createUser("parse-apply", "CANDIDATE");
    const profileId = await getCandidateProfileId(candidate.token);

    const existing = await request(app)
      .patch(`/api/v1/candidate/profiles/${profileId}`)
      .set(authed(candidate.token))
      .send({ headline: "Existing Headline", summary: "Existing summary", experienceYears: 2 });
    expect(existing.status).toBe(200);

    const upload = await uploadDocx(candidate.token, profileId);
    expect(upload.status).toBe(201);
    const resumeId = upload.body.data.resume.id as string;
    const draft = upload.body.data.parseDraft;
    expect(upload.body.data.parseMessage).toBeNull();
    expect(draft).toMatchObject({
      candidateId: profileId,
      resumeId,
      parser: "DETERMINISTIC",
      status: "PENDING_REVIEW",
      warnings: [],
      resume: { id: resumeId, originalName: "resume.docx" }
    });
    expect(draft.draft.fullName).toBe("Jane Doe");
    expect(draft.draft.experiences).toHaveLength(2);
    expect(draft.draft.education).toHaveLength(1);

    // Parsing alone must never touch profile data.
    const beforeApply = await request(app)
      .get(`/api/v1/candidate/profiles/${profileId}`)
      .set(authed(candidate.token));
    expect(beforeApply.status).toBe(200);
    expect(beforeApply.body.data.profile).toMatchObject({
      fullName: "parse-apply User",
      headline: "Existing Headline",
      summary: "Existing summary",
      experienceYears: 2,
      experiences: [],
      education: []
    });
    expect(beforeApply.body.data.profile.parseDraft.id).toBe(draft.id);

    const emptySelection = await request(app)
      .post(`/api/v1/candidate/profiles/${profileId}/parse-drafts/${draft.id}/apply`)
      .set(authed(candidate.token))
      .send({});
    expect(emptySelection.status).toBe(400);

    const outOfRange = await request(app)
      .post(`/api/v1/candidate/profiles/${profileId}/parse-drafts/${draft.id}/apply`)
      .set(authed(candidate.token))
      .send({ experienceIndices: [99] });
    expect(outOfRange.status).toBe(400);

    const apply = await request(app)
      .post(`/api/v1/candidate/profiles/${profileId}/parse-drafts/${draft.id}/apply`)
      .set(authed(candidate.token))
      .send({
        profileFields: ["headline", "skills"],
        experienceIndices: [0],
        educationIndices: [0]
      });
    expect(apply.status).toBe(200);
    expect(apply.body.data.applied).toEqual({
      profileFields: ["headline", "skills"],
      experiences: 1,
      education: 1,
      skippedExperiences: 0,
      skippedEducation: 0
    });
    const profile = apply.body.data.profile;
    expect(profile.headline).toBe("Senior Backend Engineer");
    expect(profile.skills).toEqual(["TypeScript", "Node.js", "PostgreSQL", "Docker"]);
    // Unselected draft fields and existing profile values remain untouched.
    expect(profile.fullName).toBe("parse-apply User");
    expect(profile.summary).toBe("Existing summary");
    expect(profile.experienceYears).toBe(2);
    expect(profile.parseDraft).toBeNull();
    expect(profile.experiences).toHaveLength(1);
    expect(profile.experiences[0]).toMatchObject({
      company: "Acme Corp",
      title: "Senior Backend Engineer",
      location: null,
      startDate: "2021-01",
      endDate: null,
      isCurrent: true,
      description: "Built APIs at scale"
    });
    expect(profile.education).toHaveLength(1);
    expect(profile.education[0]).toMatchObject({
      institution: "State University",
      degree: "Bachelor of Science",
      fieldOfStudy: "Computer Science",
      startDate: "2014-01",
      endDate: "2018-01"
    });

    const storedDraft = await prisma.resumeParseDraft.findUniqueOrThrow({ where: { id: draft.id } });
    expect(storedDraft.status).toBe("APPLIED");
    expect(storedDraft.resolvedAt).toBeTruthy();

    const secondApply = await request(app)
      .post(`/api/v1/candidate/profiles/${profileId}/parse-drafts/${draft.id}/apply`)
      .set(authed(candidate.token))
      .send({ profileFields: ["summary"] });
    expect(secondApply.status).toBe(409);

    // Applying a duplicate experience/education entry skips it rather than duplicating rows.
    const secondUpload = await uploadDocx(candidate.token, profileId);
    expect(secondUpload.status).toBe(201);
    const secondDraft = secondUpload.body.data.parseDraft;
    const applyDuplicate = await request(app)
      .post(`/api/v1/candidate/profiles/${profileId}/parse-drafts/${secondDraft.id}/apply`)
      .set(authed(candidate.token))
      .send({ experienceIndices: [0, 1], educationIndices: [0] });
    expect(applyDuplicate.status).toBe(200);
    expect(applyDuplicate.body.data.applied).toEqual({
      profileFields: [],
      experiences: 1,
      education: 0,
      skippedExperiences: 1,
      skippedEducation: 1
    });
    expect(applyDuplicate.body.data.profile.experiences).toHaveLength(2);
    expect(applyDuplicate.body.data.profile.education).toHaveLength(1);
  });

  it("dismisses drafts, supersedes stale pending drafts on new upload, and enforces candidate ownership", async () => {
    const candidateA = await createUser("parse-owner-a", "CANDIDATE");
    const candidateB = await createUser("parse-owner-b", "CANDIDATE");
    const profileA = await getCandidateProfileId(candidateA.token);

    const firstUpload = await uploadDocx(candidateA.token, profileA);
    expect(firstUpload.status).toBe(201);
    const firstDraftId = firstUpload.body.data.parseDraft.id as string;

    const secondUpload = await uploadDocx(candidateA.token, profileA);
    expect(secondUpload.status).toBe(201);
    const secondDraftId = secondUpload.body.data.parseDraft.id as string;
    expect(secondDraftId).not.toBe(firstDraftId);

    const stale = await prisma.resumeParseDraft.findUniqueOrThrow({ where: { id: firstDraftId } });
    expect(stale.status).toBe("SUPERSEDED");
    expect(stale.resolvedAt).toBeTruthy();

    const staleApply = await request(app)
      .post(`/api/v1/candidate/profiles/${profileA}/parse-drafts/${firstDraftId}/apply`)
      .set(authed(candidateA.token))
      .send({ profileFields: ["headline"] });
    expect(staleApply.status).toBe(409);

    const foreignApply = await request(app)
      .post(`/api/v1/candidate/profiles/${profileA}/parse-drafts/${secondDraftId}/apply`)
      .set(authed(candidateB.token))
      .send({ profileFields: ["headline"] });
    expect(foreignApply.status).toBe(404);
    const foreignDismiss = await request(app)
      .post(`/api/v1/candidate/profiles/${profileA}/parse-drafts/${secondDraftId}/dismiss`)
      .set(authed(candidateB.token))
      .send({});
    expect(foreignDismiss.status).toBe(404);
    const foreignExperience = await request(app)
      .post(`/api/v1/candidate/profiles/${profileA}/experiences`)
      .set(authed(candidateB.token))
      .send({ company: "Intruder Inc", title: "Engineer" });
    expect(foreignExperience.status).toBe(404);
    const foreignEducation = await request(app)
      .post(`/api/v1/candidate/profiles/${profileA}/education`)
      .set(authed(candidateB.token))
      .send({ institution: "Intruder University" });
    expect(foreignEducation.status).toBe(404);

    const dismiss = await request(app)
      .post(`/api/v1/candidate/profiles/${profileA}/parse-drafts/${secondDraftId}/dismiss`)
      .set(authed(candidateA.token))
      .send({});
    expect(dismiss.status).toBe(200);
    expect(dismiss.body.data.profile.parseDraft).toBeNull();

    const dismissed = await prisma.resumeParseDraft.findUniqueOrThrow({ where: { id: secondDraftId } });
    expect(dismissed.status).toBe("DISMISSED");
    expect(dismissed.resolvedAt).toBeTruthy();

    const dismissAgain = await request(app)
      .post(`/api/v1/candidate/profiles/${profileA}/parse-drafts/${secondDraftId}/dismiss`)
      .set(authed(candidateA.token))
      .send({});
    expect(dismissAgain.status).toBe(409);
    const applyDismissed = await request(app)
      .post(`/api/v1/candidate/profiles/${profileA}/parse-drafts/${secondDraftId}/apply`)
      .set(authed(candidateA.token))
      .send({ profileFields: ["headline"] });
    expect(applyDismissed.status).toBe(409);
  });

  it("returns a helpful message and still stores the resume when text cannot be parsed", async () => {
    const candidate = await createUser("parse-unreadable", "CANDIDATE");
    const profileId = await getCandidateProfileId(candidate.token);
    const fakePdf = Buffer.from("%PDF-1.7\nNot a real PDF body\n%%EOF");

    const upload = await request(app)
      .post(`/api/v1/candidate/profiles/${profileId}/resumes`)
      .set(authed(candidate.token))
      .attach("resume", fakePdf, { filename: "scan.pdf", contentType: "application/pdf" });
    expect(upload.status).toBe(201);
    expect(upload.body.data.resume.originalName).toBe("scan.pdf");
    expect(upload.body.data.parseDraft).toBeNull();
    expect(upload.body.data.parseMessage).toContain("couldn't read text");
    expect(await prisma.resumeParseDraft.count({ where: { candidateId: profileId } })).toBe(0);

    const profile = await request(app)
      .get(`/api/v1/candidate/profiles/${profileId}`)
      .set(authed(candidate.token));
    expect(profile.status).toBe(200);
    expect(profile.body.data.profile.resumes).toHaveLength(1);
    expect(profile.body.data.profile.parseDraft).toBeNull();
  });

  it("supports manual experience and education CRUD with date validation and soft delete", async () => {
    const candidate = await createUser("parse-manual", "CANDIDATE");
    const profileId = await getCandidateProfileId(candidate.token);

    const createdExperience = await request(app)
      .post(`/api/v1/candidate/profiles/${profileId}/experiences`)
      .set(authed(candidate.token))
      .send({
        company: "Acme Corp",
        title: "Backend Engineer",
        location: "Remote",
        startDate: "2020-01",
        endDate: "2022-06",
        description: "Built APIs"
      });
    expect(createdExperience.status).toBe(201);
    const experience = createdExperience.body.data.experience;
    expect(experience).toMatchObject({
      candidateId: profileId,
      company: "Acme Corp",
      title: "Backend Engineer",
      location: "Remote",
      startDate: "2020-01",
      endDate: "2022-06",
      isCurrent: false,
      description: "Built APIs"
    });

    const badExperience = await request(app)
      .post(`/api/v1/candidate/profiles/${profileId}/experiences`)
      .set(authed(candidate.token))
      .send({ company: "Bad Co", title: "Engineer", startDate: "2022-01", endDate: "2021-01" });
    expect(badExperience.status).toBe(400);

    const makeCurrent = await request(app)
      .patch(`/api/v1/candidate/profiles/${profileId}/experiences/${experience.id}`)
      .set(authed(candidate.token))
      .send({ isCurrent: true });
    expect(makeCurrent.status).toBe(200);
    expect(makeCurrent.body.data.experience.isCurrent).toBe(true);
    expect(makeCurrent.body.data.experience.endDate).toBeNull();

    const badUpdate = await request(app)
      .patch(`/api/v1/candidate/profiles/${profileId}/experiences/${experience.id}`)
      .set(authed(candidate.token))
      .send({ isCurrent: false, endDate: "2019-01" });
    expect(badUpdate.status).toBe(400);

    const renamed = await request(app)
      .patch(`/api/v1/candidate/profiles/${profileId}/experiences/${experience.id}`)
      .set(authed(candidate.token))
      .send({ title: "Senior Backend Engineer", isCurrent: false, endDate: "2022-06" });
    expect(renamed.status).toBe(200);
    expect(renamed.body.data.experience.title).toBe("Senior Backend Engineer");
    expect(renamed.body.data.experience.endDate).toBe("2022-06");

    const createdEducation = await request(app)
      .post(`/api/v1/candidate/profiles/${profileId}/education`)
      .set(authed(candidate.token))
      .send({
        institution: "State University",
        degree: "Bachelor of Science",
        fieldOfStudy: "Computer Science",
        startDate: "2016-09",
        endDate: "2020-05"
      });
    expect(createdEducation.status).toBe(201);
    const education = createdEducation.body.data.education;
    expect(education).toMatchObject({
      candidateId: profileId,
      institution: "State University",
      degree: "Bachelor of Science",
      fieldOfStudy: "Computer Science",
      startDate: "2016-09",
      endDate: "2020-05"
    });

    const badEducation = await request(app)
      .post(`/api/v1/candidate/profiles/${profileId}/education`)
      .set(authed(candidate.token))
      .send({ institution: "Bad University", startDate: "2020-01", endDate: "2019-01" });
    expect(badEducation.status).toBe(400);

    const updatedEducation = await request(app)
      .patch(`/api/v1/candidate/profiles/${profileId}/education/${education.id}`)
      .set(authed(candidate.token))
      .send({ degree: "MSc", fieldOfStudy: null, description: "Thesis on distributed systems" });
    expect(updatedEducation.status).toBe(200);
    expect(updatedEducation.body.data.education).toMatchObject({
      degree: "MSc",
      fieldOfStudy: null,
      description: "Thesis on distributed systems"
    });

    const profileWithSections = await request(app)
      .get(`/api/v1/candidate/profiles/${profileId}`)
      .set(authed(candidate.token));
    expect(profileWithSections.body.data.profile.experiences).toHaveLength(1);
    expect(profileWithSections.body.data.profile.education).toHaveLength(1);

    const deletedExperience = await request(app)
      .delete(`/api/v1/candidate/profiles/${profileId}/experiences/${experience.id}`)
      .set(authed(candidate.token));
    expect(deletedExperience.status).toBe(200);
    const deletedEducation = await request(app)
      .delete(`/api/v1/candidate/profiles/${profileId}/education/${education.id}`)
      .set(authed(candidate.token));
    expect(deletedEducation.status).toBe(200);

    const afterDelete = await request(app)
      .get(`/api/v1/candidate/profiles/${profileId}`)
      .set(authed(candidate.token));
    expect(afterDelete.body.data.profile.experiences).toEqual([]);
    expect(afterDelete.body.data.profile.education).toEqual([]);

    const storedExperience = await prisma.candidateExperience.findUniqueOrThrow({
      where: { id: experience.id }
    });
    expect(storedExperience.deletedAt).toBeTruthy();
    const storedEducation = await prisma.candidateEducation.findUniqueOrThrow({
      where: { id: education.id }
    });
    expect(storedEducation.deletedAt).toBeTruthy();

    const editDeleted = await request(app)
      .patch(`/api/v1/candidate/profiles/${profileId}/experiences/${experience.id}`)
      .set(authed(candidate.token))
      .send({ title: "Ghost" });
    expect(editDeleted.status).toBe(404);
  });

  it("shows structured sections to the hiring organization only and includes them in application detail", async () => {
    const orgA = await setupOrg("parse-tenant-a");
    const orgB = await setupOrg("parse-tenant-b");
    const jobA = await seedJob(orgA.org.id, orgA.user.id);
    const candidate = await createUser("parse-tenant-candidate", "CANDIDATE");
    const profileId = await getCandidateProfileId(candidate.token);

    const experience = await request(app)
      .post(`/api/v1/candidate/profiles/${profileId}/experiences`)
      .set(authed(candidate.token))
      .send({ company: "Acme Corp", title: "Engineer", startDate: "2020-01", endDate: "2022-06" });
    expect(experience.status).toBe(201);
    const education = await request(app)
      .post(`/api/v1/candidate/profiles/${profileId}/education`)
      .set(authed(candidate.token))
      .send({ institution: "State University", degree: "BSc", startDate: "2016-09", endDate: "2020-05" });
    expect(education.status).toBe(201);

    const applied = await request(app)
      .post("/api/v1/candidate/applications")
      .set(authed(candidate.token))
      .send({ jobId: jobA.id });
    expect(applied.status).toBe(201);
    const applicationId = applied.body.data.application.id as string;

    const candidateA = await request(app)
      .get(`/api/v1/candidates/${profileId}`)
      .set(authed(orgA.token, orgA.org.id));
    expect(candidateA.status).toBe(200);
    expect(candidateA.body.data.candidate.experiences).toHaveLength(1);
    expect(candidateA.body.data.candidate.experiences[0]).toMatchObject({
      company: "Acme Corp",
      title: "Engineer",
      startDate: "2020-01",
      endDate: "2022-06"
    });
    expect(candidateA.body.data.candidate.education[0]).toMatchObject({
      institution: "State University",
      degree: "BSc",
      startDate: "2016-09",
      endDate: "2020-05"
    });
    expect(candidateA.body.data.candidate.experiences[0].candidateId).toBe(profileId);

    const candidateB = await request(app)
      .get(`/api/v1/candidates/${profileId}`)
      .set(authed(orgB.token, orgB.org.id));
    expect(candidateB.status).toBe(404);

    const applicationA = await request(app)
      .get(`/api/v1/applications/${applicationId}`)
      .set(authed(orgA.token, orgA.org.id));
    expect(applicationA.status).toBe(200);
    expect(applicationA.body.data.application.candidate.experiences).toHaveLength(1);
    expect(applicationA.body.data.application.candidate.experiences[0].startDate).toBe("2020-01");
    expect(applicationA.body.data.application.candidate.education[0].institution).toBe("State University");
    expect(applicationA.body.data.application.candidate.education[0].endDate).toBe("2020-05");

    const applicationB = await request(app)
      .get(`/api/v1/applications/${applicationId}`)
      .set(authed(orgB.token, orgB.org.id));
    expect(applicationB.status).toBe(404);
  });

  it("creates a candidate-visible draft when a recruiter uploads a resume", async () => {
    const org = await setupOrg("parse-recruiter-upload");
    const job = await seedJob(org.org.id, org.user.id);
    const candidate = await createUser("parse-recruiter-candidate", "CANDIDATE");
    const profileId = await getCandidateProfileId(candidate.token);
    const applied = await request(app)
      .post("/api/v1/candidate/applications")
      .set(authed(candidate.token))
      .send({ jobId: job.id });
    expect(applied.status).toBe(201);

    const buffer = await docxBuffer();
    const upload = await request(app)
      .post(`/api/v1/candidates/${profileId}/resumes`)
      .set(authed(org.token, org.org.id))
      .attach("resume", buffer, {
        filename: "recruiter-resume.docx",
        contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      });
    expect(upload.status).toBe(201);
    expect(upload.body.data.resume.candidateId).toBe(profileId);
    expect(upload.body.data.parseDraft).toMatchObject({
      candidateId: profileId,
      status: "PENDING_REVIEW",
      parser: "DETERMINISTIC"
    });
    expect(upload.body.data.parseDraft.draft.fullName).toBe("Jane Doe");

    const profile = await request(app)
      .get(`/api/v1/candidate/profiles/${profileId}`)
      .set(authed(candidate.token));
    expect(profile.status).toBe(200);
    expect(profile.body.data.profile.parseDraft.id).toBe(upload.body.data.parseDraft.id);
    expect(profile.body.data.profile.experiences).toEqual([]);
  });
});
